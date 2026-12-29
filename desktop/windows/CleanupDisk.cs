using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Threading;
using Microsoft.Win32;

namespace Fileply
{
    sealed partial class Cleanup
    {
        // Keep each ancestor open without delete sharing until its descendants are done.
        internal static IDisposable InspectDiskFolder(string path) { return Open(path, true, false); }
    }

    // Read-only inventory. No browser, command line or text field supplies scan roots.
    // Lengths come from directory entries. We never open a file to read its contents.
    static partial class CleanupDisk
    {
        internal const int MaxEntries = 500000, MaxDepth = 40, MaxRows = 250;
        const long LargeFile = 100L * 1024 * 1024;
        static readonly StringComparer Names = StringComparer.OrdinalIgnoreCase;

        internal sealed class Volume
        {
            internal readonly DriveInfo Drive;
            internal readonly long Capacity, Free, Available;
            internal long Used { get { return Math.Max(0, Capacity - Free); } }
            internal Volume(DriveInfo drive)
            {
                Drive = drive;
                Capacity = drive.TotalSize;
                Free = drive.TotalFreeSpace;
                Available = drive.AvailableFreeSpace;
            }
            public override string ToString() { return Drive.Name; }
        }

        internal static Volume[] Volumes(out int unavailable)
        {
            unavailable = 0;
            var found = new List<Volume>();
            foreach (var drive in DriveInfo.GetDrives())
            {
                try
                {
                    if (drive.DriveType != DriveType.Fixed) continue;
                    if (drive.IsReady) found.Add(new Volume(drive));
                    else unavailable++;
                }
                catch (Exception ex) when (Unreadable(ex)) { unavailable++; }
            }
            return found.ToArray();
        }

        static bool Unreadable(Exception ex)
        {
            return ex is IOException || ex is UnauthorizedAccessException ||
                ex is System.Security.SecurityException || ex is ArgumentException ||
                ex is NotSupportedException || ex is System.ComponentModel.Win32Exception;
        }

        internal sealed class Row
        {
            internal string Name, Area;
            internal long Bytes;
            internal int Files;
        }

        // Keep a bounded ranking even when a drive has hundreds of thousands of entries.
        static SortedSet<Row> Ranking()
        {
            return new SortedSet<Row>(Comparer<Row>.Create((x, y) => {
                int order = y.Bytes.CompareTo(x.Bytes);
                return order != 0 ? order : String.CompareOrdinal(x.Name, y.Name);
            }));
        }
        static void Rank(SortedSet<Row> rows, Row row)
        {
            rows.Add(row);
            if (rows.Count > MaxRows) rows.Remove(rows.Max);
        }

        internal sealed class Report
        {
            internal readonly SortedSet<Row> Folders = Ranking(), Components = Ranking(), Largest = Ranking();
            internal readonly List<Row> Areas = new List<Row>();
            internal long Bytes;
            internal int Files, Visited, Excluded, Failed, TooDeep;
            internal readonly List<string> Limited = new List<string>();
            internal bool Stopped;
        }

        // Do not descend through links, offline or on-demand cloud entries. The disk
        // analyzer has no permission to inspect archives, recovery data or other accounts.
        const FileAttributes Blocked = FileAttributes.ReparsePoint | FileAttributes.Offline |
            FileAttributes.Encrypted | FileAttributes.Device | (FileAttributes)0x00440000;
        static readonly HashSet<string> Excluded = new HashSet<string>(Names) {
            "System Volume Information", "Recovery", "Windows.old", "WindowsApps", "WpSystem",
            "Boot", "EFI", "Documents and Settings", "ServiceProfiles", "systemprofile", "WinREAgent",
            "Credentials", "Protect", "Vault", "Crypto", "Ngc", "MicrosoftEdgeBackups", "Secrets",
            "Cookies", "History", "Login Data", "Web Data", "Local State", "places.sqlite", "logins.json",
            "NTUSER.DAT", "UsrClass.dat", "SAM", "SECURITY", "VibeVersionArchive", "CleanupHold",
            "Fileply 보관함", "iCloudDrive", "Dropbox", "Google Drive", "CloudStorage",
            "FileHistory", "WindowsImageBackup", "Backup", "Backups", "백업", "비밀번호", "Passwords", "Tokens"
        };

        static bool Allowed(string name, FileAttributes attributes)
        {
            if ((attributes & Blocked) != 0 || String.IsNullOrEmpty(name) || name[0] == '.' ||
                name[0] == '$' || name.EndsWith(" ", StringComparison.Ordinal) ||
                name.EndsWith(".", StringComparison.Ordinal) || Excluded.Contains(name) ||
                name.StartsWith("OneDrive", StringComparison.OrdinalIgnoreCase) ||
                name.StartsWith("Fileply Cleanup", StringComparison.OrdinalIgnoreCase)) return false;
            foreach (char ch in name)
                if (ch == '\\' || ch == '/' || ch == ':' || Char.IsControl(ch) ||
                    Char.GetUnicodeCategory(ch) == System.Globalization.UnicodeCategory.Format) return false;
            if ((attributes & (FileAttributes.Hidden | FileAttributes.System)) != 0 &&
                ((attributes & FileAttributes.Directory) == 0 ||
                    (!Names.Equals(name, "AppData") && !Names.Equals(name, "ProgramData") &&
                     !Names.Equals(name, "Windows") && !Names.Equals(name, "Users") &&
                     !Names.Equals(name, "Program Files") && !Names.Equals(name, "Program Files (x86)")))) return false;
            if (name.EndsWith(".fphold", StringComparison.OrdinalIgnoreCase)) return false;
            return true;
        }

        sealed class Profiles
        {
            internal readonly string Current, Parent;
            internal readonly HashSet<string> Other = new HashSet<string>(Names), AppRoots = new HashSet<string>(Names);
            internal Profiles(string current)
            {
                Current = current;
                Parent = Path.GetDirectoryName(current);
                foreach (string kind in new[] { "Local", "LocalLow", "Roaming" })
                    AppRoots.Add(Path.Combine(current, "AppData", kind));
            }

            // Also handle profiles relocated outside C:\Users. If the list cannot be
            // read, fail closed instead of falling back to a drive-wide traversal.
            internal static Profiles Load()
            {
                string me = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile,
                    Environment.SpecialFolderOption.DoNotVerify);
                if (String.IsNullOrEmpty(me) || !Path.IsPathRooted(me)) throw new IOException();
                var profiles = new Profiles(Path.GetFullPath(me).TrimEnd('\\'));
                using (var list = Registry.LocalMachine.OpenSubKey(
                    @"SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList", false))
                {
                    if (list == null) throw new IOException();
                    foreach (var key in list.GetSubKeyNames())
                    using (var item = list.OpenSubKey(key, false))
                    {
                        if (item == null) throw new IOException();
                        var directory = item.GetValue("ProfileImagePath") as string;
                        if (String.IsNullOrWhiteSpace(directory)) continue;
                        directory = Path.GetFullPath(directory).TrimEnd('\\');
                        if (!Names.Equals(directory, profiles.Current)) profiles.Other.Add(directory);
                    }
                }
                return profiles;
            }
        }

        struct Entry
        {
            internal readonly string Name;
            internal readonly FileAttributes Attributes;
            internal readonly long Bytes;
            internal Entry(string name, FileAttributes attributes, long bytes = 0)
            {
                Name = name; Attributes = attributes; Bytes = bytes;
            }
        }

        static IEnumerable<Entry> ReadFolder(string directory, string account)
        {
            using (Cleanup.InspectDiskFolder(directory))
            {
                // Inspect the known account directly without listing other accounts.
                if (account != null)
                {
                    var own = new DirectoryInfo(account);
                    yield return new Entry(own.Name, own.Attributes);
                    yield break;
                }
                foreach (var item in new DirectoryInfo(directory).EnumerateFileSystemInfos())
                {
                    var attr = item.Attributes;
                    var file = item as FileInfo;
                    yield return new Entry(item.Name, attr, file != null && (attr & Blocked) == 0 ? file.Length : 0);
                }
            }
        }

        const string SystemArea = "Windows", Apps = "설치 앱", Shared = "공용 앱 데이터",
            Personal = "내 파일", LocalApps = "내 앱 데이터", Other = "기타";

        static string Area(string name, int depth, string parentArea)
        {
            if (depth == 0)
            {
                if (Names.Equals(name, "Windows")) return SystemArea;
                if (Names.Equals(name, "Program Files") || Names.Equals(name, "Program Files (x86)")) return Apps;
                if (Names.Equals(name, "ProgramData")) return Shared;
            }
            if (parentArea == Personal && Names.Equals(name, "AppData")) return LocalApps;
            return parentArea;
        }

        sealed class Reader
        {
            readonly Profiles profiles;
            readonly Func<string, string, IEnumerable<Entry>> children;
            readonly CancellationToken token;
            readonly IProgress<string> progress;
            readonly Stopwatch elapsed = Stopwatch.StartNew();
            readonly Dictionary<string, Row> areas = new Dictionary<string, Row>();
            internal readonly Report Result = new Report();
            int remaining;
            string root;

            internal Reader(Profiles profiles, Func<string, string, IEnumerable<Entry>> children,
                CancellationToken token, IProgress<string> progress = null)
            {
                this.profiles = profiles;
                this.children = children;
                this.token = token;
                this.progress = progress;
            }

            internal void Measure(string volume, int limit = MaxEntries)
            {
                root = volume;
                remaining = limit;
                areas.Clear();
                Visit(root, 0, Other);
                Result.Areas.AddRange(areas.Values);
                Result.Stopped = token.IsCancellationRequested;
            }

            void Visit(string path, int depth, string area, bool accounts = false)
            {
                if (token.IsCancellationRequested) return;
                int before = Result.Files;
                long start = Result.Bytes;
                try
                {
                    foreach (var entry in children(path, accounts ? profiles.Current : null))
                    {
                        if (token.IsCancellationRequested || remaining < 0) break;
                        if (remaining-- == 0) { Result.Limited.Add(root); break; }
                        Result.Visited++;
                        if (progress != null && elapsed.ElapsedMilliseconds >= 200)
                        {
                            progress.Report(String.Format("{0} 검사 중   ·   확인 {1:N0}개   ·   파일 {2:N0}개",
                                root, Result.Visited, Result.Files));
                            elapsed.Restart();
                        }
                        if (!Allowed(entry.Name, entry.Attributes)) { Result.Excluded++; continue; }
                        string full = Path.Combine(path, entry.Name);
                        if ((entry.Attributes & FileAttributes.Directory) != 0)
                        {
                            if (depth >= MaxDepth) { Result.TooDeep++; continue; }
                            bool own = Names.Equals(full, profiles.Current);
                            bool group = Names.Equals(entry.Name, "Users") || Names.Equals(entry.Name, "Profiles") ||
                                Names.Equals(entry.Name, "Home");
                            if (profiles.Other.Contains(full) || (group && !Names.Equals(full, profiles.Parent)) ||
                                (area == SystemArea && Names.Equals(entry.Name, "config")) ||
                                (Names.Equals(entry.Name, "AppData") && !Names.Equals(path, profiles.Current)))
                            {
                                Result.Excluded++;
                                continue;
                            }
                            Visit(full, depth + 1, own ? Personal : Area(entry.Name, depth, area), group);
                            continue;
                        }
                        if (entry.Bytes < 0 || entry.Bytes > Int64.MaxValue - Result.Bytes)
                        { Result.Failed++; continue; }
                        Row summary;
                        if (!areas.TryGetValue(area, out summary))
                        {
                            summary = new Row { Name = root, Area = area };
                            areas.Add(area, summary);
                        }
                        summary.Files++;
                        summary.Bytes += entry.Bytes;
                        Result.Files++;
                        Result.Bytes += entry.Bytes;
                        if (entry.Bytes >= LargeFile)
                            Rank(Result.Largest, new Row { Name = full, Area = area, Files = 1, Bytes = entry.Bytes });
                    }
                }
                catch (Exception ex) when (Unreadable(ex)) { Result.Failed++; }

                if (depth == 0 || accounts || before == Result.Files) return;
                var folder = new Row { Name = path, Area = area, Files = Result.Files - before, Bytes = Result.Bytes - start };
                Rank(Result.Folders, folder);
                // Rank direct children separately so a deep cache tree cannot crowd
                // out other apps. Publisher and system directories keep their actual names.
                if ((depth == 2 && (area == Apps || area == Shared || area == SystemArea)) ||
                    (area == LocalApps && profiles.AppRoots.Contains(Path.GetDirectoryName(path))))
                    Rank(Result.Components, folder);
            }
        }

        internal static Report Scan(IEnumerable<Volume> selected, CancellationToken token, IProgress<string> progress)
        {
            if (token.IsCancellationRequested) return new Report { Stopped = true };
            var reader = new Reader(Profiles.Load(), ReadFolder, token, progress);
            foreach (var volume in selected)
            {
                if (token.IsCancellationRequested) { reader.Result.Stopped = true; break; }
                try
                {
                    if (volume.Drive.DriveType != DriveType.Fixed || !volume.Drive.IsReady)
                    { reader.Result.Failed++; continue; }
                    reader.Measure(volume.Drive.Name);
                }
                catch (Exception ex) when (Unreadable(ex)) { reader.Result.Failed++; }
            }
            return reader.Result;
        }
    }
}
