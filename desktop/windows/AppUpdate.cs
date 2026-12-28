using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Win32;

namespace Fileply
{
    // Binary releases have a distinct signing key and domain separator.
    // No URL, path, command or arguments are taken from a manifest.
    sealed class AppRelease
    {
        internal const int Build = 220;
        internal const int Limit = 64 * 1024 * 1024;
        internal const string Feed = "https://fileply.kr/app-updates/v1/windows.txt";
        internal readonly byte[] Manifest;
        internal readonly int Revision, Size;
        internal readonly string Digest, Download;

        internal AppRelease(byte[] wire)
        {
            if (wire.Length > WebRelease.ManifestLimit ||
                Array.Exists(wire, b => b != 10 && (b < 32 || b > 126))) throw new InvalidDataException();
            string[] fields = Encoding.ASCII.GetString(wire).Split('\n');
            if (fields.Length != 7 || fields[6] != "" || fields[0] != "Fileply-App-v1" || fields[1] != "windows" ||
                !Regex.IsMatch(fields[4], @"\A[0-9a-f]{64}\z") ||
                !Regex.IsMatch(fields[5], @"\A[A-Za-z0-9+/]{512}\z")) throw new InvalidDataException();
            using (var rsa = WebRelease.PublicKey(true))
                if (!rsa.VerifyData(wire, 0, wire.Length - fields[5].Length - 1, Convert.FromBase64String(fields[5]),
                    HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1)) throw new InvalidDataException();
            Revision = (int)WebRelease.Number(fields[2], Int32.MaxValue);
            Size = (int)WebRelease.Number(fields[3], Limit);
            Digest = fields[4];
            Manifest = wire;
            Download = "https://fileply.kr/downloads/Fileply.exe?v=" + fields[2];
        }

        internal static string Hash(byte[] data)
        {
            using (var sha = SHA256.Create())
                return BitConverter.ToString(sha.ComputeHash(data)).Replace("-", "").ToLowerInvariant();
        }

        internal void VerifyImage(byte[] data)
        {
            if (data.Length != Size || data.Length < 2 || data[0] != 'M' || data[1] != 'Z' ||
                Hash(data) != Digest) throw new InvalidDataException();
        }

        internal static AppRelease Read(string path)
        {
            return new AppRelease(WebRelease.Read(path, WebRelease.ManifestLimit));
        }

        // Read-only publisher check. This command never installs or runs an input file.
        internal static int Verify(string[] args)
        {
            try
            {
                if (args.Length != 3 && args.Length != 4) return 1;
                var release = Read(args[1]);
                if (args.Length == 4 && release.Revision <= WebRelease.Number(args[3], Int32.MaxValue)) return 2;
                release.VerifyImage(WebRelease.Read(args[2], release.Size));
                return 0;
            }
            catch (Exception) { return 3; }
        }

        internal static void SelfTest()
        {
            using (var native = WebRelease.PublicKey(true))
            using (var web = WebRelease.PublicKey())
                if (native.ToXmlString(false) == web.ToXmlString(false)) throw new InvalidDataException();
            try
            {
                new AppRelease(Encoding.ASCII.GetBytes("Fileply-App-v1\nwindows\n221\n5\n" +
                    new string('a', 64) + "\n" + new string('A', 512) + "\n"));
            }
            catch (InvalidDataException) { return; }
            catch (CryptographicException) { return; }
            throw new InvalidDataException();
        }
    }

    sealed class AppUpdates : IDisposable
    {
        const string Key = @"HKEY_CURRENT_USER\Software\Fileply\Desktop";
        readonly object gate = new object();
        CancellationTokenSource request;
        readonly string target;
        bool disposed;
        AppRelease pending;
        byte[] payload;
        internal volatile string Status;
        internal bool Automatic { get; private set; }
        internal bool Busy { get { lock (gate) return request != null; } }
        internal bool Supported { get { return target != null; } }

        internal AppUpdates()
        {
            try
            {
                target = AppInstaller.InstallLocation();
                if (target == null)
                {
                    Status = "앱 업데이트 · 일반 권한으로 로컬 폴더에서 실행하세요";
                    return;
                }
                Automatic = !Object.Equals(Registry.GetValue(Key, "AutomaticUpdates", 1), 0);
                Status = Automatic ? "앱 자동 업데이트 켜짐" : "앱 자동 업데이트 꺼짐";
                AppInstaller.CleanUp();
            }
            catch (Exception) { Status = "앱 설정을 확인하지 못했어요"; }
        }

        internal static void RememberFailure(int revision)
        {
            try { Registry.SetValue(Key, "FailedBuild", revision, RegistryValueKind.DWord); }
            catch (Exception) { }
        }

        void Cancel()
        {
            if (request != null) request.Cancel();
            request = null;
            pending = null;
            payload = null;
        }

        internal void SetAutomatic(bool value)
        {
            Registry.SetValue(Key, "AutomaticUpdates", value ? 1 : 0, RegistryValueKind.DWord);
            lock (gate)
            {
                Automatic = value;
                Cancel();
                Status = value ? "앱 자동 업데이트 켜짐" : "앱 자동 업데이트 꺼짐";
            }
            if (value) Check(true);
        }

        internal void Check(bool manual)
        {
            CancellationTokenSource operation;
            lock (gate)
            {
                if (disposed || target == null || (!manual && !Automatic) || request != null) return;
                operation = request = new CancellationTokenSource();
                Status = "앱 업데이트 확인 중…";
            }
            var token = operation.Token;
            Task.Run(async () => {
                try
                {
                    var release = new AppRelease(await WebUpdates.Download(AppRelease.Feed, WebRelease.ManifestLimit, token));
                    lock (gate)
                    {
                        if (request != operation) return;
                        if (pending != null)
                        {
                            if (release.Revision < pending.Revision ||
                                (release.Revision == pending.Revision && release.Digest != pending.Digest))
                                throw new InvalidDataException();
                            if (release.Revision == pending.Revision) { Status = "종료할 때 앱 업데이트 적용"; return; }
                        }
                        if (release.Revision == AppRelease.Build) { Status = "앱이 최신 상태입니다"; return; }
                        if (release.Revision < AppRelease.Build) throw new InvalidDataException();
                        if (!Automatic) { Status = "새 앱이 있어요 · 앱 자동 업데이트를 켜세요"; return; }
                        if (!manual && Object.Equals(Registry.GetValue(Key, "FailedBuild", 0), release.Revision))
                        {
                            Status = "앱 업데이트 확인을 눌러 다시 시도하세요";
                            return;
                        }
                        Status = "새 앱을 내려받는 중…";
                    }
                    var data = await WebUpdates.Download(release.Download, release.Size, token);
                    release.VerifyImage(data);
                    lock (gate)
                    {
                        if (request != operation) return;
                        pending = release;
                        payload = data;
                        Status = "종료할 때 앱 업데이트 적용";
                    }
                }
                catch (Exception)
                {
                    lock (gate)
                        if (request == operation)
                            Status = pending != null ? "종료할 때 앱 업데이트 적용" : "앱 업데이트 확인 실패 · 다음에 다시 시도";
                }
                finally
                {
                    lock (gate) { if (request == operation) request = null; }
                    operation.Dispose();
                }
            });
        }

        // Only the tray's explicit Quit command can reach this handoff.
        internal void OnQuit()
        {
            lock (gate)
            {
                if (pending == null) return;
                try { AppInstaller.Handoff(target, pending, payload); }
                catch (Exception) { RememberFailure(pending.Revision); AppInstaller.Warn(); }
            }
        }

        public void Dispose()
        {
            lock (gate) { disposed = true; Cancel(); }
        }
    }
}
