// Standalone local test executable. This directory is outside build.ps1's
// top-level source glob. This program never calls CurrentUser or lists drives.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Threading;

namespace Fileply
{
    sealed partial class Cleanup
    {
        static class Smoke
        {
            const string Confirm = "삭제", Original = "sample-data";
            static readonly CancellationToken None = CancellationToken.None;
            static readonly CancellationToken Cancelled = new CancellationToken(true);
            static int passed, failed;

            [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
            static extern bool CreateDirectory(string path, IntPtr attributes);
            [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
            static extern bool CreateHardLink(string link, string source, IntPtr attributes);
            [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
            static extern uint GetLongPathName(string path, StringBuilder full, uint size);

            static void Require(bool ok, string message)
            {
                if (!ok) throw new InvalidOperationException(message);
            }

            static string Temp()
            {
                string tmp = Path.GetFullPath(Path.GetTempPath()).TrimEnd('\\');
                var full = new StringBuilder(512);
                uint count = GetLongPathName(tmp, full, (uint)full.Capacity);
                Require(count > 0 && count < full.Capacity, "unable to resolve TEMP");
                tmp = full.ToString();
                Require(LocalFolder(tmp) && tmp.Length < 140 &&
                    String.Equals(new DriveInfo(Path.GetPathRoot(tmp)).DriveFormat, "NTFS", StringComparison.OrdinalIgnoreCase),
                    "TEMP must be a short, local, fixed NTFS directory");
                return tmp;
            }

            // An elevated VM can give new objects the Administrators group owner.
            // Only new, tracked fixture objects may be assigned the test user's SID.
            static void Own(string path, bool folder)
            {
                using (var identity = WindowsIdentity.GetCurrent())
                {
                    var me = identity.User;
                    FileSystemSecurity policy = folder ? (FileSystemSecurity)Directory.GetAccessControl(path, AccessControlSections.Owner)
                        : File.GetAccessControl(path, AccessControlSections.Owner);
                    if (me.Equals(policy.GetOwner(typeof(SecurityIdentifier)))) return;
                    policy.SetOwner(me);
                    if (folder) Directory.SetAccessControl(path, (DirectorySecurity)policy);
                    else File.SetAccessControl(path, (FileSecurity)policy);
                }
            }

            sealed class Fixture : IDisposable
            {
                internal readonly string Root, Source, Target, Cache, Store, Drive, Other;
                internal readonly Scope All;
                internal readonly Cleanup Engine;
                internal readonly Rule TempRule;
                readonly HashSet<string> files = new HashSet<string>();
                internal readonly List<string> directories = new List<string>();

                internal Fixture(string parent)
                {
                    Root = Path.Combine(parent, "fp-check-" + Guid.NewGuid().ToString("N"));
                    Require(CreateDirectory(Root, IntPtr.Zero), "unable to create isolated directory");
                    try
                    {
                        Own(Root, true);
                        Drive = Path.GetPathRoot(Root);
                        Other = Drive == @"Z:\" ? @"Y:\" : @"Z:\";
                        All = Scope.ForDrives(new[] { Other, Drive });
                        TempRule = BuiltIn().Single(rule => rule.Folder == "D3DSCache");
                        Engine = new Cleanup(Root, new[] { TempRule });
                        Cache = Folder(Root, TempRule.Folder);
                        string holding = Root;
                        foreach (var part in Holding.Split('\\')) holding = Folder(holding, part);
                        Store = Folder(holding, TempRule.Folder);
                        Source = Write(Cache, "파일.cache", Original);
                        Target = Track(Store, Path.GetFileName(Source) + Suffix);
                        using (var guard = new FolderLease(Root, false, true)) { }
                    }
                    catch { Dispose(); throw; }
                }

                internal string Folder(string parent, string name)
                {
                    string directory = Path.Combine(parent, name);
                    Require(CreateDirectory(directory, IntPtr.Zero), "cannot create test child " + name);
                    directories.Add(directory);
                    Own(directory, true);
                    return directory;
                }

                internal string Track(string parent, string name)
                {
                    string file = Path.Combine(parent, name);
                    Require(Path.GetFullPath(file).StartsWith(Root + @"\", StringComparison.Ordinal), "path outside fixture");
                    files.Add(file);
                    return file;
                }

                internal string Write(string parent, string name, string value, bool old = true)
                {
                    string file = Track(parent, name);
                    using (var stream = File.Open(file, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                    {
                        var data = Encoding.UTF8.GetBytes(value);
                        stream.Write(data, 0, data.Length);
                    }
                    Own(file, false);
                    if (old) File.SetLastWriteTimeUtc(file, DateTime.UtcNow.AddDays(-45));
                    return file;
                }

                internal Item[] Review(bool held = false)
                {
                    Result result = Engine.Scan(held, None, All);
                    Require(result.Range == All && !result.Limited && result.Warnings.Count == 0,
                        "drive review incomplete " + String.Join(", ", result.Warnings));
                    return result.Items.ToArray();
                }

                internal Item[] Hold()
                {
                    var rows = Review();
                    Require(rows.Length == 1 && rows[0].Path == Source, "wrong candidates " + rows.Length);
                    Require(Engine.Transfer(rows, None).Count == 1 && !File.Exists(Source) &&
                        File.ReadAllText(Target) == Original, "hold failed");
                    var held = Review(true);
                    Require(held.Length == 1 && held[0].Path == Target &&
                        Engine.Eligible(held[0]), "missing live holding receipt");
                    return held;
                }

                public void Dispose()
                {
                    Engine?.Dispose();
                    // No recursive removal or wildcard deletion. The fixture owns
                    // only these literal paths, even if a test failed partway.
                    foreach (var file in files)
                    {
                        using (var guard = new FolderLease(Path.GetDirectoryName(file), false))
                            File.Delete(file);
                    }
                    for (int i = directories.Count - 1; i >= 0; --i)
                        Directory.Delete(directories[i], false);
                    Directory.Delete(Root, false);
                }
            }

            static void RoundTrip(Fixture f)
            {
                string recent = f.Write(f.Cache, "recent.cache", "recent", false);
                string other = f.Write(f.Cache, "another.cache", "not selected");
                string doc = f.Write(f.Cache, "notes.txt", "not a cache");
                string nested = f.Write(f.Folder(f.Cache, "nested"), "nested.cache", "not direct");
                var engine = f.Engine;
                Require(engine.Scan(false, None, Scope.ForDrives(new[] { f.Other })).Items.Count == 0,
                    "another drive included this cache");
                var own = engine.Scan(false, None, Scope.ForDrives(new[] { f.Drive }));
                var rows = f.Review();
                Require(own.Items.Count == 2 && rows.Length == 2 && rows.Any(row => row.Path == other) &&
                    rows.Sum(row => row.File.Length) == Original.Length + "not selected".Length, "wrong drive counts or bytes");
                var chosen = rows.Where(row => row.Original == f.Source).ToArray();
                Require(chosen.Length == 1 && engine.Transfer(chosen, Cancelled).Count == 0 && File.Exists(f.Source),
                    "cancelled hold changed a file");
                Require(engine.Transfer(chosen, None).Count == 1 && !File.Exists(f.Source) &&
                    File.ReadAllText(f.Target) == Original, "selected hold");
                var held = f.Review(true);
                Require(held.Length == 1 && held[0].Original == f.Source && engine.Eligible(held[0]), "hold receipt");
                Require(engine.EraseSelected(chosen, Confirm, None).Count == 0, "accepted an original");
                Require(engine.Transfer(held, None).Count == 1 && File.ReadAllText(f.Source) == Original &&
                    !File.Exists(f.Target), "restored data differs");
                var again = f.Review().Where(row => row.Original == f.Source).ToArray();
                Require(again.Length == 1 && engine.Transfer(again, None).Count == 1, "re-hold");
                var current = f.Review(true);
                Require(current.Length == 1 && engine.Eligible(current[0]) &&
                    engine.EraseSelected(held, Confirm, None).Count == 0, "stale receipt accepted");
                foreach (string wrong in new[] { null, "", "delete", " 삭제", "삭제 ", "삭제\n" })
                    Require(engine.EraseSelected(current, wrong, None).Count == 0 && File.ReadAllText(f.Target) == Original,
                        "accepted incorrect confirmation");
                Require(engine.EraseSelected(current, Confirm, Cancelled).Count == 0 && File.Exists(f.Target),
                    "cancelled erase changed a file");
                Require(engine.EraseSelected(current, Confirm, None).Count == 1 && !File.Exists(f.Target) &&
                    !File.Exists(f.Source) && f.Review(true).Length == 0, "confirmed erase failed");
                Require(engine.EraseSelected(current, Confirm, None).Count == 0, "spent receipt accepted");
                Require(File.ReadAllText(recent) == "recent" && File.ReadAllText(other) == "not selected" &&
                    File.ReadAllText(doc) == "not a cache" && File.ReadAllText(nested) == "not direct", "bystander changed");
            }

            static void Collision(Fixture f)
            {
                f.Write(f.Store, Path.GetFileName(f.Target), "existing backup");
                // Make the namesake's creation time distinct even on a fast runner.
                File.SetCreationTimeUtc(f.Target, File.GetCreationTimeUtc(f.Source).AddDays(-3));
                Require(f.Engine.Transfer(f.Review(), None).Count == 0 && File.ReadAllText(f.Target) == "existing backup" &&
                    File.ReadAllText(f.Source) == Original, "hold overwrote existing destination");
                File.Move(f.Target, f.Track(f.Root, "saved.txt"));
                var held = f.Hold();
                f.Write(f.Cache, Path.GetFileName(f.Source), "new data");
                Require(f.Engine.Transfer(held, None).Count == 0 && File.ReadAllText(f.Source) == "new data" &&
                    File.ReadAllText(f.Target) == Original, "restore overwrote existing destination");
            }

            static void Locks(Fixture f)
            {
                var rows = f.Review();
                using (File.Open(f.Source, FileMode.Open, FileAccess.Read, FileShare.Read))
                    Require(rows.Length == 1 && f.Engine.Transfer(rows, None).Count == 0 &&
                        !File.Exists(f.Target), "moved locked source");
                var held = f.Hold();
                using (File.Open(f.Target, FileMode.Open, FileAccess.Read, FileShare.Read))
                    Require(f.Engine.Transfer(held, None).Count == 0 &&
                        f.Engine.EraseSelected(held, Confirm, None).Count == 0, "changed locked holding file");
                Require(File.ReadAllText(f.Target) == Original && !File.Exists(f.Source), "lost locked file");
            }

            static void Rewrite(string path)
            {
                DateTime time = File.GetLastWriteTimeUtc(path);
                Thread.Sleep(40);
                File.WriteAllText(path, "edited-data");
                File.SetLastWriteTimeUtc(path, time);
                Require(new FileInfo(path).Length == Original.Length && File.GetLastWriteTimeUtc(path) == time,
                    "fixture did not preserve size and write time");
            }

            static void RewriteSource(Fixture f)
            {
                var rows = f.Review();
                Rewrite(f.Source);
                Require(rows.Length == 1 && f.Engine.Transfer(rows, None).Count == 0 &&
                    File.ReadAllText(f.Source) == "edited-data" && !File.Exists(f.Target), "moved edited source");
            }

            static void RewriteHeld(Fixture f)
            {
                var held = f.Hold();
                Rewrite(f.Target);
                Require(f.Engine.EraseSelected(held, Confirm, None).Count == 0 &&
                    File.ReadAllText(f.Target) == "edited-data", "removed edited holding file");
            }

            static void CreationChange(Fixture f)
            {
                var rows = f.Review();
                File.SetCreationTimeUtc(f.Source, File.GetCreationTimeUtc(f.Source).AddDays(-1));
                Require(rows.Length == 1 && f.Engine.Transfer(rows, None).Count == 0 &&
                    File.ReadAllText(f.Source) == Original && !File.Exists(f.Target), "accepted creation change before hold");
                var held = f.Hold();
                File.SetCreationTimeUtc(f.Target, File.GetCreationTimeUtc(f.Target).AddDays(-1));
                Require(f.Engine.EraseSelected(held, Confirm, None).Count == 0 &&
                    File.ReadAllText(f.Target) == Original, "accepted creation change after hold");
                var fresh = f.Review(true);
                Require(fresh.Length == 1 && !f.Engine.Eligible(fresh[0]) &&
                    f.Engine.Transfer(fresh, None).Count == 1 && File.ReadAllText(f.Source) == Original,
                    "changed creation time must leave the file restore-only");
            }

            static void SwapHeld(Fixture f)
            {
                var held = f.Hold();
                var saved = f.Track(f.Root, "saved.bin");
                File.Move(f.Target, saved);
                f.Write(f.Store, Path.GetFileName(f.Target), "insert-data");
                File.SetLastWriteTimeUtc(f.Target, held[0].File.Modified);
                Require(f.Engine.EraseSelected(held, Confirm, None).Count == 0 &&
                    File.ReadAllText(f.Target) == "insert-data" && File.ReadAllText(saved) == Original, "removed replacement");
            }

            static void SwapParent(Fixture f)
            {
                var rows = f.Review();
                string retired = Path.Combine(f.Root, "former");
                Directory.Move(f.Cache, retired);
                f.directories.Add(retired);
                Require(CreateDirectory(f.Cache, IntPtr.Zero), "could not make replacement parent");
                Own(f.Cache, true);
                File.Move(f.Track(retired, Path.GetFileName(f.Source)), f.Source);
                Require(rows.Length == 1 && f.Engine.Transfer(rows, None).Count == 0 &&
                    File.ReadAllText(f.Source) == Original, "accepted replaced parent directory");
            }

            static void Session(Fixture f)
            {
                var held = f.Hold();
                using (var next = new Cleanup(f.Root, new[] { f.TempRule }))
                {
                    var reopened = next.Scan(true, None, f.All).Items.ToArray();
                    Require(reopened.Length == 1 && !next.Eligible(reopened[0]) &&
                        next.EraseSelected(reopened, Confirm, None).Count == 0 &&
                        next.EraseSelected(held, Confirm, None).Count == 0, "another session erased the file");
                    f.Engine.Dispose();
                    Require(!f.Engine.Eligible(held[0]) && f.Engine.EraseSelected(held, Confirm, None).Count == 0 &&
                        f.Engine.Transfer(held, None).Count == 0 && f.Engine.Scan(true, None, f.All).Items.Count == 0,
                        "closed session retained access");
                    Require(next.Transfer(reopened, None).Count == 1 && File.ReadAllText(f.Source) == Original,
                        "restore-only session failed");
                }
            }

            static void HardLink(Fixture f)
            {
                var held = f.Hold();
                string link = f.Track(f.Root, "linked.bin");
                Require(CreateHardLink(link, f.Target, IntPtr.Zero), "cannot create synthetic hard link");
                Require(f.Engine.EraseSelected(held, Confirm, None).Count == 0 &&
                    File.ReadAllText(f.Target) == Original && File.ReadAllText(link) == Original, "deleted linked file");
            }

            static void Stream(Fixture f)
            {
                var rows = f.Review();
                const uint write = 0x40000000, createNew = 1;
                using (var file = CreateFile(f.Source + ":fileply-smoke", write, FileShare.None,
                    IntPtr.Zero, createNew, 0, IntPtr.Zero))
                {
                    Require(!file.IsInvalid, "could not create synthetic alternate stream");
                    using (var stream = new FileStream(file, FileAccess.Write)) stream.WriteByte(42);
                }
                var fresh = f.Review();
                Require(rows.Length == 1 && f.Engine.Transfer(rows, None).Count == 0 &&
                    f.Engine.Transfer(fresh, None).Count == 0 && File.ReadAllText(f.Source) == Original,
                    "alternate stream allowed");
            }

            static void Marker(Fixture f, string name)
            {
                var before = f.Review();
                f.Folder(f.Cache, name);
                Require(before.Length == 1 && f.Engine.Transfer(before, None).Count == 0 &&
                    f.Engine.Scan(false, None, f.All).Items.Count == 0 &&
                    !File.Exists(f.Target) && File.ReadAllText(f.Source) == Original, "ignored " + name + " marker");
            }

            static void FreshTemp(Fixture f)
            {
                string directory = f.Folder(f.Root, "Temp");
                string path = f.Write(directory, "just-created.tmp", "new but backdated");
                using (var engine = new Cleanup(f.Root, new[] { BuiltIn().Single(r => r.Folder == "Temp") }))
                {
                    Require(engine.Scan(false, None, f.All).Items.Count == 0 && File.ReadAllText(path) == "new but backdated",
                        "new Temp file became eligible from old write time alone");
                }
            }

            static void OversizedBatch(Fixture f)
            {
                for (int i = 0; i < 50; i++)
                {
                    string name = "entry-" + i + ".cache";
                    f.Write(f.Cache, name, "untouched");
                    f.Track(f.Store, name + Suffix);
                }
                var batch = f.Review();
                Require(batch.Length == 51 && f.Engine.Transfer(batch, None).Count == 0 &&
                    f.Review().Length == 51 && f.Review(true).Length == 0, "accepted oversized batch");
            }

            static void BusyApp(Fixture f)
            {
                using (var process = Process.GetCurrentProcess())
                {
                    var rule = new Rule("Fixture", f.TempRule.Folder, f.TempRule.Matches, process: process.ProcessName);
                    using (var engine = new Cleanup(f.Root, new[] { rule }))
                    {
                        var scan = engine.Scan(false, None, f.All);
                        Require(scan.Items.Count == 0 && scan.Warnings.Count != 0 && File.Exists(f.Source),
                            "active app was not excluded");
                    }
                }
            }

            static void Run(string parent, string name, Action<Fixture> test)
            {
                try
                {
                    using (var fixture = new Fixture(parent)) test(fixture);
                    Console.WriteLine("[PASS] " + name);
                    passed++;
                }
                catch (Exception e)
                {
                    failed++;
                    Console.WriteLine("[FAIL] {0} / {1} (0x{2:X8}) {3}", name, e.GetType().Name, e.HResult,
                        e is InvalidOperationException ? e.Message : "");
                }
            }

            internal static int Main(string[] args)
            {
                try
                {
                    if (args.Length > 1 || (args.Length == 1 && args[0] != "--rules")) return 2;
                    Require(CheckRules(), "catalog or synthetic drive checks failed");
                    Console.WriteLine("[PASS] catalog and synthetic drive rules");
                    if (args.Length == 1) return 0;
                    if (Environment.OSVersion.Platform != PlatformID.Win32NT)
                    {
                        Console.WriteLine("[BLOCKED] Native Windows and a disposable NTFS TEMP are required.");
                        return 2;
                    }
                    string parent = Temp();
                    using (var guard = new FolderLease(parent, false))
                    {
                        Run(parent, "drive filter, selected hold, restore, re-hold, confirmation and erase", RoundTrip);
                        Run(parent, "hold and restore name collisions", Collision);
                        Run(parent, "locked source and held file", Locks);
                        Run(parent, "same size and timestamp edit before hold", RewriteSource);
                        Run(parent, "same size and timestamp edit before erase", RewriteHeld);
                        Run(parent, "creation time changes before and after hold", CreationChange);
                        Run(parent, "replacement holding file", SwapHeld);
                        Run(parent, "replacement source folder", SwapParent);
                        Run(parent, "session isolation and restore after restart", Session);
                        Run(parent, "hard link prevents erase", HardLink);
                        Run(parent, "alternate data stream prevents hold", Stream);
                        Run(parent, "active app exclusion", BusyApp);
                        Run(parent, "new project marker blocks pending hold", f => Marker(f, ".git"));
                        Run(parent, "new sync marker blocks pending hold", f => Marker(f, ".sync"));
                        Run(parent, "new backup marker blocks pending hold", f => Marker(f, "Backup"));
                        Run(parent, "new Temp file with backdated write", FreshTemp);
                        Run(parent, "more than 50 selected files", OversizedBatch);
                    }
                    Console.WriteLine("[SUMMARY] {0} passed, {1} failed (isolated NTFS scenarios)", passed, failed);
                    return failed == 0 ? 0 : 1;
                }
                catch (Exception e)
                {
                    Console.WriteLine("[BLOCKED] {0} (0x{1:X8}) {2}", e.GetType().Name, e.HResult,
                        e is InvalidOperationException ? e.Message : "");
                    return 2;
                }
            }
        }
    }
}
