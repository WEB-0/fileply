using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Threading;
using Microsoft.Win32.SafeHandles;

namespace Fileply
{
    sealed partial class Cleanup
    {
        [DllImport("advapi32.dll")]
        static extern uint GetSecurityInfo(SafeFileHandle handle, uint type, uint flags, out IntPtr owner,
            IntPtr group, out IntPtr acl, IntPtr systemAcl, out IntPtr descriptor);
        [DllImport("advapi32.dll")]
        static extern uint GetSecurityDescriptorLength(IntPtr descriptor);
        [DllImport("kernel32.dll")]
        static extern IntPtr LocalFree(IntPtr memory);
        [DllImport("shell32.dll")]
        static extern int SHGetKnownFolderPath(ref Guid id, uint flags, IntPtr token, out IntPtr path);

        // Read the owner of the already-open object, never a second look-up by name.
        static bool OwnedByCurrentUser(SafeFileHandle file, bool privateAccess)
        {
            const uint fileObject = 1, ownerInfo = 1, daclInfo = 4;
            IntPtr owner, acl, descriptor = IntPtr.Zero;
            try
            {
                if (GetSecurityInfo(file, fileObject, privateAccess ? ownerInfo | daclInfo : ownerInfo,
                    out owner, IntPtr.Zero, out acl, IntPtr.Zero, out descriptor) != 0 || owner == IntPtr.Zero) return false;
                using (var identity = WindowsIdentity.GetCurrent())
                {
                    var me = identity.User;
                    if (me == null || me != new SecurityIdentifier(owner)) return false;
                    if (!privateAccess) return true;
                    if (acl == IntPtr.Zero || descriptor == IntPtr.Zero) return false;
                    uint size = GetSecurityDescriptorLength(descriptor);
                    if (size == 0 || size > 1024 * 1024) return false;
                    var raw = new byte[size];
                    Marshal.Copy(descriptor, raw, 0, raw.Length);
                    return PrivateAccess(new RawSecurityDescriptor(raw, 0).DiscretionaryAcl, me);
                }
            }
            catch (Exception e) when (Inaccessible(e)) { return false; }
            finally { if (descriptor != IntPtr.Zero) LocalFree(descriptor); }
        }

        static bool OwnedByCurrentUser(SafeFileHandle file) { return OwnedByCurrentUser(file, false); }

        static bool PrivateAccess(RawAcl acl, SecurityIdentifier me)
        {
            if (acl == null || acl.Count == 0) return false;
            bool mine = false;
            foreach (GenericAce entry in acl)
            {
                var ace = entry as CommonAce;
                if (ace == null || ace.IsCallback) return false;
                if (ace.AceQualifier == AceQualifier.AccessDenied) continue;
                if (ace.AceQualifier != AceQualifier.AccessAllowed) return false;
                var principal = ace.SecurityIdentifier;
                bool inheritedOnly = (ace.AceFlags & AceFlags.InheritOnly) != 0;
                if (principal == me) mine |= !inheritedOnly;
                else if (inheritedOnly && principal.IsWellKnown(WellKnownSidType.CreatorOwnerSid)) continue;
                else if (!principal.IsWellKnown(WellKnownSidType.LocalSystemSid) &&
                    !principal.IsWellKnown(WellKnownSidType.BuiltinAdministratorsSid)) return false;
            }
            return mine;
        }

        static readonly HashSet<string> Downloaders = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
            "chrome", "msedge", "firefox", "brave", "opera", "vivaldi", "chromium", "waterfox", "librewolf", "whale",
            "floorp", "zen", "arc", "idman", "fdm", "jdownloader2", "aria2c", "yandex", "AvastBrowser",
            "AVGBrowser", "slimjet", "dragon", "browser"
        };
        static bool BrowserActive()
        {
            var tasks = Process.GetProcesses();
            try { return tasks.Any(task => Downloaders.Contains(task.ProcessName)); }
            finally { foreach (var task in tasks) task.Dispose(); }
        }

        static readonly HashSet<string> PartialTypes = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
            ".zip", ".7z", ".rar", ".gz", ".tar", ".iso", ".exe", ".msi", ".msix", ".dmg", ".apk",
            ".mp3", ".mp4", ".mov", ".mkv", ".webm", ".wav", ".pdf"
        };
        static bool IsPartialDownload(string name)
        {
            if (String.IsNullOrWhiteSpace(name) || name.Length > 175 || name[0] == '.' || name[0] == '~' ||
                name.IndexOfAny(new[] { '\\', '/', ':', '"', '<', '>', '|', '?', '*' }) >= 0 ||
                name.Any(c => Char.IsControl(c) || Char.GetUnicodeCategory(c) == System.Globalization.UnicodeCategory.Format))
                return false;
            bool chromium = Extension(name, ".crdownload");
            if (!chromium && !Extension(name, ".part")) return false;
            string stem = name.Substring(0, name.Length - (chromium ? ".crdownload" : ".part").Length);
            string lower = stem.Normalize().ToLowerInvariant();
            foreach (var sensitive in new[] { "password", "credential", "secret", "token", "keychain", "wallet", "id_rsa",
                "id_ed25519", "backup", "passkey", "private_key", ".pem.", ".key.", ".kdbx.", ".pfx.", ".p12.",
                "인증서", "비밀번호", "백업", "개인정보", "보안" })
                if (lower.Contains(sensitive)) return false;
            if (stem.Trim() != stem || stem.EndsWith(".", StringComparison.Ordinal) || stem.Contains("..")) return false;
            // A bare .part may be intentional split-archive data.
            return PartialTypes.Contains(Path.GetExtension(stem)) ||
                (chromium && !stem.Contains(".") && stem.StartsWith("Unconfirmed ", StringComparison.OrdinalIgnoreCase) &&
                 stem.Length > 12 && stem.Substring(12).All(ch => ch >= '0' && ch <= '9'));
        }

        static bool DownloadLocation(string profile, string folder, bool separate)
        {
            if (String.IsNullOrEmpty(profile) || String.IsNullOrEmpty(folder)) return false;
            string[] parts = profile.Split('\\');
            if (parts.Length != 3 || parts[0].Length != 2 || parts[0][1] != ':' ||
                !String.Equals(parts[1], "Users", StringComparison.OrdinalIgnoreCase) ||
                String.IsNullOrWhiteSpace(parts[2]) || parts[2].StartsWith(".", StringComparison.Ordinal) ||
                parts[2].IndexOfAny(new[] { '/', ':', '"' }) >= 0 ||
                new[] { "Default", "Public", "Default User", "All Users" }.Contains(parts[2], StringComparer.OrdinalIgnoreCase))
                return false;
            if (!separate) return String.Equals(folder, profile + @"\Downloads", StringComparison.OrdinalIgnoreCase);
            return folder.Length == 12 && Char.ToUpperInvariant(folder[0]) >= 'A' && Char.ToUpperInvariant(folder[0]) <= 'Z' &&
                Char.ToUpperInvariant(folder[0]) != Char.ToUpperInvariant(profile[0]) &&
                String.Equals(folder.Substring(1), @":\Downloads", StringComparison.OrdinalIgnoreCase);
        }

        // Only the account's registered Windows Downloads folder is considered.
        // A redirected Downloads on another local volume is Explorer-only.
        static string DownloadRoot(string profile) { return DownloadRoot(profile, null); }
        static string DownloadRoot(string profile, string[] externalDrives)
        {
            var id = new Guid("374DE290-123F-4565-9164-39C4925E467B");
            const uint dontVerify = 0x00004000;
            IntPtr buffer = IntPtr.Zero;
            try
            {
                if (SHGetKnownFolderPath(ref id, dontVerify, IntPtr.Zero, out buffer) != 0 || buffer == IntPtr.Zero) return null;
                string path = Marshal.PtrToStringUni(buffer);
                if (!DownloadLocation(profile, path, externalDrives != null)) return null;
                string drive = Path.GetPathRoot(path);
                if (externalDrives != null && !externalDrives.Contains(drive, StringComparer.OrdinalIgnoreCase)) return null;
                if (!LocalFolder(path) || !String.Equals(new DriveInfo(drive).DriveFormat, "NTFS",
                    StringComparison.OrdinalIgnoreCase) || BrowserActive()) return null;
                using (var guard = new FolderLease(path, false, true))
                {
                    if (!OwnedByCurrentUser(guard.Leaf, true)) return null;
                    foreach (string marker in new[] { ".git", ".hg", ".svn", ".idea", ".vscode", "package.json",
                        "Cargo.toml", "go.mod", "pyproject.toml", ".dropbox", ".sync", "desktop.sync", ".stfolder" })
                    {
                        try { File.GetAttributes(Path.Combine(path, marker)); return null; }
                        catch (FileNotFoundException) { }
                    }
                }
                return path;
            }
            catch (Exception e) when (Inaccessible(e)) { return null; }
            finally { if (buffer != IntPtr.Zero) Marshal.FreeCoTaskMem(buffer); }
        }

        // An Explorer preview never becomes a Cleanup.Item. There is no transfer
        // or delete API for a download registered on a different volume.
        internal sealed class DownloadPreview
        {
            internal readonly string FilePath;
            internal readonly Stamp Info;
            internal readonly long Changed;
            internal DownloadPreview(string path, Stamp info, long changed) { FilePath = path; Info = info; Changed = changed; }
        }

        static string ExternalDownloads(string[] roots)
        {
            if (roots == null || roots.Length == 0) return null;
            string profilePath = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile,
                Environment.SpecialFolderOption.DoNotVerify);
            return DownloadRoot(profilePath, roots);
        }

        static readonly Rule PreviewRule = new Rule("미완료 다운로드", "Downloads", IsPartialDownload, 30);

        internal static List<DownloadPreview> PreviewDownloads(string[] roots, CancellationToken token, Result report)
        {
            var previews = new List<DownloadPreview>();
            try
            {
                token.ThrowIfCancellationRequested();
                string directory = ExternalDownloads(roots);
                if (directory == null) return previews;
                using (var guard = new FolderLease(directory, false, true))
                {
                    if (!OwnedByCurrentUser(guard.Leaf, true)) return previews;
                    int examined = 0;
                    foreach (string path in Directory.EnumerateFiles(directory))
                    {
                        token.ThrowIfCancellationRequested();
                        if (++examined > MaxVisited || previews.Count >= 500)
                        { report.Warnings.Add("다른 드라이브의 다운로드 일부만 표시"); break; }
                        string name = Path.GetFileName(path);
                        if (!Allowed(PreviewRule, name, DateTime.MinValue, DateTime.UtcNow, false)) continue;
                        try
                        {
                            using (var file = Open(path, false, false, ownerCheck: true))
                            {
                                var stamp = Inspect(file);
                                var changed = ChangeTime(file);
                                if (stamp.Length > 0 && OwnedByCurrentUser(file, true) &&
                                    StaleDownload(stamp, changed, DateTime.UtcNow) &&
                                    Allowed(PreviewRule, name, stamp.Modified, DateTime.UtcNow, false))
                                    previews.Add(new DownloadPreview(path, stamp, changed));
                            }
                        }
                        catch (Exception e) when (Inaccessible(e)) { report.Skipped++; }
                    }
                }
            }
            catch (Exception e) when (Inaccessible(e)) { report.Warnings.Add("다른 드라이브의 다운로드 확인 불가"); }
            return previews;
        }

        [DllImport("shell32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
        static extern int SHParseDisplayName(string path, IntPtr context, out IntPtr item, uint requested, out uint attributes);
        [DllImport("shell32.dll", ExactSpelling = true)]
        static extern int SHOpenFolderAndSelectItems(IntPtr item, uint count, IntPtr items, uint flags);

        internal static bool ShowDownload(DownloadPreview preview, string[] roots)
        {
            IntPtr item = IntPtr.Zero;
            try
            {
                string directory = ExternalDownloads(roots);
                string name = Path.GetFileName(preview.FilePath);
                if (directory == null || Path.Combine(directory, name) != preview.FilePath ||
                    !Allowed(PreviewRule, name, preview.Info.Modified, DateTime.UtcNow, false)) return false;
                using (var guard = new FolderLease(directory, false, true))
                using (var file = Open(preview.FilePath, false, false, ownerCheck: true))
                {
                    if (!OwnedByCurrentUser(guard.Leaf, true) || !OwnedByCurrentUser(file, true) ||
                        !Inspect(file).Equals(preview.Info) || ChangeTime(file) != preview.Changed ||
                        !StaleDownload(preview.Info, preview.Changed, DateTime.UtcNow)) return false;
                    uint attributes;
                    return SHParseDisplayName(preview.FilePath, IntPtr.Zero, out item, 0, out attributes) == 0 &&
                        item != IntPtr.Zero && SHOpenFolderAndSelectItems(item, 0, IntPtr.Zero, 0) == 0;
                }
            }
            catch (Exception e) when (Inaccessible(e)) { return false; }
            finally { if (item != IntPtr.Zero) Marshal.FreeCoTaskMem(item); }
        }

        static bool DownloadRulesPass()
        {
            const string profile = @"C:\Users\Example";
            if (!DownloadLocation(profile, profile + @"\Downloads", false) ||
                !DownloadLocation(profile, @"D:\Downloads", true) ||
                DownloadLocation(profile, @"D:\Downloads", false) ||
                DownloadLocation(profile, @"C:\Downloads", true)) return false;
            foreach (string bad in new[] { @"\\host\share\Downloads", @"D:\shared\Downloads", @"C:\Users\Other\Downloads",
                @"C:\Users\Example\OneDrive\Downloads", @"C:\Users\Example\..\Example\Downloads" })
                if (DownloadLocation(profile, bad, false) || DownloadLocation(profile, bad, true)) return false;
            foreach (var bad in new[] { "video.mp4", "work.part", "file.001.part", "archive.zip.part.exe",
                "credentials.zip.part", "part.pdf.crdownload.lnk", "passwords.pdf.crdownload", ".hidden.zip.part",
                "비밀번호.pdf.part", "private.pem.zip.part", @"..\setup.exe.crdownload", "secret\u202e.zip.part", "login.key.crdownload" })
                if (IsPartialDownload(bad)) return false;
            var me = new SecurityIdentifier("S-1-5-21-101-102-103-1001");
            var privateAcl = new RawAcl(GenericAcl.AclRevision, 2);
            if (PrivateAccess(null, me) || PrivateAccess(privateAcl, me)) return false;
            privateAcl.InsertAce(0, new CommonAce(AceFlags.None, AceQualifier.AccessAllowed, 0x1f01ff, me, false, null));
            if (!PrivateAccess(privateAcl, me)) return false;
            privateAcl.InsertAce(1, new CommonAce(AceFlags.None, AceQualifier.AccessAllowed,
                0x120089, new SecurityIdentifier("S-1-1-0"), false, null));
            if (PrivateAccess(privateAcl, me)) return false;
            privateAcl[1].AceFlags = AceFlags.InheritOnly | AceFlags.ObjectInherit;
            if (PrivateAccess(privateAcl, me)) return false;
            var now = DateTime.UtcNow;
            if (!Allowed(PreviewRule, "setup.iso.part", now.AddDays(-31), now, false) ||
                Allowed(PreviewRule, "setup.iso.part", now.AddDays(-29), now, false)) return false;
            return IsPartialDownload("영상.mp4.crdownload") && IsPartialDownload("setup.iso.part") &&
                IsPartialDownload("Unconfirmed 12345.crdownload");
        }
    }
}
