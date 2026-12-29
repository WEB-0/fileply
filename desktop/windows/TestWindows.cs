using System;
using System.IO;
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
                var examples = new System.Collections.Generic.List<string> {
                    Path.Combine(parent.FullName, "교육지원청_안내 (여의도중-123 (정보)).HOX"),
                    Path.Combine(parent.FullName, "신청서(서식) [여의도중-124 (첨부)].odt"),
                    Path.Combine(parent.FullName, "교육지원청_수업 자료 (여의도중-125 (본문)).txt")
                };
                foreach (var ext in Browser.Extensions.Split(' '))
                {
                    if (ext == ".hox" || ext == ".odt" || ext == ".txt") continue;
                    examples.Add(Path.Combine(parent.FullName,
                        "교육지원청_형식 확인 (여의도중-126 (본문))" + ext.ToUpperInvariant()));
                }
                var paths = examples.ToArray();
                try
                {
                    foreach (var file in paths) File.WriteAllText(file, "Fileply test");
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
