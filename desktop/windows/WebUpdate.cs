using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Security.Authentication;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace Fileply
{
    // A v1 release authorizes only static assets for the isolated web origin.
    // Neither the manifest nor the page can choose a server, key, or executable.
    sealed class WebRelease
    {
        internal const int ManifestLimit = 1024;
        const long Floor = 1798427405L;
        const string Header = "Fileply-Web-v1";
        internal readonly long Sequence;
        internal readonly int Size;
        internal readonly string Digest;
        internal readonly byte[] Manifest;
        internal bool ShiftShortcut { get; private set; }

        internal static bool ShiftSetting(string text)
        {
            return text.TrimEnd('\r', '\n') == "{\"shortcut\":\"shift-slash\"}";
        }


        internal static RSA PublicKey(bool native = false)
        {
            var rsa = RSA.Create();
            try
            {
                using (var stream = typeof(WebRelease).Assembly.GetManifestResourceStream(
                    native ? "Fileply.Native.xml" : "Fileply.Public.xml"))
                using (var reader = new StreamReader(stream, Encoding.ASCII))
                    rsa.FromXmlString(reader.ReadToEnd());
                if (rsa.KeySize != 3072) throw new InvalidDataException();
                return rsa;
            }
            catch { rsa.Dispose(); throw; }
        }

        internal static long Number(string text, long limit)
        {
            long n;
            if (text.Length == 0 || text[0] == '0' ||
                !Int64.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out n) || n < 1 || n > limit)
                throw new InvalidDataException();
            return n;
        }

        internal WebRelease(byte[] manifest)
        {
            if (manifest.Length > ManifestLimit || Array.Exists(manifest, b => b != 10 && (b < 32 || b > 126)))
                throw new InvalidDataException();
            var fields = Encoding.ASCII.GetString(manifest).Split('\n');
            if (fields.Length != 6 || fields[0] != Header || fields[5] != "" ||
                !Regex.IsMatch(fields[3], @"\A[0-9a-f]{64}\z") ||
                !Regex.IsMatch(fields[4], @"\A[A-Za-z0-9+/]{512}\z")) throw new InvalidDataException();
            using (var rsa = PublicKey())
            {
                if (!rsa.VerifyData(manifest, 0, manifest.Length - fields[4].Length - 1,
                    Convert.FromBase64String(fields[4]), HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1))
                    throw new InvalidDataException();
            }
            Sequence = Number(fields[1], Int64.MaxValue);
            if (Sequence < Floor) throw new InvalidDataException();
            Size = (int)Number(fields[2], 33554432);
            Digest = fields[3];
            Manifest = manifest;
        }

        // Access only direct children of a private, per-process session directory.
        // Limit even signed data to portable names and known web resources.
        static readonly Regex PathPattern = new Regex(
            @"\A(?:index\.html|favicon\.svg|manifest\.webmanifest|sw\.js|(?:js|css|assets|vendor|about|stamp)/" +
            @"(?:[a-zA-Z0-9_][a-zA-Z0-9_.-]*/)*[a-zA-Z0-9_][a-zA-Z0-9_.-]*\.(?:js|css|png|webp|svg|woff2|wasm|html|txt|json|mjs|woff|ttf))\z",
            RegexOptions.CultureInvariant);
        static readonly Regex DeviceName = new Regex(@"\A(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|\z)",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

        internal static bool Allowed(string path)
        {
            return path.Length <= 180 && PathPattern.IsMatch(path) &&
                !Array.Exists(path.Split('/'), part => part.EndsWith(".", StringComparison.Ordinal) || DeviceName.IsMatch(part));
        }

        struct Entry
        {
            internal string Path;
            internal int Offset, Count;
        }

        // Validate every entry before writing any of them. No decompression,
        // symlinks, OS attributes or special file kinds exist in this format.
        internal void Extract(byte[] payload, string destination)
        {
            if (payload.Length != Size) throw new InvalidDataException();
            using (var sha = SHA256.Create())
                if (BitConverter.ToString(sha.ComputeHash(payload)).Replace("-", "").ToLowerInvariant() != Digest)
                    throw new InvalidDataException();
            var entries = new List<Entry>();
            var paths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var dirs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var required = new HashSet<string>(new[] { "index.html", "js/app.js", "css/app.css", "js/launch-files.js" });
            int pos = Header.Length + 1;
            if (payload.Length <= pos || Encoding.ASCII.GetString(payload, 0, pos) != Header + "\n")
                throw new InvalidDataException();
            while (pos < payload.Length)
            {
                int lineEnd = Array.IndexOf(payload, (byte)10, pos, Math.Min(190, payload.Length - pos));
                if (lineEnd < 0 || entries.Count >= 2048) throw new InvalidDataException();
                var fields = Encoding.ASCII.GetString(payload, pos, lineEnd - pos).Split(' ');
                if (fields.Length != 2 || !Allowed(fields[0]) || !paths.Add(fields[0]) || dirs.Contains(fields[0]))
                    throw new InvalidDataException();
                var name = fields[0];
                for (int slash = name.IndexOf('/'); slash >= 0; slash = name.IndexOf('/', slash + 1))
                {
                    var parent = name.Substring(0, slash);
                    if (paths.Contains(parent)) throw new InvalidDataException();
                    dirs.Add(parent);
                }
                required.Remove(name);
                pos = lineEnd + 1;
                int count = (int)Number(fields[1], 16777216);
                if (count > payload.Length - pos) throw new InvalidDataException();
                entries.Add(new Entry { Path = name, Offset = pos, Count = count });
                pos += count;
            }
            if (required.Count != 0) throw new InvalidDataException();
            foreach (var entry in entries)
                if (entry.Path == "assets/desktop-settings.json" && entry.Count <= 64)
                    ShiftShortcut = ShiftSetting(Encoding.ASCII.GetString(payload, entry.Offset, entry.Count));
            if (destination == null) return;
            foreach (var entry in entries)
            {
                var file = Path.Combine(destination, entry.Path.Replace('/', Path.DirectorySeparatorChar));
                Directory.CreateDirectory(Path.GetDirectoryName(file));
                using (var output = new FileStream(file, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                    output.Write(payload, entry.Offset, entry.Count);
            }
        }

        internal static byte[] Read(string path, int limit)
        {
            using (var input = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete))
            using (var reader = new BinaryReader(input))
            {
                if (input.Length <= 0 || input.Length > limit) throw new InvalidDataException();
                return reader.ReadBytes((int)input.Length);
            }
        }

        // Strict read-only command for the publisher and offline regression tests.
        internal static int Verify(string[] args)
        {
            try
            {
                if (args.Length < 2 || args.Length > 3) return 1;
                var release = new WebRelease(Read(Path.Combine(args[1], "manifest.txt"), ManifestLimit));
                if (args.Length == 3 && release.Sequence <= Number(args[2], Int64.MaxValue)) return 2;
                release.Extract(Read(Path.Combine(args[1], "site.bin"), release.Size), null);
                Console.WriteLine("Verified Fileply web revision " + release.Sequence);
                return 0;
            }
            catch (Exception) { return 3; }
        }

        internal static void SelfTest()
        {
            foreach (var bad in new[] { "js/../x.js", "css/CON.css", "assets/nul.txt/a.png", "js/a./x.js",
                "js/ui.exe", "js/a.js:ads", "js\\x.js", "/index.html", "index.HTML", "js/.dot.js", "js/a\n.js" })
                if (Allowed(bad)) throw new InvalidDataException();
            if (!Allowed("js/tools/_worker-v1.js") || !Allowed("index.html")) throw new InvalidDataException();
            using (var key = PublicKey()) { }
            try
            {
                new WebRelease(Encoding.ASCII.GetBytes(Header + "\n1798427405\n1\n" +
                    new string('a', 64) + "\n" + new string('A', 512) + "\n"));
            }
            catch (InvalidDataException) { return; }
            catch (CryptographicException) { return; }
            throw new InvalidDataException();
        }
    }
    sealed class WebUpdates : IDisposable
    {
        const string Endpoint = "https://fileply.kr/desktop-updates/v1/";
        readonly string store, session, pointer;
        readonly object gate = new object();
        readonly CancellationTokenSource stopping = new CancellationTokenSource();
        WebRelease current;
        int checking;
        bool stopped;
        internal volatile string Site;
        internal bool ShiftShortcut(bool bundled)
        {
            return current == null ? bundled : current.ShiftShortcut;
        }
        internal volatile string Status;
        internal bool Busy { get { return Volatile.Read(ref checking) != 0; } }
        string Version { get { return current == null ? "내장 화면" : "화면 " + current.Sequence; } }

        internal WebUpdates(string root, string scratch, string fallback)
        {
            session = scratch;
            store = Path.Combine(root, "WebUpdates", "v1");
            pointer = Path.Combine(store, "manifest.txt");
            Site = fallback;
            try
            {
                var cached = LastAccepted();
                if (cached != null)
                {
                    var source = WebRelease.Read(CacheFile(cached), cached.Size);
                    var verified = Extract(cached, source);
                    current = cached;
                    Site = verified;
                }
            }
            catch (Exception) { } // Missing or damaged cache always falls back to the EXE.
            Status = Version;
        }

        // Keep a second signed copy so a single damaged cache file cannot
        // lose the high-water mark or permanently block automatic updates.
        WebRelease LastAccepted()
        {
            WebRelease best = null;
            bool damaged = false;
            foreach (var path in new[] { pointer, Path.Combine(store, "accepted.txt") })
            {
                WebRelease candidate;
                try { candidate = new WebRelease(WebRelease.Read(path, WebRelease.ManifestLimit)); }
                catch (FileNotFoundException) { continue; }
                catch (DirectoryNotFoundException) { continue; }
                catch (InvalidDataException) { damaged = true; continue; }
                catch (CryptographicException) { damaged = true; continue; }
                if (best != null && candidate.Sequence == best.Sequence && candidate.Digest != best.Digest)
                    throw new InvalidDataException();
                if (best == null || candidate.Sequence > best.Sequence) best = candidate;
            }
            if (best == null && damaged) throw new InvalidDataException();
            return best;
        }

        string CacheFile(WebRelease release) { return Path.Combine(store, release.Digest + ".bin"); }

        string Extract(WebRelease release, byte[] data)
        {
            var site = Path.Combine(session, Guid.NewGuid().ToString("N"));
            release.Extract(data, site);
            return site;
        }

        static void WriteAtomic(string path, byte[] data)
        {
            var temporary = path + "." + Guid.NewGuid().ToString("N");
            try
            {
                using (var f = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    f.Write(data, 0, data.Length);
                    f.Flush(true);
                }
                if (File.Exists(path)) File.Replace(temporary, path, null);
                else File.Move(temporary, path);
            }
            finally { if (File.Exists(temporary)) File.Delete(temporary); }
        }

        static Task<byte[]> Fetch(string file, int limit, CancellationToken token)
        {
            return Download(Endpoint + file, limit, token);
        }

        internal static async Task<byte[]> Download(string address, int limit, CancellationToken token)
        {
            var endpoint = new Uri(address, UriKind.Absolute);
            if (endpoint.Scheme != "https" || endpoint.Host != "fileply.kr" || !endpoint.IsDefaultPort ||
                endpoint.UserInfo.Length != 0 || endpoint.Fragment.Length != 0) throw new InvalidDataException();
            using (var client = new HttpClient(new HttpClientHandler {
                AllowAutoRedirect = false, UseCookies = false, UseProxy = false, UseDefaultCredentials = false,
                AutomaticDecompression = DecompressionMethods.None, SslProtocols = SslProtocols.Tls12
            }) { MaxResponseContentBufferSize = limit, Timeout = TimeSpan.FromSeconds(30) })
            {
                client.DefaultRequestHeaders.CacheControl = new CacheControlHeaderValue { NoCache = true, NoStore = true };
                // The default completion mode buffers the body with the byte limit
                // and timeout applied, even without a Content-Length.
                using (var response = await client.GetAsync(endpoint, token).ConfigureAwait(false))
                {
                    if (response.StatusCode != HttpStatusCode.OK || response.Content.Headers.ContentEncoding.Count != 0)
                        throw new InvalidDataException();
                    return await response.Content.ReadAsByteArrayAsync().ConfigureAwait(false);
                }
            }
        }

        // A matching sequence can only repair a missing/damaged payload and must
        // still agree with the original signed digest. Never reinterpret a version.
        bool Newer(WebRelease next, WebRelease last)
        {
            if ((last != null && (next.Sequence < last.Sequence ||
                (next.Sequence == last.Sequence && next.Digest != last.Digest))) ||
                (current != null && (next.Sequence < current.Sequence ||
                (next.Sequence == current.Sequence && next.Digest != current.Digest))))
                throw new InvalidDataException();
            return current == null || next.Sequence > current.Sequence;
        }

        internal void Install(WebRelease next, byte[] data)
        {
            lock (gate)
            {
                if (stopped) return;
                Directory.CreateDirectory(store);
                using (new FileStream(Path.Combine(store, "publish.lock"), FileMode.OpenOrCreate, FileAccess.Write, FileShare.None))
                {
                    var previous = LastAccepted();
                    if (!Newer(next, previous)) return;
                    var site = Extract(next, data);
                    // The signed manifest is the high-water mark. Commit it last.
                    // Old windows retain their own session mapping until exit.
                    WriteAtomic(CacheFile(next), data);
                    WriteAtomic(pointer, next.Manifest);
                    try { WriteAtomic(Path.Combine(store, "accepted.txt"), next.Manifest); }
                    catch (IOException) { } catch (UnauthorizedAccessException) { }
                    current = next;
                    Site = site;
                    Status = Version + " · 새 작업창부터 적용";
                    if (previous != null && previous.Digest != next.Digest)
                    {
                        try { File.Delete(CacheFile(previous)); } catch (IOException) { } catch (UnauthorizedAccessException) { }
                    }
                }
            }
        }

        internal void Check()
        {
            if (Interlocked.CompareExchange(ref checking, 1, 0) != 0) return;
            Status = "작업 화면 업데이트 확인 중…";
            Task.Run(async () => {
                try
                {
                    var token = stopping.Token;
                    var next = new WebRelease(await Fetch("manifest.txt", WebRelease.ManifestLimit, token));
                    if (!Newer(next, LastAccepted())) { Status = Version + " · 최신"; return; }
                    var file = "site.bin?v=" + next.Sequence.ToString(CultureInfo.InvariantCulture);
                    Install(next, await Fetch(file, next.Size, token));
                }
                catch (Exception) { Status = Version + " 유지 · 업데이트 확인 실패"; }
                finally { Interlocked.Exchange(ref checking, 0); }
            });
        }

        public void Dispose()
        {
            lock (gate) { stopped = true; }
            stopping.Cancel();
            stopping.Dispose();
        }
    }
}
