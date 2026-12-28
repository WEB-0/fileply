using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

namespace Fileply
{
    // Fileply's manifest ID is https://fileply.kr/ in both Chromium browsers.
    // Use the browser binary directly. Never run arbitrary shortcuts or registry commands.
    sealed class Browser
    {
        internal const string Id = "aillbclkgdfhlebkdlnbgicchlnmplbb";
        internal const string Site = "https://fileply.kr/";
        internal const string Extensions = ".pdf .hwp .hwpx .docx .xlsx .pptx .xls .ppt .csv .txt .md .jpg .jpeg .png .webp .gif .svg .tif .tiff .heic .heif .avif .mp4 .mov .webm .mp3 .wav .m4a .zip";
        static readonly HashSet<string> Types = new HashSet<string>(Extensions.Split(' '), StringComparer.OrdinalIgnoreCase);
        readonly string executable;
        readonly string profile;
        internal readonly string Name;

        Browser(string executable, string profile, string name)
        {
            this.executable = executable;
            this.profile = profile;
            Name = name;
        }

        internal static bool ValidProfile(string name)
        {
            return name == "Default" || Regex.IsMatch(name, @"\AProfile [0-9]+\z");
        }

        internal static Browser Find(bool needApp)
        {
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string[] roots = { Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                               Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), local };
            foreach (string product in new[] { @"Google\Chrome", @"Microsoft\Edge" })
            {
                bool edge = product == @"Microsoft\Edge";
                string name = edge ? "Edge" : "Chrome";
                string exe = null;
                foreach (string root in roots)
                {
                    if (String.IsNullOrEmpty(root)) continue;
                    string candidate = Path.Combine(root, product, "Application", edge ? "msedge.exe" : "chrome.exe");
                    if (File.Exists(candidate)) { exe = candidate; break; }
                }
                if (exe == null) continue;
                if (!needApp) return new Browser(exe, null, name);
                string data = Path.Combine(local, product, "User Data");
                if (!Directory.Exists(data)) continue;
                try
                {
                    // An installed Chromium web app has a per-profile OS integration directory.
                    // Inspect only the app's own directory, never cookies or browser history.
                    foreach (string path in Directory.EnumerateDirectories(data))
                    {
                        string current = Path.GetFileName(path);
                        if (!ValidProfile(current)) continue;
                        string app = Path.Combine(path, "Web Applications", "_crx_" + Id);
                        if (Directory.Exists(app)) return new Browser(exe, current, name);
                    }
                }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
            return null;
        }

        internal static bool Supported(string file)
        {
            return !String.IsNullOrEmpty(file) && file.IndexOfAny(new[] { '"', '\r', '\n', '\0' }) < 0 &&
                Regex.IsMatch(file, @"\A(?:[a-zA-Z]:\\|\\\\[^\\?.][^\\]*\\[^\\]+\\)") &&
                Types.Contains(Path.GetExtension(file));
        }

        internal static string Arguments(string profileName, IEnumerable<string> files)
        {
            if (!ValidProfile(profileName)) throw new InvalidOperationException();
            StringBuilder args = new StringBuilder("--profile-directory=\"").Append(profileName)
                .Append("\" --app-id=").Append(Id);
            foreach (string file in files)
            {
                // No command interpreter. Absolute file paths are separate quoted arguments.
                if (!Supported(file)) throw new ArgumentException("지원하는 파일만 선택하세요. 폴더나 일부 파일만 따로 열지 않습니다.");
                args.Append(" \"").Append(file).Append('"');
                if (args.Length > 31500) throw new ArgumentException("한 번에 열 파일 수를 줄여 주세요.");
            }
            return args.ToString();
        }

        internal void Open(string[] files)
        {
            var args = profile == null ? Site : Arguments(profile, files);
            using (Process.Start(new ProcessStartInfo(executable, args) {
                WorkingDirectory = Path.GetDirectoryName(executable), UseShellExecute = false
            })) { }
        }
    }
}
