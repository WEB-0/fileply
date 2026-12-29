using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace Fileply
{
    // This command is for an isolated Windows runner. No file paths are requested,
    // only synthetic files are opened in a fresh WebView2 profile.
    sealed partial class Explorer
    {
        internal static void TestShell()
        {
            Type type = Type.GetTypeFromCLSID(new Guid("9BA05972-F6A8-11CF-A442-00A0C90A8F39"));
            var windows = (IShellWindows)Activator.CreateInstance(type);
            try
            {
                int count = windows.Count;
                if (count < 0) throw new InvalidOperationException();
                if (count > 0) Release(windows.Item(0));
                object location = null, root = null;
                int hwnd;
                object desktop = windows.FindWindowSW(ref location, ref root, 8, out hwnd, 1);
                // Noninteractive CI service sessions may not have a desktop shell.
                if (desktop != null) Release(MatchView(desktop, IntPtr.Zero, true));
            }
            finally { Release(windows); }
        }
    }

    sealed partial class Cleanup
    {
        // Exercise profile discovery and system statistics using synthetic paths only.
        internal static void CheckCoverage(string scratch)
        {
            var token = System.Threading.CancellationToken.None;
            var account = Path.Combine(scratch, "MockAccount");
            var holding = Path.Combine(account, Holding);
            var files = new[] {
                @"Google\Chrome\User Data\Default\Cache\Cache_Data\f_1234ab",
                @"Google\Chrome\User Data\Profile 2\Code Cache\js\1122334455667788_0",
                @"Mozilla\Firefox\Profiles\ab12cdef.default-release\cache2\entries\" + new string('A', 40),
                @"Roaming\Code\GPUCache\f_99abcd",
                @"Roaming\Slack\Cache\Cache_Data\f_ff0000",
                @"Microsoft\Windows\Explorer\thumbcache_256.db",
                @"Microsoft\Windows\Explorer\thumbcache_idx.db",
                @"Google\Chrome\User Data\Profile 2\Cache\Cache_Data\Cookies",
                @"Google\Chrome\User Data\System Profile\Cache\Cache_Data\f_000000",
                @"Roaming\Code\Local Storage\f_99abcd",
                @"Roaming\UnityHub\DawnWebGPUCache\f_00ab12",
                @"Roaming\TIDAL\DawnGraphiteCache\abcdef0123456789_1",
                @"AMD\DxCache\abcdef0123456789.par",
                @"AMD\DxCache\manual.par",
                @"BraveSoftware\Brave-Browser-Beta\User Data\Default\Cache\Cache_Data\f_ac00ef",
                @"Downloads\example.zip.crdownload"
            }.Select(name => Path.Combine(holding, name + Suffix)).Concat(new[] {
                Path.Combine(account, "Windows.old", "Windows", "mock-system.dat"),
                Path.Combine(account, "Windows.old", "Users", "mock-personal.dat"),
                Path.Combine(account, "Windows.old", "Program Files", "mock-program.dat")
            }).ToArray();
            var folders = new HashSet<string>();
            try
            {
                foreach (string path in files)
                {
                    for (string folder = Path.GetDirectoryName(path); folder != scratch; folder = Path.GetDirectoryName(folder))
                        folders.Add(folder);
                    Directory.CreateDirectory(Path.GetDirectoryName(path));
                    File.WriteAllText(path, "synthetic");
                }
                var roaming = Path.Combine(account, "Roaming");
                folders.Add(roaming);
                Directory.CreateDirectory(roaming);
                using (var engine = new Cleanup(account, BuiltIn(), roaming, true))
                {
                    var all = engine.Scan(true, token);
                    var chrome = engine.Scan(true, token, new Scope(Area.All, "", "Chrome"));
                    var apps = engine.Scan(true, token, new Scope(Area.Work, ""));
                    var media = engine.Scan(true, token, new Scope(Area.Media, ""));
                    string drive = Path.GetPathRoot(account);
                    var current = engine.Scan(true, token, Scope.ForDrives(new[] { drive }));
                    var other = engine.Scan(true, token, Scope.ForDrives(new[] { drive == @"Z:\" ? @"Y:\" : @"Z:\" }));
                    if (all.Items.Count != 10 || all.Items.Any(engine.Eligible) ||
                        current.Items.Count != 10 || other.Items.Count != 0 ||
                        media.Items.Count != 1 || media.Items[0].Group.App != "TIDAL" ||
                        chrome.Items.Count != 2 || chrome.Items.Any(item => item.Group.App != "Chrome") ||
                        apps.Items.Count != 1 || apps.Items[0].Group.App != "Slack") throw new InvalidOperationException();
                    var fakeSystem = new SystemReport("테스트", Path.Combine(holding, @"Microsoft\Windows\Explorer"));
                    File.SetLastWriteTimeUtc(files[5], DateTime.UtcNow.AddDays(-40));
                    Measure(fakeSystem, token);
                    if (fakeSystem.Count != 2 || fakeSystem.Bytes != 18 || fakeSystem.OlderBytes != 9)
                        throw new InvalidOperationException();
                    var previous = ProtectedFolders(Path.Combine(account, "Windows"), Path.Combine(account, "ProgramData"), account)
                        .Single(report => report.Folder == Path.Combine(account, "Windows.old", "Windows"));
                    Measure(previous, token);
                    if (previous.Count != 1 || previous.Bytes != 9 || previous.Skipped != 0) throw new InvalidOperationException();
                }
            }
            finally
            {
                foreach (string path in files) File.Delete(path);
                foreach (string folder in folders.OrderByDescending(name => name.Length))
                    if (Directory.Exists(folder)) Directory.Delete(folder);
            }
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern bool CreateHardLink(string link, string file, IntPtr security);

        // Called only by --windows-test, with a newly created test directory.
        internal static void CheckMoves(string scratch)
        {
            // Use generated shader caches here. New Temp files remain protected even with an old write time.
            var shader = BuiltIn().Single(rule => rule.Folder == "D3DSCache");
            var engine = new Cleanup(scratch, new[] { shader });
            var token = System.Threading.CancellationToken.None;
            string temp = Directory.CreateDirectory(Path.Combine(scratch, shader.Folder)).FullName;
            string original = Path.Combine(temp, "시험.cache");
            string recent = Path.Combine(temp, "today.cache");
            string doc = Path.Combine(temp, "notes.txt");
            string holding = Path.Combine(scratch, Holding);
            string stored = Path.Combine(holding, shader.Folder, "시험.cache" + Suffix);
            string conflict = Path.Combine(scratch, "conflict.txt");
            string displaced = Path.Combine(scratch, "displaced.txt");
            string linked = Path.Combine(scratch, "linked.txt");
            string direct = Path.Combine(holding, shader.Folder, "manual.cache" + Suffix);
            try
            {
                File.WriteAllText(original, "Synthetic temp");
                File.WriteAllText(recent, "Recent");
                File.WriteAllText(doc, "Personal document");
                File.SetLastWriteTimeUtc(original, DateTime.UtcNow.AddDays(-40));
                File.SetLastWriteTimeUtc(doc, DateTime.UtcNow.AddDays(-40));
                var rows = engine.Scan(false, token).Items.ToArray();
                if (rows.Length != 1 || rows[0].Original != original) throw new InvalidOperationException();
                using (File.Open(original, FileMode.Open, FileAccess.Read, FileShare.Read))
                    if (engine.Transfer(rows, token).Count != 0) throw new InvalidOperationException();
                var row = rows[0];
                var differentParent = row.Parent;
                differentParent.IdLow ^= 1;
                var replacedFolder = new Item(row.Group, row.Path, row.Original, false, row.File, differentParent, row.Changed);
                var alteredTime = new Item(row.Group, row.Path, row.Original, false, row.File, row.Parent, row.Changed + 1);
                if (engine.Transfer(new[] { replacedFolder, alteredTime }, token).Count != 0 || !File.Exists(original))
                    throw new InvalidOperationException();
                File.AppendAllText(original, " changed");
                if (engine.Transfer(rows, token).Count != 0) throw new InvalidOperationException();
                File.SetLastWriteTimeUtc(original, DateTime.UtcNow.AddDays(-40));
                rows = engine.Scan(false, token).Items.ToArray();
                if (engine.Transfer(rows, token).Count != 1 || File.Exists(original)) throw new InvalidOperationException();
                var archived = engine.Scan(true, token).Items.ToArray();
                bool ntfs = String.Equals(new DriveInfo(Path.GetPathRoot(scratch)).DriveFormat, "NTFS", StringComparison.OrdinalIgnoreCase);
                if (archived.Length != 1 || engine.Eligible(archived[0]) != ntfs ||
                    engine.EraseSelected(rows, "삭제", token).Count != 0 ||
                    engine.EraseSelected(archived, "삭제 ", token).Count != 0 ||
                    engine.EraseSelected(archived, "삭제", new System.Threading.CancellationToken(true)).Count != 0)
                    throw new InvalidOperationException();
                using (var another = new Cleanup(scratch, new[] { shader }))
                {
                    var old = another.Scan(true, token).Items.ToArray();
                    if (old.Length != 1 || another.Eligible(old[0]) || another.EraseSelected(old, "삭제", token).Count != 0 ||
                        another.EraseSelected(archived, "삭제", token).Count != 0 ||
                        engine.EraseSelected(old, "삭제", token).Count != 0) throw new InvalidOperationException();
                }
                File.WriteAllText(original, "Conflict");
                if (archived.Length != 1 || engine.Transfer(archived, token).Count != 0 ||
                    File.ReadAllText(original) != "Conflict") throw new InvalidOperationException();
                File.Move(original, conflict);
                if (engine.Transfer(archived, token).Count != 1 || File.ReadAllText(original) != "Synthetic temp changed")
                    throw new InvalidOperationException();
                if (ntfs)
                {
                    // Only synthetic files from this new isolated test directory are used.
                    Func<Item[]> holdAgain = () => {
                        File.SetLastWriteTimeUtc(original, DateTime.UtcNow.AddDays(-40));
                        var next = engine.Scan(false, token).Items.ToArray();
                        if (next.Length != 1 || engine.Transfer(next, token).Count != 1) throw new InvalidOperationException();
                        var review = engine.Scan(true, token).Items.ToArray();
                        if (review.Length != 1 || !engine.Eligible(review[0])) throw new InvalidOperationException();
                        return review;
                    };
                    var changed = holdAgain();
                    File.AppendAllText(stored, " edited");
                    if (engine.EraseSelected(changed, "삭제", token).Count != 0 || engine.Eligible(changed[0]))
                        throw new InvalidOperationException();
                    changed = engine.Scan(true, token).Items.ToArray();
                    if (changed.Length != 1 || engine.Eligible(changed[0]) || engine.Transfer(changed, token).Count != 1)
                        throw new InvalidOperationException();
                    var replaced = holdAgain();
                    File.Move(stored, displaced);
                    File.WriteAllText(stored, "Inserted by hand");
                    File.SetLastWriteTimeUtc(stored, replaced[0].File.Modified);
                    if (engine.EraseSelected(replaced, "삭제", token).Count != 0 ||
                        File.ReadAllText(stored) != "Inserted by hand") throw new InvalidOperationException();
                    var manual = engine.Scan(true, token).Items.ToArray();
                    if (manual.Length != 1 || engine.Eligible(manual[0]) ||
                        engine.EraseSelected(manual, "삭제", token).Count != 0) throw new InvalidOperationException();
                    File.Move(stored, direct);
                    File.Move(displaced, original);
                    var approvedSource = engine.Scan(false, token).Items.ToArray();
                    if (approvedSource.Length != 1 || engine.Transfer(approvedSource, token).Count != 1)
                        throw new InvalidOperationException();
                    var both = engine.Scan(true, token).Items.ToArray();
                    var approved = Array.FindAll(both, engine.Eligible);
                    if (both.Length != 2 || approved.Length != 1 || approved[0].Path != stored ||
                        engine.EraseSelected(both, "삭제", token).Count != 0 ||
                        engine.EraseSelected(archived, "삭제", token).Count != 0 ||
                        engine.EraseSelected(approved, "삭제", token).Count != 1 || File.Exists(stored) ||
                        File.ReadAllText(direct) != "Inserted by hand") throw new InvalidOperationException();
                    File.Move(direct, original);
                    var linkTest = holdAgain();
                    if (!CreateHardLink(linked, stored, IntPtr.Zero) ||
                        engine.EraseSelected(linkTest, "삭제", token).Count != 0 ||
                        !File.Exists(stored) || !File.Exists(linked)) throw new InvalidOperationException();
                }
                if (File.ReadAllText(doc) != "Personal document" || File.ReadAllText(recent) != "Recent")
                    throw new InvalidOperationException();
            }
            finally
            {
                engine.Dispose();
                foreach (var path in new[] { original, recent, doc, stored, conflict, displaced, linked, direct }) File.Delete(path);
                foreach (var path in new[] { temp, Path.Combine(holding, shader.Folder), holding, Path.GetDirectoryName(holding) })
                    if (Directory.Exists(path)) Directory.Delete(path);
            }
        }
    }

    static class TestWindows
    {
        internal static int Run(Bundle bundle)
        {
            if (Environment.OSVersion.Platform != PlatformID.Win32NT) return 10;
            int stage = 11;
            try
            {
                stage = 13;
                Explorer.TestShell();
                stage = 14;
                using (var hotkey = new Hotkey(delegate { }, bundle.ShiftShortcut))
                {
                    if (!hotkey.Enable(true)) return 15;
                    hotkey.Enable(false);
                    using (var second = new Hotkey(delegate { }, bundle.ShiftShortcut))
                    {
                        if (!second.Enable(true)) return 16;
                    }
                }
                stage = 17;
                using (var tray = new Tray(bundle, true)) Application.DoEvents();
                stage = 18;
                // WebView2 may restrict files inside the app's private LocalAppData
                // directory. Use disposable documents outside the app profile.
                var root = Environment.GetEnvironmentVariable("RUNNER_TEMP") ?? Path.GetTempPath();
                var parent = Directory.CreateDirectory(Path.Combine(root, "Fileply-" + Guid.NewGuid().ToString("N")));
                var paths = new[] {
                    Path.Combine(parent.FullName, "교육지원청_안내 (여의도중-123 (정보)).HOX"),
                    Path.Combine(parent.FullName, "신청서(서식) [여의도중-124 (첨부)].odt"),
                    Path.Combine(parent.FullName, "교육지원청_수업 자료 (여의도중-125 (본문)).txt")
                };
                try
                {
                    stage = 30;
                    Cleanup.CheckMoves(parent.FullName);
                    stage = 31;
                    Cleanup.CheckCoverage(parent.FullName);
                    stage = 18;
                    foreach (var file in paths) File.WriteAllText(file, "Fileply test");
                    stage = 32;
                    if (!CleanupDisk.CheckFixture(parent.FullName)) return stage;
                    stage = 18;
                    Browser.Validate(paths);
                    return CheckWorkspace(bundle, paths);
                }
                finally
                {
                    foreach (var path in paths) File.Delete(path);
                    parent.Delete();
                }
            }
            catch (Exception e)
            {
                Console.Error.WriteLine("Fileply smoke check {0}: {1} (0x{2:X8})",
                    stage, e.GetType().Name, e.HResult);
                return stage;
            }
        }

        static int CheckWorkspace(Bundle bundle, string[] paths)
        {
            int stage = 18;
            using (var form = new Workspace(bundle, paths, true))
            {
                form.Shown += async delegate {
                    try
                    {
                        for (var i = 0; i < 200 && !form.Failed; i++)
                        {
                            await Task.Delay(150);
                            if (!form.Delivered) continue;
                            stage = await form.CheckSelection();
                            if (stage == 0 || stage >= 30) break;
                        }
                    }
                    catch (Exception) { stage = 29; }
                    finally { if (!form.IsDisposed) form.Close(); }
                };
                Application.Run(form);
                return form.Failed ? 19 : stage;
            }
        }
    }
}
