using System;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace Fileply
{
    // This command is for an isolated Windows runner. No file paths are requested,
    // no software is launched and no simulated input is generated.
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
        internal static int Run()
        {
            if (Environment.OSVersion.Platform != PlatformID.Win32NT) return 10;
            int stage = 11;
            try
            {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                stage = 12;
                Browser.Find(true);
                Browser.Find(false);
                stage = 13;
                Explorer.TestShell();
                stage = 14;
                using (var hotkey = new Hotkey(delegate { }))
                {
                    if (!hotkey.Enable(true)) return 15;
                    hotkey.Enable(false);
                    using (var second = new Hotkey(delegate { }))
                    {
                        if (!second.Enable(true)) return 16;
                    }
                }
                stage = 17;
                using (var tray = new Tray(true)) Application.DoEvents();
                return 0;
            }
            catch (Exception e)
            {
                Console.Error.WriteLine("Fileply smoke check {0}: {1} (0x{2:X8})",
                    stage, e.GetType().Name, e.HResult);
                return stage;
            }
        }
    }
}
