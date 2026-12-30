using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Threading;
using Microsoft.Win32.SafeHandles;

namespace Fileply
{
    // Native UI only. Neither the web workspace nor a command line can supply paths.
    // A held file mirrors one fixed source location. No manifest or restore path is trusted.
    sealed partial class Cleanup : IDisposable
    {
        const int MaxVisited = 50000, MaxListed = 5000;
        internal const int MaxSelection = 50;
        readonly object operation = new object();
        volatile bool disposed;
        // Only the exact objects issued by this instance can authorize a file operation.
        // A review does not keep a dismissed result list or any source handles alive.
        readonly ConditionalWeakTable<Item, Review> reviews = new ConditionalWeakTable<Item, Review>();
        const string Suffix = ".fphold";
#if FILEPLY_STORE
        // Windows redirects new AppData folders of a packaged app to the package's own
        // LocalCache. Every opened path is verified, so name that real folder instead.
        static readonly string Holding = Path.Combine(PackageCache(), @"Fileply.Store\CleanupHold");
        [DllImport("kernel32.dll", CharSet=CharSet.Unicode)]
        static extern int GetCurrentPackageFamilyName(ref uint length, StringBuilder name);
        static string PackageCache()
        {
            var family = new StringBuilder(256);
            uint length = (uint)family.Capacity;
            // An unpacked copy, as run by the package tests, has no identity or redirection.
            return GetCurrentPackageFamilyName(ref length, family) == 0
                ? @"Packages\" + family + @"\LocalCache\Local" : "";
        }
#else
        const string Holding = @"Fileply\CleanupHold";
#endif
        readonly string local, roaming, profile;
        readonly Rule[] rules;
        readonly bool profileDiscovery;
        readonly Dictionary<string, Rule> profiles = new Dictionary<string, Rule>(StringComparer.Ordinal);
        internal sealed class Rule
        {
            internal readonly string Title, Folder, ProcessName, App;
            internal readonly Area Kind;
            internal readonly bool Roaming;
            internal readonly Func<string, bool> Matches;
            internal readonly int Days;
            internal Rule(string title, string folder, Func<string, bool> matches, int days = 7, string process = null,
                          string app = "Windows", Area kind = Area.Windows, bool roaming = false)
            {
                Title = title;
                Folder = folder;
                Matches = matches;
                Days = days;
                ProcessName = process;
                App = app;
                Kind = kind;
                Roaming = roaming;
            }
            internal bool InUse()
            {
                if (ProcessName == null) return false;
                var running = Process.GetProcessesByName(ProcessName);
                foreach (var process in running) process.Dispose();
                return running.Length != 0;
            }
        }

        internal sealed class Item
        {
            internal readonly Rule Group;
            internal readonly string Path, Original;
            internal readonly bool Held;
            internal readonly Stamp File, Parent;
            internal readonly long Changed;
            // Only a new holding-folder scan can attach a session receipt.
            internal readonly object Receipt;
            internal Item(Rule group, string path, string original, bool held, Stamp file, Stamp parent, long changed, object receipt = null)
            {
                Group = group; Path = path; Original = original; Held = held; File = file; Receipt = receipt;
                Parent = parent; Changed = changed;
            }
        }

        internal sealed class Result
        {
            internal Scope Range;
            internal readonly List<Item> Items = new List<Item>();
            internal readonly List<string> Warnings = new List<string>();
            internal int Skipped;
            internal bool Limited;
        }

        internal static bool SafeSelection(Item[] selected)
        {
            if (selected == null || selected.Length == 0 || selected.Length > MaxSelection) return false;
            var paths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var item in selected)
            {
                if (item == null || item.Group == null || String.IsNullOrEmpty(item.Path) ||
                    item.Held != selected[0].Held || !paths.Add(item.Path) ||
                    (item.Group.Kind == Area.Downloads && selected.Length != 1)) return false;
            }
            return true;
        }

        static bool Hex(string text)
        {
            foreach (char ch in text) if (!Uri.IsHexDigit(ch)) return false;
            return text.Length > 0;
        }
        static bool BrowserEntry(string name)
        {
            return (name.Length == 8 && name.StartsWith("f_", StringComparison.OrdinalIgnoreCase) && Hex(name.Substring(2))) ||
                (name.Length == 18 && name[16] == '_' && (name[17] == '0' || name[17] == '1') && Hex(name.Substring(0,16)));
        }
        static bool Extension(string name, string suffix)
        {
            return name.Length > suffix.Length && name.EndsWith(suffix, StringComparison.OrdinalIgnoreCase);
        }
        static bool SafeSegment(string name)
        {
            if (String.IsNullOrEmpty(name) || name.Length > 255 || name.EndsWith(" ", StringComparison.Ordinal) ||
                name.EndsWith(".", StringComparison.Ordinal) || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 ||
                name.IndexOfAny(new [] { '\\', '/', ':', '<', '>', '"', '|', '?', '*' }) >= 0) return false;
            for (int index = 0; index < name.Length; index++)
            {
                char ch = name[index];
                if (Char.IsControl(ch) || Char.GetUnicodeCategory(name, index) == System.Globalization.UnicodeCategory.Format) return false;
                if (!Char.IsSurrogate(ch)) continue;
                if (!Char.IsSurrogatePair(name, index)) return false;
                index++;
            }
            var stem = name.Split('.')[0].TrimEnd().ToUpperInvariant();
            if (stem == "AUX" || stem == "CON" || stem == "PRN" || stem == "NUL" || stem == "CONIN$" ||
                stem == "CONOUT$" || stem == "CLOCK$") return false;
            return stem.Length != 4 || (!stem.StartsWith("COM", StringComparison.Ordinal) && !stem.StartsWith("LPT", StringComparison.Ordinal)) ||
                "0123456789¹²³".IndexOf(stem[3]) < 0;
        }
        static bool Allowed(Rule rule, string name, DateTime written, DateTime now, bool held)
        {
            return SafeSegment(name) && name.Length <= 190 && name[0] != '.' &&
                rule.Matches(name) && (held || written <= now.AddDays(-rule.Days));
        }

        internal static Cleanup CurrentUser()
        {
            using (var identity = WindowsIdentity.GetCurrent())
                if (new WindowsPrincipal(identity).IsInRole(WindowsBuiltInRole.Administrator))
                    throw new UnauthorizedAccessException();
            return new Cleanup(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData, Environment.SpecialFolderOption.DoNotVerify), BuiltIn(),
                Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData, Environment.SpecialFolderOption.DoNotVerify), true,
                Environment.GetFolderPath(Environment.SpecialFolder.UserProfile, Environment.SpecialFolderOption.DoNotVerify));
        }

        Cleanup(string root, Rule[] rules, string appData = null, bool discoverProfiles = false, string userProfile = null)
        {
            if (!LocalFolder(root)) throw new IOException();
            local = root; this.rules = rules;
            if (userProfile != null)
            {
                if (!LocalFolder(userProfile) || !SafeAppLocation(local, "Local", userProfile)) throw new IOException();
                profile = userProfile;
            }
            if (LocalFolder(appData) && (profile == null || SafeAppLocation(appData, "Roaming", profile)) &&
                !String.Equals(root, appData, StringComparison.OrdinalIgnoreCase)) roaming = appData;
            profileDiscovery = discoverProfiles;
        }
        static bool SafeAppLocation(string path, string leaf, string owner = null)
        {
            if (!path.EndsWith(@"\AppData\" + leaf, StringComparison.OrdinalIgnoreCase)) return false;
            if (owner != null && path.Substring(3).StartsWith(@"Users\", StringComparison.OrdinalIgnoreCase) &&
                !String.Equals(path.Substring(3), owner.Substring(3) + @"\AppData\" + leaf, StringComparison.OrdinalIgnoreCase)) return false;
            foreach (string name in path.Split('\\'))
                switch (name.ToUpperInvariant())
                {
                    case "WINDOWS": case "WINDOWS.OLD": case "PROGRAM FILES": case "PROGRAM FILES (X86)":
                    case "PROGRAMDATA": case "PUBLIC": case "DEFAULT": case "DROPBOX": case "GOOGLE DRIVE":
                    case "ICLOUDDRIVE": case "ICLOUD DRIVE": case "GOOGLEDRIVE": case "CLOUDSTORAGE":
                    case "WINDOWSAPPS": case "SYSTEM VOLUME INFORMATION": case "SYSTEM32": case "RECOVERY":
                    case "SERVICEPROFILES": case "BACKUP": case "BACKUPS": return false;
                    default:
                        if (name.StartsWith("OneDrive", StringComparison.OrdinalIgnoreCase) ||
                            name.StartsWith(".") || name.StartsWith("$")) return false;
                        break;
                }
            return true;
        }
        static bool SameDrive(string a, string b)
        {
            return a != null && b != null && a.Length >= 3 && b.Length >= 3 &&
                String.Compare(a, 0, b, 0, 3, StringComparison.OrdinalIgnoreCase) == 0;
        }
        internal bool SeparateRoaming { get { return roaming != null && !SameDrive(local, roaming); } }
        string HoldingRoot(bool fromRoaming)
        {
            return Path.Combine(fromRoaming && SeparateRoaming ? roaming : local, Holding);
        }
        bool DownloadsAvailable()
        {
            return SameDrive(profile, local) &&
                String.Equals(DownloadRoot(profile), Path.Combine(profile, "Downloads"), StringComparison.OrdinalIgnoreCase);
        }
        static bool StaleDownload(Stamp info, long changed, DateTime now)
        {
            return Stale(info, changed, now, 30);
        }
        static bool Stale(Stamp info, long changed, DateTime now, int days)
        {
            var cutoff = now.AddDays(-days);
            var epoch = DateTime.FromFileTimeUtc(0);
            return info.Created > epoch && info.Created <= cutoff && info.Modified > epoch && info.Modified <= cutoff &&
                changed > 0 && DateTime.FromFileTimeUtc(changed) <= cutoff;
        }
        static bool AgeAllowed(Rule rule, Stamp info, long changed, DateTime now)
        {
            if (rule.Kind == Area.Downloads) return StaleDownload(info, changed, now);
            if (rule.Kind == Area.Windows && (rule.Folder.Equals("Temp", StringComparison.OrdinalIgnoreCase) ||
                rule.Folder.StartsWith(@"Temp\", StringComparison.OrdinalIgnoreCase) ||
                rule.Folder.Equals("CrashDumps", StringComparison.OrdinalIgnoreCase) ||
                rule.Folder.StartsWith(@"Microsoft\Windows\WER\", StringComparison.OrdinalIgnoreCase)))
                return Stale(info, changed, now, rule.Days);
            return info.Modified > DateTime.FromFileTimeUtc(0) && info.Modified <= now.AddDays(-rule.Days);
        }
        static bool LocalFolder(string path)
        {
            return !String.IsNullOrEmpty(path) && path.Length >= 4 && path[1] == ':' && path[2] == '\\' &&
                path == Path.GetFullPath(path) && new DriveInfo(Path.GetPathRoot(path)).DriveType == DriveType.Fixed;
        }
        string DirectoryFor(Rule rule, bool held)
        {
            if (!held && rule.Kind == Area.Downloads) return Path.Combine(profile, "Downloads");
            string home = rule.Roaming ? roaming : local;
            if (held) home = rule.Roaming ? Path.Combine(HoldingRoot(true), "Roaming") : HoldingRoot(false);
            return Path.Combine(home, rule.Folder);
        }

        static readonly string[] ProtectedMarkers = {
            ".git", ".hg", ".svn", ".idea", ".vscode", "package.json", "Cargo.toml", "go.mod", "pyproject.toml",
            ".dropbox", ".sync", ".stfolder", ".syncthing", "desktop.sync", ".backup", "backup.json",
            "VibeVersionArchive", "WindowsImageBackup", "FileHistory"
        };

        static bool MarkerAbsent(string folder, string marker)
        {
            try { File.GetAttributes(Path.Combine(folder, marker)); return false; }
            catch (FileNotFoundException) { return true; }
            catch (Exception e) when (Inaccessible(e)) { return false; }
        }

        // Call with the directory chain locked. Stop at the fixed AppData/holding root.
        static bool CleanFolder(string folder, string baseFolder)
        {
            if (String.IsNullOrEmpty(baseFolder) || !folder.StartsWith(baseFolder + @"\", StringComparison.OrdinalIgnoreCase)) return false;
            for (string part = folder; !String.Equals(part, baseFolder, StringComparison.OrdinalIgnoreCase); part = Path.GetDirectoryName(part))
            {
                foreach (string marker in ProtectedMarkers) if (!MarkerAbsent(part, marker)) return false;
                if (part == folder && (!MarkerAbsent(part, "Backup") || !MarkerAbsent(part, "Backups") ||
                    !MarkerAbsent(part, "백업"))) return false;
            }
            return true;
        }

        bool CleanLocation(Rule rule, bool held)
        {
            string home = held ? HoldingRoot(rule.Roaming) : rule.Kind == Area.Downloads ? profile : rule.Roaming ? roaming : local;
            return CleanFolder(DirectoryFor(rule, held), home);
        }

        internal Result Scan(bool held, CancellationToken token, Scope scope = null)
        {
            lock (operation)
                return disposed ? new Result() : ScanCore(held, token, scope);
        }

        Result ScanCore(bool held, CancellationToken token, Scope scope)
        {
            var result = new Result { Range = scope };
            // Keep a busy system volume from consuming the separate roaming drive's budget.
            var drives = scope?.IndividualDrives();
            if (drives != null)
            {
                foreach (var drive in drives)
                {
                    token.ThrowIfCancellationRequested();
                    if (!drive.Covers(local) && !drive.Covers(roaming)) continue;
                    var batch = ScanCore(held, token, drive);
                    result.Items.AddRange(batch.Items);
                    result.Warnings.AddRange(batch.Warnings);
                    result.Skipped += batch.Skipped;
                    result.Limited |= batch.Limited;
                }
                result.Items.Sort((a, b) => b.File.Length.CompareTo(a.File.Length));
                return result;
            }
            var running = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);
            int visited = 0;
            DateTime now = DateTime.UtcNow;
            foreach (var rule in Candidates(held, scope, result, token))
            {
                if (disposed) break;
                token.ThrowIfCancellationRequested();
                if (String.IsNullOrEmpty(rule.Folder) || !Array.TrueForAll(rule.Folder.Split('\\'), SafeSegment)) continue;
                string folder = DirectoryFor(rule, held);
                try
                {
                    if (!held && rule.ProcessName != null)
                    {
                        bool active;
                        if (!running.TryGetValue(rule.ProcessName, out active))
                        {
                            active = rule.InUse();
                            running.Add(rule.ProcessName, active);
                            if (active) result.Warnings.Add(rule.ProcessName + " 실행 중");
                        }
                        if (active) continue;
                    }
                    using (var guard = new FolderLease(folder, false, true))
                    {
                        if (!CleanLocation(rule, held)) { result.Skipped++; continue; }
                        Stamp parent;
                        if (!GetFileInformationByHandle(guard.Leaf, out parent) || !parent.KnownIdentity) throw new IOException();
                        var parentID = Identity(guard.Leaf);
                        // A missing original folder is still listed for manual recovery.
                        FileIdentity? restoreTo = held ? RestoreDirectory(rule) : null;
                        foreach (var path in Directory.EnumerateFiles(folder))
                        {
                            if (disposed) break;
                            token.ThrowIfCancellationRequested();
                            if (++visited > MaxVisited || result.Items.Count == MaxListed)
                            {
                                result.Limited = true;
                                break;
                            }
                            string name = Path.GetFileName(path);
                            if (held)
                            {
                                if (!Extension(name, Suffix)) continue;
                                name = name.Substring(0, name.Length - Suffix.Length);
                            }
                            if (!Allowed(rule, name, DateTime.MinValue, now, held)) continue;
                            try
                            {
                                using (var handle = Open(path, false, false, ownerCheck: true))
                                {
                                    if (rule.Kind == Area.Downloads && !OwnedByCurrentUser(handle, true)) { result.Skipped++; continue; }
                                    long changed = ChangeTime(handle);
                                    var info = Inspect(handle);
                                    if (info.Length <= 0 || !Allowed(rule, name, info.Modified, now, held)) continue;
                                    if (!held && !AgeAllowed(rule, info, changed, now)) continue;
                                    if (!held && (path.Length >= 260 || Path.Combine(DirectoryFor(rule, true), name + Suffix).Length >= 260))
                                    { result.Skipped++; continue; }
                                    var receipt = held ? CheckReceipt(path, rule, info, guard, handle) : null;
                                    var review = new Review { File = Identity(handle), Parent = parentID, RestoreTo = restoreTo };
                                    if (review.File.Volume != parentID.Volume || changed != ChangeTime(handle)) { result.Skipped++; continue; }
                                    var item = new Item(rule, path, Path.Combine(DirectoryFor(rule, false), name), held,
                                        info, parent, changed, receipt);
                                    reviews.Add(item, review);
                                    result.Items.Add(item);
                                }
                            }
                            catch (Exception e) when (Inaccessible(e)) { result.Skipped++; }
                        }
                    }
                }
                catch (DirectoryNotFoundException) { }
                catch (Exception e) when (Inaccessible(e)) { result.Warnings.Add(rule.App + " 접근 불가"); }
                if (visited > MaxVisited || result.Items.Count == MaxListed) { result.Limited = true; break; }
            }
            result.Items.Sort((a, b) => b.File.Length.CompareTo(a.File.Length));
            return result;
        }
        static bool Inaccessible(Exception e)
        {
            return e is IOException || e is UnauthorizedAccessException || e is System.Security.SecurityException ||
                   e is InvalidOperationException || e is System.ComponentModel.Win32Exception || e is ArgumentException ||
                   e is NotSupportedException;
        }

        internal List<Item> Transfer(Item[] selection, CancellationToken token, bool downloadsConfirmed = false)
        {
            lock (operation)
            {
                if (disposed || token.IsCancellationRequested || !SafeSelection(selection) ||
                    !Array.TrueForAll(selection, Issued)) return new List<Item>();
                return MoveReviewed(selection, token, downloadsConfirmed);
            }
        }

        bool Issued(Item item)
        {
            Review review;
            return !disposed && item != null && reviews.TryGetValue(item, out review) && Registered(item.Group);
        }

        FileIdentity? RestoreDirectory(Rule group)
        {
            try
            {
                using (var folder = new FolderLease(DirectoryFor(group, false), false, true))
                    return Identity(folder.Leaf);
            }
            catch (Exception e) when (Inaccessible(e)) { return null; }
        }

        static bool MatchesReview(Item item, Review review, FolderLease from, SafeFileHandle file)
        {
            Stamp parent;
            return from.Valid(Path.GetDirectoryName(item.Path)) && AtPath(file, item.Path, true) &&
                GetFileInformationByHandle(from.Leaf, out parent) && SameObject(parent, item.Parent) &&
                Identity(from.Leaf).Equals(review.Parent) && Identity(file).Equals(review.File) &&
                OwnedByCurrentUser(file, item.Group.Kind == Area.Downloads) && item.File.Equals(Inspect(file)) &&
                ChangeTime(file) == item.Changed;
        }

        List<Item> MoveReviewed(Item[] selection, CancellationToken token, bool downloadsConfirmed)
        {
            var moved = new List<Item>();
            foreach (var item in selection)
            {
                if (disposed || token.IsCancellationRequested) break;
                try
                {
                    Review review;
                    string name = Path.GetFileName(item.Original);
                    if (!reviews.TryGetValue(item, out review) || item.Group.InUse() ||
                        (item.Held && !review.RestoreTo.HasValue) ||
                        (item.Group.Kind == Area.Downloads && ((!item.Held && !downloadsConfirmed) || !DownloadsAvailable())) ||
                        !Allowed(item.Group, name, item.File.Modified, DateTime.UtcNow, item.Held) ||
                        (!item.Held && !AgeAllowed(item.Group, item.File, item.Changed, DateTime.UtcNow))) continue;
                    string source = DirectoryFor(item.Group, item.Held), target = DirectoryFor(item.Group, !item.Held);
                    if (item.Original != Path.Combine(DirectoryFor(item.Group, false), name) ||
                        item.Path != Path.Combine(source, item.Held ? name + Suffix : name)) continue;
                    string dest = Path.Combine(target, item.Held ? name : name + Suffix);
                    // Keep both sides accessible to the .NET Framework directory enumerator.
                    if (dest.Length >= 260 || item.Path.Length >= 260 || !SameDrive(source, target)) continue;
                    using (var home = HomeLease(item.Group.Roaming))
                    using (var other = item.Group.Roaming && !SeparateRoaming ? HomeLease(false) : null)
                    using (var from = new FolderLease(source, false, true))
                    using (var file = Open(item.Path, false, true, ownerCheck: true))
                    {
                        // Do not create even an empty holding directory for a changed source.
                        if (!MatchesReview(item, review, from, file) || !CleanLocation(item.Group, item.Held) ||
                            disposed || token.IsCancellationRequested) continue;
                        using (var to = new FolderLease(target, !item.Held, true))
                        {
                            var destination = Identity(to.Leaf);
                            if (destination.Volume != review.File.Volume ||
                                (item.Held && !review.RestoreTo.Value.Equals(destination)) ||
                                !CleanLocation(item.Group, !item.Held) ||
                                (item.Group.Kind == Area.Downloads && !DownloadsAvailable()) ||
                                item.Group.InUse() || !to.Valid(target) || !MatchesReview(item, review, from, file) ||
                                disposed || token.IsCancellationRequested) continue;
                            Rename(file, dest);
                            // The kernel committed a non-replacing rename. Bookkeeping failure
                            // must never trigger a retry, deletion or a path-based rollback.
                            moved.Add(item);
                            reviews.Remove(item);
                            if (item.Held) Release(item.Path);
                            else if (item.Group.Kind != Area.Downloads) Remember(item, review, file, dest, to);
                        }
                    }
                }
                catch (Exception e) when (Inaccessible(e)) { /* Remains in the review list. */ }
            }
            return moved;
        }

        internal void ShowHoldingFolder(bool fromRoaming = false)
        {
            if (disposed) throw new ObjectDisposedException(nameof(Cleanup));
            string folder = HoldingRoot(fromRoaming);
            using (var home = HomeLease(fromRoaming && SeparateRoaming))
            using (var guard = new FolderLease(folder, false, true))
            using (Process.Start(new ProcessStartInfo(folder) { UseShellExecute = true, Verb = "open" })) { }
        }

        // Do not follow junctions or links. Keep all path components open without
        // delete sharing while enumerating or moving. Only an archive path may be created.
        sealed class FolderLease : IDisposable
        {
            readonly List<SafeFileHandle> handles = new List<SafeFileHandle>();
            readonly List<string> paths = new List<string>();
            internal SafeFileHandle Leaf { get { return handles[handles.Count-1]; } }
            internal FolderLease(string folder, bool create, bool ownerCheck = false)
            {
                try
                {
                    string path = Path.GetPathRoot(folder);
                    foreach (var part in folder.Substring(path.Length).Split('\\'))
                    {
                        if (!SafeSegment(part)) throw new IOException();
                        path = Path.Combine(path, part);
                        if (create && !Directory.Exists(path)) Directory.CreateDirectory(path);
                        handles.Add(Open(path, true, false, ownerCheck: ownerCheck && path == folder));
                        paths.Add(path);
                    }
                    if (paths.Count == 0 || path != folder) throw new IOException();
                }
                catch { Dispose(); throw; }
            }
            internal bool Valid(string expected)
            {
                if (paths[paths.Count - 1] != expected) return false;
                for (int i = 0; i < handles.Count; i++)
                {
                    Stamp current;
                    if (!GetFileInformationByHandle(handles[i], out current) ||
                        (current.Attributes & (FileAttributes.Directory | FileAttributes.ReparsePoint |
                            FileAttributes.Offline | (FileAttributes)0x005c0000)) != FileAttributes.Directory ||
                        !AtPath(handles[i], paths[i])) return false;
                }
                return OwnedByCurrentUser(Leaf);
            }
            public void Dispose() { foreach (var handle in handles) handle.Dispose(); }
        }

        [StructLayout(LayoutKind.Sequential)]
        internal struct Stamp
        {
            internal FileAttributes Attributes;
            internal uint CreationLow, CreationHigh, AccessLow, AccessHigh, WrittenLow, WrittenHigh;
            internal uint Volume, SizeHigh, SizeLow, Links, IdHigh, IdLow;
            internal long Length { get { return ((long)SizeHigh << 32) | SizeLow; } }
            internal bool KnownIdentity { get { return IdHigh != 0 || IdLow != 0; } }
            internal DateTime Created { get { return DateTime.FromFileTimeUtc(((long)CreationHigh << 32) | CreationLow); } }
            internal DateTime Modified { get { return DateTime.FromFileTimeUtc(((long)WrittenHigh << 32) | WrittenLow); } }
        }

        [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
        static extern SafeFileHandle CreateFile(string name, uint access, FileShare share, IntPtr security,
            uint disposition, uint flags, IntPtr template);
        [DllImport("kernel32.dll", SetLastError=true)]
        static extern bool GetFileInformationByHandle(SafeFileHandle file, out Stamp info);
        [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
        static extern uint GetFinalPathNameByHandle(SafeFileHandle file, StringBuilder path, uint length, uint flags);
        [DllImport("kernel32.dll", SetLastError=true)]
        static extern bool SetFileInformationByHandle(SafeFileHandle file, int kind, byte[] data, uint length);

        static SafeFileHandle Open(string path, bool directory, bool moving, bool pin = false, bool ownerCheck = false)
        {
            const uint listDirectory = 1, attributes = 0x80, deleteAccess = 0x10000, openExisting = 3;
            const uint openReparsePoint = 0x00200000, directoryAccess = 0x02000000, readControl = 0x20000;
            // Attribute-only opens do not participate in Windows sharing checks.
            // Request directory access as well to prevent renaming path components.
            var file = CreateFile(path, attributes | (moving ? deleteAccess : 0) | (directory ? listDirectory : 0) |
                (ownerCheck ? readControl : 0),
                moving ? FileShare.None : pin ? FileShare.ReadWrite | FileShare.Delete : FileShare.ReadWrite, IntPtr.Zero, openExisting,
                openReparsePoint | (directory ? directoryAccess : 0), IntPtr.Zero);
            try
            {
                if (file.IsInvalid)
                {
                    int code = Marshal.GetLastWin32Error();
                    if (directory && (code == 2 || code == 3)) throw new DirectoryNotFoundException();
                    throw new IOException();
                }
                Stamp stamp;
                if (!GetFileInformationByHandle(file, out stamp) ||
                    (stamp.Attributes & (FileAttributes.ReparsePoint | FileAttributes.Offline | (FileAttributes)0x00440000)) != 0 ||
                    stamp.Attributes.HasFlag(FileAttributes.Directory) != directory) throw new IOException();
                if (!AtPath(file, path, !directory)) throw new IOException();
                if (ownerCheck && (!OwnedByCurrentUser(file) || (stamp.Attributes & (FileAttributes)0x00180000) != 0))
                    throw new UnauthorizedAccessException();
                return file;
            }
            catch { file.Dispose(); throw; }
        }

        static Stamp Inspect(SafeFileHandle file)
        {
            Stamp info;
            if (!GetFileInformationByHandle(file, out info) || !info.KnownIdentity || info.Links != 1 ||
                !SingleDataStream(file, info.Length) ||
                (info.Attributes & (FileAttributes.ReadOnly | FileAttributes.Hidden | FileAttributes.System |
                  FileAttributes.Directory | FileAttributes.ReparsePoint | FileAttributes.Offline |
                  FileAttributes.Encrypted | FileAttributes.Device | (FileAttributes)0x005c0000)) != 0)
                throw new IOException();
            info.AccessLow = info.AccessHigh = 0; // The act of opening a file can update access time.
            return info;
        }

        static void Rename(SafeFileHandle file, string destination)
        {
            // FILE_RENAME_INFO with zero flags and a null root handle. Passing
            // the reviewed handle avoids reopening a replaced file by name.
            const int FileRenameInfo = 3;
            var name = new UnicodeEncoding(false, false, true).GetBytes(destination);
            int lengthOffset = 2 * IntPtr.Size;
            var data = new byte[lengthOffset + 4 + name.Length + 2];
            BitConverter.GetBytes(name.Length).CopyTo(data, lengthOffset);
            name.CopyTo(data, lengthOffset + 4);
            if (!SetFileInformationByHandle(file, FileRenameInfo, data, (uint)data.Length)) throw new IOException();
        }

        internal static bool CheckRules()
        {
            if (!CheckCatalog() || !CheckSystemCatalog() || !CleanupDisk.CheckRules() || !DownloadRulesPass()) return false;
            if (!Confirmed("삭제") || Confirmed("삭제 ") || Confirmed(" 삭제") ||
                Confirmed("삭제\n") || Confirmed("") || Confirmed(null)) return false;
            var file = new Stamp { Volume = 1, IdLow = 5, CreationHigh = 6, Links = 1, SizeLow = 10 };
            var other = file;
            if (!SameObject(file, other) || !file.Equals(other) || SameObject(new Stamp(), new Stamp())) return false;
            other.IdLow++;
            if (SameObject(file, other)) return false;
            other = file;
            other.Volume++;
            if (SameObject(file, other)) return false;
            other = file;
            other.SizeLow++;
            if (file.Equals(other)) return false;
            var now = DateTime.UtcNow;
            var old = now.AddDays(-31).ToFileTimeUtc();
            var stale = new Stamp { CreationLow = (uint)old, CreationHigh = (uint)(old >> 32),
                WrittenLow = (uint)old, WrittenHigh = (uint)(old >> 32) };
            if (!StaleDownload(stale, old, now) || StaleDownload(stale, now.ToFileTimeUtc(), now)) return false;
            stale.CreationHigh = (uint)(now.ToFileTimeUtc() >> 32);
            if (StaleDownload(stale, old, now)) return false;
            var rules = BuiltIn();
            var temp = rules[0];
            if (!Allowed(temp, "old.tmp", now.AddDays(-8), now, false) ||
                Allowed(temp, "recent.tmp", now.AddDays(-6), now, false) ||
                Allowed(rules[1], "recent.dmp", now.AddDays(-10), now, false)) return false;
            foreach (string bad in new[] { @"..\escape.tmp", "alternate:stream.tmp", "temp.tmp.exe",
                                         "shortcut.lnk", "NUL.tmp", "계획서.pdf", "notes\u202e.tmp" })
                if (Allowed(temp, bad, now.AddYears(-1), now, false) || Allowed(temp, bad, now, now, true)) return false;
            return BrowserEntry("f_A1234b") && BrowserEntry("d001f0071234abcd_0") &&
                !BrowserEntry("Cookies") && !BrowserEntry("History") && !BrowserEntry("Login Data");
        }
    }
}
