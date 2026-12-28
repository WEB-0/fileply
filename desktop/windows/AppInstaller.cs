using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Threading;
using System.Windows.Forms;

namespace Fileply
{
    // Windows locks a running image. A temporary, byte-identical copy of the
    // installed app waits for *that* process to exit, then replaces only it.
    // The helper accepts no destination path, URL or shell command.
    static class AppInstaller
    {
        const string Helper = "Fileply.exe", Receipt = "windows.txt", Payload = "package.bin";
        static string Root
        {
            get
            {
                string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
                if (String.IsNullOrEmpty(local)) throw new IOException();
                return Path.Combine(local, "Fileply", "Installers");
            }
        }

        static bool Elevated()
        {
            using (var user = WindowsIdentity.GetCurrent())
                return new WindowsPrincipal(user).IsInRole(WindowsBuiltInRole.Administrator);
        }

        static void RequireLocal(string path)
        {
            if (!String.Equals(path, Path.GetFullPath(path), StringComparison.OrdinalIgnoreCase) ||
                path.Length < 4 || path[1] != ':' || path[2] != '\\' || path.IndexOf(':', 2) >= 0 ||
                new DriveInfo(Path.GetPathRoot(path)).DriveType != DriveType.Fixed) throw new IOException();
            for (string p = path; !String.IsNullOrEmpty(p); p = Path.GetDirectoryName(p))
                if ((File.GetAttributes(p) & FileAttributes.ReparsePoint) != 0) throw new IOException();
        }

        static void RequireTarget(string path)
        {
            RequireLocal(path);
            if (!String.Equals(Path.GetExtension(path), ".exe", StringComparison.OrdinalIgnoreCase) ||
                path.StartsWith(Root + "\\", StringComparison.OrdinalIgnoreCase) ||
                (File.GetAttributes(path) & (FileAttributes.Directory | FileAttributes.ReadOnly | FileAttributes.System)) != 0)
                throw new IOException();
        }

        internal static string InstallLocation()
        {
            try
            {
                if (Elevated()) return null;
                string path = Application.ExecutablePath;
                RequireTarget(path);
                return path;
            }
            catch (Exception) { return null; }
        }

        static string HashFile(string path)
        {
            RequireLocal(path);
            return AppRelease.Hash(WebRelease.Read(path, AppRelease.Limit));
        }

        static void CreateFile(string path, byte[] data)
        {
            using (var output = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                output.Write(data, 0, data.Length);
                output.Flush(true);
            }
        }

        static void Delete(string path)
        {
            try { if (File.Exists(path)) { RequireLocal(path); File.Delete(path); } }
            catch (Exception) { }
        }

        internal static void CleanUp()
        {
            // Remove only past Fileply helper copies from the dedicated directory.
            if (!Directory.Exists(Root)) return;
            RequireLocal(Root);
            foreach (string folder in Directory.EnumerateDirectories(Root))
            {
                try
                {
                    var name = Path.GetFileName(folder);
                    Guid nonce;
                    if (name.Length != 97 || name[32] != '-' || !Guid.TryParseExact(name.Substring(0, 32), "N", out nonce)
                        || Directory.GetLastWriteTimeUtc(folder) > DateTime.UtcNow.AddMinutes(-5)) continue;
                    string helper = Path.Combine(folder, Helper);
                    if (HashFile(helper) != name.Substring(33)) continue;
                    Delete(Path.Combine(folder, Receipt));
                    Delete(Path.Combine(folder, Payload));
                    Delete(helper);
                    Directory.Delete(folder, false);
                }
                catch (Exception) { }
            }
        }

        static string Signal(string id) { return @"Local\Fileply.Install." + id; }

        static Process Start(string path, string arguments, string expectedDigest)
        {
            // Hold a read lease between verification and ShellExecute. Keep
            // Windows policy, file-origin information and security prompts.
            RequireLocal(path);
            using (var lease = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                if (HashFile(path) != expectedDigest) throw new InvalidDataException();
                return Process.Start(new ProcessStartInfo(path, arguments) {
                    WorkingDirectory = Path.GetDirectoryName(path), UseShellExecute = true, Verb = "open"
                });
            }
        }

        internal static void Handoff(string target, AppRelease release, byte[] bytes)
        {
            if (target == null || target != InstallLocation() || release.Revision <= AppRelease.Build)
                throw new InvalidOperationException();
            release.VerifyImage(bytes);
            var digest = HashFile(target);
            string id = Guid.NewGuid().ToString("N") + "-" + digest;
            string folder = Path.Combine(Root, id);
            Directory.CreateDirectory(folder);
            RequireLocal(folder);
            string copy = Path.Combine(folder, Helper);
            File.Copy(target, copy, false);
            CreateFile(Path.Combine(folder, Receipt), release.Manifest);
            CreateFile(Path.Combine(folder, Payload), bytes);
            using (var process = Process.GetCurrentProcess())
            using (var ready = new EventWaitHandle(false, EventResetMode.AutoReset, Signal(id)))
            using (var helper = Start(copy, "--finish-app-update " + process.Id.ToString(CultureInfo.InvariantCulture), digest))
            {
                if (helper == null || !ready.WaitOne(15000)) throw new IOException();
            }
        }

        internal static void Warn()
        {
            MessageBox.Show("앱을 업데이트하지 못했어요. Windows 보안 설정과 저장 폴더를 확인한 후 다시 시도하세요.",
                "Fileply", MessageBoxButtons.OK, MessageBoxIcon.Information);
        }

        static string AwaitParentExit(int pid, EventWaitHandle ready, string digest, ref bool accepted)
        {
            using (var parent = Process.GetProcessById(pid))
            {
                // GetProcessById does not retain a process handle on .NET Framework.
                // Pin this process before signalling it so ExitCode survives its exit.
                if (parent.Handle == IntPtr.Zero) throw new IOException();
                string target = parent.MainModule.FileName;
                RequireTarget(target);
                if (HashFile(target) != digest || parent.HasExited) throw new InvalidDataException();
                ready.Set();
                accepted = true;
                if (!parent.WaitForExit(60000) || parent.ExitCode != 0) throw new IOException();
                return target;
            }
        }

        internal static int Finish(string pid)
        {
            bool accepted = false;
            int revision = 0;
            try
            {
                if (Elevated()) return 1;
                var current = Application.ExecutablePath;
                var folder = Path.GetDirectoryName(current);
                string digest = HashFile(current), id = Path.GetFileName(folder);
                Guid nonce;
                if (id.Length != 97 || id.Substring(32) != "-" + digest ||
                    !Guid.TryParseExact(id.Substring(0, 32), "N", out nonce) ||
                    !String.Equals(current, Path.Combine(Root, id, Helper), StringComparison.OrdinalIgnoreCase)) return 1;
                string target;
                using (var ready = EventWaitHandle.OpenExisting(Signal(id)))
                {
                    target = AwaitParentExit((int)WebRelease.Number(pid, Int32.MaxValue), ready, digest, ref accepted);
                }
                string manifest = Path.Combine(folder, Receipt), package = Path.Combine(folder, Payload);
                var release = AppRelease.Read(manifest);
                if (release.Revision <= AppRelease.Build) throw new InvalidDataException();
                revision = release.Revision;
                var data = WebRelease.Read(package, release.Size);
                release.VerifyImage(data);
                Delete(package);
                Delete(manifest);
                Install(target, digest, release, data);
                AppUpdates.RememberFailure(0);
                return 0;
            }
            catch (Exception)
            {
                if (revision > 0) AppUpdates.RememberFailure(revision);
                if (accepted) Warn();
                return 2;
            }
        }

        // IAttachmentExecute::Save invokes Windows Attachment Manager. Never
        // strip origin data or proceed if the platform rejects the download.
        [ComImport, Guid("73DB1241-1E85-4581-8E4F-A81E1D0F8C57"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IAttachmentExecute
        {
            void SetClientTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
            void SetClientGuid(ref Guid client);
            void SetLocalPath([MarshalAs(UnmanagedType.LPWStr)] string path);
            void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
            void SetSource([MarshalAs(UnmanagedType.LPWStr)] string source);
            void SetReferrer([MarshalAs(UnmanagedType.LPWStr)] string url);
            void CheckPolicy();
            void Prompt(IntPtr hwnd, int prompt, out int action);
            [PreserveSig] int Save();
        }

        static void RegisterDownload(string path, string source)
        {
            var cls = Type.GetTypeFromCLSID(new Guid("4125DD96-E03A-4103-8F70-E0597D803B9C"));
            var attachment = (IAttachmentExecute)Activator.CreateInstance(cls);
            try
            {
                attachment.SetLocalPath(path);
                attachment.SetSource(source);
                if (attachment.Save() != 0) throw new IOException();
            }
            finally { Marshal.FinalReleaseComObject(attachment); }
        }

        static string Sibling(string target, string extension)
        {
            return Path.Combine(Path.GetDirectoryName(target), "Fileply-" + Guid.NewGuid().ToString("N") + extension);
        }

        static void Install(string target, string expected, AppRelease release, byte[] data)
        {
            RequireTarget(target);
            if (HashFile(target) != expected) throw new InvalidDataException();
            // Isolate the health check from unrelated sidecar DLLs/config
            // while keeping the candidate on the same filesystem as the EXE.
            var staging = Directory.CreateDirectory(Sibling(target, ".update"));
            RequireLocal(staging.FullName);
            string candidate = Path.Combine(staging.FullName, "Fileply.exe");
            CreateFile(candidate, data);
            try
            {
                RegisterDownload(candidate, release.Download);
                using (var test = Start(candidate, "--app-health " + release.Revision.ToString(CultureInfo.InvariantCulture),
                    release.Digest))
                {
                    if (test == null || !test.WaitForExit(30000) || test.ExitCode != 0) throw new IOException();
                }
                Swap(target, expected, candidate, release, false);
            }
            finally
            {
                Delete(candidate);
                try { staging.Delete(false); } catch (IOException) { } catch (UnauthorizedAccessException) { }
            }
        }

        // A scanner may still have the new image open during rollback too.
        // Retry only while the verified source and destination are still in place.
        static void Replace(string source, string digest, string target, string expected, string backup)
        {
            for (int attempt = 0; ; attempt++)
            {
                try
                {
                    if (HashFile(source) != digest) throw new InvalidDataException();
                    var current = HashFile(target);
                    // Rollback can start with a damaged image. Never replace a
                    // different file if the destination changes during a retry.
                    if (expected == null) expected = current;
                    if (current != expected) throw new InvalidDataException();
                    File.Replace(source, target, backup);
                    return;
                }
                catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException)
                {
                    int reason = ex.HResult & 0xffff;
                    if (attempt >= 4 || (reason != 5 && reason != 32 && reason != 33) ||
                        File.Exists(backup) || !File.Exists(source) || !File.Exists(target)) throw;
                    Thread.Sleep(400);
                }
            }
        }

        // File.Replace keeps the original as a same-volume backup. If Windows
        // failed after moving the original, restore the verified backup too.
        static void Swap(string target, string expected, string candidate, AppRelease release, bool simulateFailure)
        {
            string backup = Sibling(target, ".bak");
            try
            {
                Replace(candidate, release.Digest, target, expected, backup);
                if (HashFile(backup) != expected || HashFile(target) != release.Digest || simulateFailure)
                    throw new InvalidDataException();
            }
            catch
            {
                if (File.Exists(backup) && HashFile(backup) == expected)
                {
                    if (!File.Exists(target)) File.Move(backup, target);
                    else if (!File.Exists(candidate)) Replace(backup, expected, target, null, null);
                }
                throw;
            }
            Delete(backup);
        }

        // Only wait for the test's one-time local event. No installer, input
        // files, user settings or desktop windows are opened in this child.
        internal static int TestExit(string nonce)
        {
            Guid id;
            if (!Guid.TryParseExact(nonce, "N", out id)) return 1;
            try
            {
                using (var ready = EventWaitHandle.OpenExisting(Signal("Test." + id.ToString("N"))))
                    return ready.WaitOne(15000) ? 0 : 2;
            }
            catch (Exception) { return 3; }
        }

        // No target supplied by the caller. Test the actual swap and rollback
        // with a verified copy of the running image and a synthetic old file.
        internal static int Test(string manifest)
        {
            try
            {
                var release = AppRelease.Read(manifest);
                var image = WebRelease.Read(Application.ExecutablePath, release.Size);
                release.VerifyImage(image);
                if (release.Revision != AppRelease.Build) return 2;
                // Use a second process as a disposable stand-in for the exiting
                // app. The helper must reopen it by PID and retain its exit code.
                string nonce = Guid.NewGuid().ToString("N");
                using (var ready = new EventWaitHandle(false, EventResetMode.AutoReset, Signal("Test." + nonce)))
                using (var child = Start(Application.ExecutablePath, "--test-update-exit " + nonce, release.Digest))
                {
                    bool accepted = false;
                    if (child == null ||
                        !String.Equals(AwaitParentExit(child.Id, ready, release.Digest, ref accepted),
                            Application.ExecutablePath, StringComparison.OrdinalIgnoreCase) || !accepted)
                        return 9;
                }
                var scratch = Directory.CreateDirectory(Path.Combine(Path.GetTempPath(), "Fileply-" + Guid.NewGuid().ToString("N")));
                string target = Path.Combine(scratch.FullName, "Fileply.exe"), test = Sibling(target, ".exe");
                try
                {
                    byte[] initial = new byte[] { 70, 80, 1, 2 };
                    CreateFile(target, initial);
                    string expected = AppRelease.Hash(initial);
                    CreateFile(test, initial);
                    try { Swap(target, expected, test, release, false); return 7; }
                    catch (InvalidDataException) { }
                    if (HashFile(target) != expected || !File.Exists(test)) return 8;
                    Delete(test);
                    CreateFile(test, image);
                    try { Swap(target, expected, test, release, true); return 4; }
                    catch (InvalidDataException) { }
                    if (HashFile(target) != expected || File.Exists(test)) return 5;
                    CreateFile(test, image);
                    Swap(target, expected, test, release, false);
                    if (HashFile(target) != release.Digest) return 6;
                    return 0;
                }
                finally { Delete(test); Delete(target); scratch.Delete(false); }
            }
            catch (Exception) { return 3; }
        }
    }
}
