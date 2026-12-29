using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;

namespace Fileply
{
    // Unpack only immutable application content. No user file is copied into
    // this directory. Only its site/ child is addressable from the WebView.
    sealed class Bundle : IDisposable
    {
        const string SiteResource = "Fileply.Site.zip";
        const string Core = "Microsoft.Web.WebView2.Core";
        const string Forms = "Microsoft.Web.WebView2.WinForms";
        internal readonly string Site, Loader, Profile;
        internal readonly WebUpdates Updates;
        internal string ActiveSite { get { return Updates == null ? Site : Updates.Site; } }
        internal readonly bool ShiftShortcut;
        readonly string scratch;
        readonly FileStream loaderLease;
        static readonly Dictionary<string,Assembly> sdk = new Dictionary<string,Assembly>();

        static Stream Resource(string name)
        {
            var data = typeof(Bundle).Assembly.GetManifestResourceStream(name);
            if (data == null) throw new InvalidDataException("Missing resource: " + name);
            return data;
        }

        static byte[] Bytes(string name)
        {
            using (var stream = Resource(name))
            using (var reader = new BinaryReader(stream))
                return reader.ReadBytes(checked((int)stream.Length));
        }

        internal static string Notices()
        {
            return Encoding.UTF8.GetString(Bytes("WebView2.LICENSE.txt")) + "\r\n\r\n" +
                Encoding.UTF8.GetString(Bytes("WebView2.NOTICE.txt"));
        }

        // Resolve the .NET controls before JIT-compiling code referencing them.
        internal static void LoadSdk()
        {
            AppDomain.CurrentDomain.AssemblyResolve += delegate(object sender, ResolveEventArgs args) {
                Assembly result;
                return sdk.TryGetValue(args.Name, out result) ? result : null;
            };
            foreach (var name in new[] { Core, Forms })
            {
                var asm = Assembly.Load(Bytes(name + ".dll"));
                if (asm.GetName().Name != name) throw new InvalidDataException();
                sdk.Add(asm.FullName, asm);
            }
        }

        static string Architecture()
        {
            if (IntPtr.Size == 4) return "x86";
            return String.Equals(Environment.GetEnvironmentVariable("PROCESSOR_ARCHITECTURE"),
                "ARM64", StringComparison.OrdinalIgnoreCase) ? "arm64" : "x64";
        }

        // The native loader is locked until process exit. Cache a single copy
        // per SDK binary under the user's account, verifying its bytes on reuse.
        static string LoaderDirectory(string root, out FileStream loaderLease)
        {
            var native = Bytes("Fileply.Loader." + Architecture() + ".dll");
            using (var sha = SHA256.Create())
            {
                var expected = BitConverter.ToString(sha.ComputeHash(native)).Replace("-", "");
                var folder = Path.Combine(root, "Loader", expected);
                var path = Path.Combine(folder, "WebView2Loader.dll");
                Directory.CreateDirectory(folder);
                if (!File.Exists(path))
                {
                    var tmp = path + "." + Guid.NewGuid().ToString("N");
                    File.WriteAllBytes(tmp, native);
                    try { File.Move(tmp, path); }
                    catch (IOException) { if (!File.Exists(path)) throw; File.Delete(tmp); }
                }
                // Pin the exact verified DLL until the last view is closed.
                // Refuse link redirection to a different writable directory.
                for (string item = path; !String.IsNullOrEmpty(item); item = Path.GetDirectoryName(item))
                    if ((File.GetAttributes(item) & FileAttributes.ReparsePoint) != 0) throw new InvalidDataException();
                loaderLease = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read);
                try
                {
                    if (loaderLease.Length != native.Length ||
                        BitConverter.ToString(sha.ComputeHash(loaderLease)).Replace("-", "") != expected)
                        throw new InvalidDataException("Unexpected WebView2 loader.");
                }
                catch { loaderLease.Dispose(); throw; }
                return folder;
            }
        }

        // Accept ordinary ZIP paths only. No traversal, ADS, duplicate names,
        // NT device paths or resource lookup based on values supplied by a page.
        internal static bool SafeName(string path)
        {
            if (String.IsNullOrEmpty(path) || path.IndexOfAny(new[] { '\\', ':', '\0' }) >= 0) return false;
            foreach (var part in path.Split('/'))
            {
                if (part.Length == 0 || part.EndsWith(".") || part.EndsWith(" ") ||
                    part == "." || part == "..") return false;
            }
            return true;
        }

        static bool SiteFiles(string target)
        {
            bool shift = false;
            var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            using (var blob = Resource(SiteResource))
            using (var archive = new ZipArchive(blob, ZipArchiveMode.Read))
            {
                foreach (var entry in archive.Entries)
                {
                    string name = entry.FullName;
                    if (name.EndsWith("/")) continue;
                    if (!SafeName(name) || !names.Add(name)) throw new InvalidDataException("Invalid app asset.");
                    if (name == "assets/desktop-settings.json" && entry.Length <= 64)
                        using (var reader = new StreamReader(entry.Open(), Encoding.ASCII, false))
                            shift = WebRelease.ShiftSetting(reader.ReadToEnd());
                    if (target == null) continue;
                    var path = Path.Combine(target, name.Replace('/', Path.DirectorySeparatorChar));
                    Directory.CreateDirectory(Path.GetDirectoryName(path));
                    using (var input = entry.Open())
                    using (var output = new FileStream(path, FileMode.CreateNew, FileAccess.Write))
                        input.CopyTo(output);
                }
            }
            foreach (var name in new[] { "index.html", "js/app.js", "js/launch-files.js", "css/app.css" })
                if (!names.Contains(name)) throw new InvalidDataException("Missing app asset: " + name);
            return shift;
        }

        internal static void Check()
        {
            SiteFiles(null);
            if (!Notices().Contains("Microsoft")) throw new InvalidDataException();
            foreach (var arch in new[] { "x64", "x86", "arm64" })
            {
                var pe = Bytes("Fileply.Loader." + arch + ".dll");
                if (pe.Length < 64 || pe[0] != 'M' || pe[1] != 'Z') throw new InvalidDataException();
            }
            LoadSdk();
        }

        internal Bundle(bool test)
        {
            var user = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (String.IsNullOrEmpty(user)) throw new IOException("Local app directory unavailable.");
#if FILEPLY_STORE
            // The package and a portable copy may coexist. Keep the profiles,
            // loader leases and verified update caches independent.
            var root = Path.Combine(user, "Fileply.Store");
#else
            var root = Path.Combine(user, Program.Preview ? "Fileply.Preview" : "Fileply");
#endif
            Loader = LoaderDirectory(root, out loaderLease);
            scratch = Path.Combine(root, "Sessions", Guid.NewGuid().ToString("N"));
            Site = Path.Combine(scratch, "site");
            Profile = Path.Combine(test ? scratch : root, "WebView2");
            try
            {
                // A verified cache already contains the complete workspace.
                // Unpack the embedded copy only for tests or as a fallback.
                if (!test && !Program.Preview) Updates = new WebUpdates(root, scratch, Site);
                ShiftShortcut = Updates == null || Updates.Site == Site
                    ? SiteFiles(Site) : Updates.ShiftShortcut;
            }
            catch { Dispose(); throw; }
        }

        public void Dispose()
        {
            if (Updates != null) Updates.Dispose();
            if (loaderLease != null) loaderLease.Dispose();
            // This GUID directory belongs solely to this process. The regular
            // browser profile and any saved settings or notebooks are separate.
            try { Directory.Delete(scratch, true); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }
}
