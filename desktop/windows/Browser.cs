using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text.RegularExpressions;

namespace Fileply
{
    // No browser profiles, network server, custom URI protocol or shell commands.
    static class Browser
    {
        internal const string Host = "fileply.invalid";
        internal const string Home = "https://" + Host + "/index.html";
        internal const string Download = "https://developer.microsoft.com/microsoft-edge/webview2/#download";
        internal const string Extensions = ".pdf .heic .heif .jpeg .svg .tif .jpg .png .webp .tiff .bmp .avif .gif .ico .psd .jxl .jp2 .tga .qoi .ppm .pbm .dds .pcx .exr .hdr .dng .arw .nef .nrw .cr2 .cr3 .raf .rw2 .orf .pef .srw .hwp .hwpx .hox .odt .apk .aab .cbz .dwg .zip .7z .rar .tar .epub .fb2 .mobi .ttf .otf .woff .woff2 .mp4 .m4v .mov .avi .mkv .webm .wmv .mpg .mpeg .ogv .mp3 .wav .ogg .m4a .aac .flac .opus .aiff .ppt .pptx .ppsx .dxf .step .stp .iges .igs .brep .stl .obj .ply .glb .3mf .gltf .dae .fbx .fcstd .bim .3dm .3ds .docx .xlsx .xls .csv .txt .md .markdown .html .htm";
        static readonly HashSet<string> Types = new HashSet<string>(Extensions.Split(' '), StringComparer.OrdinalIgnoreCase);

        internal static bool Supported(string file)
        {
            if (String.IsNullOrEmpty(file) || file.IndexOfAny(new[] { '"', '\r', '\n', '\0', '<', '>', '|', '*', '?' }) >= 0)
                return false;
            if (!Regex.IsMatch(file, @"\A(?:[a-zA-Z]:\\|\\\\[^\\?.][^\\]*\\[^\\]+\\)") ||
                file.IndexOf(':', 2) != -1 || file.Contains(@"\..\") || file.Contains(@"\.\"))
                return false;
            return Types.Contains(Path.GetExtension(file));
        }

        internal static void Validate(string[] files)
        {
            if (files.Length > 4096) throw new ArgumentException("선택한 파일이 너무 많아요. 여러 번 나누어 열어 주세요.");
            foreach (var file in files) ValidateFile(file);
        }

        internal static void ValidateFile(string file)
        {
            if (!Supported(file))
            {
                // Report only a short extension. Never show a selected path in a tray notification.
                var match = Regex.Match(file ?? "", @"\.[a-zA-Z0-9]{1,16}\z");
                if (match.Success && !Types.Contains(match.Value))
                    throw new ArgumentException(match.Value + " 파일은 탐색기에서 열 수 없어요. 선택에서 제외하고 다시 시도하세요.");
            }
            else if (File.Exists(file)) return;
            throw new ArgumentException("선택한 파일을 모두 열 수 없어요. 폴더나 가상 항목을 제외하고 접근 권한을 확인하세요.");
        }

        static bool Local(Uri uri)
        {
            return uri.Scheme == Uri.UriSchemeHttps && uri.IsDefaultPort && uri.Host == Host && uri.UserInfo.Length == 0;
        }

        internal static bool WorkspaceUrl(string url)
        {
            Uri uri;
            return Uri.TryCreate(url, UriKind.Absolute, out uri) && Local(uri) && uri.AbsolutePath == "/index.html";
        }

        // Show a review window only. No arguments, paths or operations are accepted.
        internal const string Cleaner = "https://" + Host + "/native/cleanup";
        internal static bool CleanupLink(string source, string destination, bool userInitiated)
        {
            return userInitiated && destination == Cleaner && WorkspaceUrl(source) &&
                new Uri(source).Fragment == "#/cleaner";
        }

        // Only follow a user-initiated link in the system browser. Never pass a file://
        // or custom scheme to ShellExecute. No selection is attached to these links.
        internal static string ExternalUrl(string url)
        {
            Uri uri;
            if (!Uri.TryCreate(url, UriKind.Absolute, out uri) || uri.Scheme != Uri.UriSchemeHttps ||
                uri.UserInfo.Length != 0 || uri.Host.Length == 0 || !uri.IsDefaultPort) return null;
            if (!Local(uri)) return uri.AbsoluteUri;
            if (uri.AbsolutePath == "/about/" || uri.AbsolutePath == "/about/ko.html" || uri.AbsolutePath == "/stamp/")
                return "https://fileply.kr" + uri.PathAndQuery + uri.Fragment;
            return null;
        }

        internal static void Follow(string url)
        {
            var safe = ExternalUrl(url);
            if (safe == null) return;
            try { using (Process.Start(new ProcessStartInfo(safe) { UseShellExecute = true })) { } }
            catch (Exception) { System.Windows.Forms.MessageBox.Show("기본 브라우저에서 링크를 열 수 없어요.", "Fileply"); }
        }
    }
}
