using System;
using System.Diagnostics;
using System.Drawing;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Fileply")]
[assembly: AssemblyDescription("Fileply for Windows Explorer")]
[assembly: AssemblyProduct("Fileply")]
[assembly: AssemblyVersion("1.0.0.0")]

namespace Fileply
{
    static class Program
    {
        [STAThread]
        static int Main(string[] args)
        {
            if (args.Length == 1 && args[0] == "--self-test") return Checks();
            if (args.Length == 1 && args[0] == "--windows-test") return TestWindows.Run();
            bool first;
            using (var instance = new Mutex(true, @"Local\Fileply.KR.Explorer", out first))
            {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                if (!first)
                {
                    MessageBox.Show("Fileply 단축키가 이미 실행 중입니다. 파일 탐색기에서 파일을 선택하고 / 키를 누르세요.", "Fileply");
                    return 0;
                }
                using (var tray = new Tray()) Application.Run(tray);
            }
            return 0;
        }

        static int Checks()
        {
            if (!Explorer.ListFocus("DirectUIHWND", false) || !Explorer.ListFocus("SysListView32", false)) return 1;
            foreach (var field in new[] { "Edit", "RichEditD2DPT", "Windows.UI.Core.CoreWindow", "Chrome_WidgetWin_1", "" })
                if (Explorer.ListFocus(field, false)) return 2;
            if (Explorer.ListFocus("DirectUIHWND", true)) return 3;
            if (Browser.ValidProfile("..") || Browser.ValidProfile("Profile 5 --new-window") || !Browser.ValidProfile("Default")) return 4;
            foreach (string path in new[] { "relative.png", @"C:\a.exe", @"C:\file.lnk", "--arg.webp", "C:\\foo\".pdf" })
                if (Browser.Supported(path)) return 5;
            string[] files = { @"C:\문서\원본 (1).HWPX", @"D:\a & b %s.png" };
            string args = Browser.Arguments("Profile 2", files);
            if (args != "--profile-directory=\"Profile 2\" --app-id=" + Browser.Id +
                " \"" + files[0] + "\" \"" + files[1] + "\"") return 6;
            try { Browser.Arguments("Default", new[] { files[0], @"C:\bad.cmd" }); return 7; }
            catch (ArgumentException) { }
            try { Browser.Arguments("Default", new[] { @"C:\" + new string('a', 32000) + ".png" }); return 8; }
            catch (ArgumentException) { }
            return 0;
        }
    }

    sealed class Hotkey : NativeWindow, IDisposable
    {
        [DllImport("user32.dll", SetLastError=true)]
        static extern bool RegisterHotKey(IntPtr window, int id, uint modifiers, uint key);
        [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr window, int id);

        readonly Action launch;
        bool active;
        const int Id = 10;
        const int WM_HOTKEY = 0x0312;
        const uint MOD_NOREPEAT = 0x4000, VK_OEM_2 = 0xBF;

        internal Hotkey(Action launch)
        {
            this.launch = launch;
            CreateHandle(new CreateParams { Parent = new IntPtr(-3) }); // HWND_MESSAGE
        }
        internal bool Enable(bool enabled)
        {
            if (enabled == active) return true;
            if (enabled) return active = RegisterHotKey(Handle, Id, MOD_NOREPEAT, VK_OEM_2);
            UnregisterHotKey(Handle, Id);
            active = false;
            return true;
        }
        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WM_HOTKEY && m.WParam.ToInt32() == Id)
            {
                if (active) launch();
                return;
            }
            base.WndProc(ref m);
        }
        public void Dispose()
        {
            Enable(false);
            DestroyHandle();
        }
    }

    sealed class Tray : ApplicationContext
    {
        readonly Explorer explorer = new Explorer();
        readonly NotifyIcon tray;
        readonly ContextMenuStrip menu = new ContextMenuStrip();
        readonly ToolStripMenuItem status;
        readonly Hotkey shortcut;
        readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer { Interval = 80 };
        Browser app;
        bool paused, conflict, busy;
        DateTime refreshAt = DateTime.MinValue;
        const string Install = "Chrome 또는 Edge에서 fileply.kr을 열고 ‘앱 설치’를 눌러 주세요. 설치하면 단축키가 자동으로 연결됩니다.";
        const string Ready = "파일 탐색기나 바탕 화면에서 파일을 선택한 뒤 / 키를 누르세요. 알림 영역의 Fileply 아이콘에서 일시 정지하거나 종료할 수 있어요.";

        internal Tray(bool test = false)
        {
            shortcut = new Hotkey(OpenSelection);
            status = new ToolStripMenuItem("Fileply") { Enabled = false };
            menu.Items.Add(status);
            menu.Items.Add("Fileply 열기", null, delegate { OpenSite(); });
            var pause = new ToolStripMenuItem("단축키 일시 정지") { CheckOnClick = true };
            pause.CheckedChanged += delegate { paused = pause.Checked; Refresh(); };
            menu.Items.Add(pause);
            menu.Items.Add("사용 방법", null, delegate { Help(); });
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("종료", null, delegate { ExitThread(); });
            tray = new NotifyIcon
            {
                Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath) ?? SystemIcons.Application,
                Text = "Fileply", Visible = true, ContextMenuStrip = menu
            };
            tray.DoubleClick += delegate { Help(); };
            timer.Tick += delegate { Refresh(); };
            if (test) return;
            Refresh();
            timer.Start();
            if (app == null) Help();
            else Notice(Ready, false);
        }

        void Notice(string message, bool warning)
        {
            tray.ShowBalloonTip(5000, "Fileply", message, warning ? ToolTipIcon.Warning : ToolTipIcon.Info);
        }

        void Help()
        {
            if (app != null)
            {
                MessageBox.Show(Ready, "Fileply", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            if (MessageBox.Show(Install + "\n\n지금 Fileply를 여시겠어요?", "Fileply",
                MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes) OpenSite();
        }

        void OpenSite()
        {
            try
            {
                var browser = Browser.Find(true) ?? Browser.Find(false);
                if (browser == null) Process.Start(Browser.Site);
                else browser.Open(new string[0]);
            }
            catch (Exception) { Notice("Chrome 또는 Edge에서 fileply.kr을 열어 주세요.", true); }
        }

        void Refresh()
        {
            if (busy) return;
            busy = true;
            try
            {
                if (DateTime.UtcNow >= refreshAt)
                {
                    var previous = app;
                    app = Browser.Find(true);
                    refreshAt = DateTime.UtcNow.AddSeconds(app == null ? 3 : 60);
                    if (previous == null && app != null && timer.Enabled) Notice(Ready, false);
                }
                bool available = !paused && app != null;
                if (!available) explorer.Dispose();
                bool enabled = available && explorer.Ready();
                if (!shortcut.Enable(enabled))
                {
                    if (!conflict) Notice("다른 앱이 / 키를 사용하고 있어요. 파일 우클릭 → 연결 프로그램 → Fileply를 사용하세요.", true);
                    conflict = true;
                }
                else if (enabled) conflict = false;
                var message = paused ? "일시 정지" : app == null ? "앱 설치 대기 중" :
                    conflict ? "단축키 충돌" : app.Name + " 연결됨 · /";
                if (tray.Text != "Fileply · " + message) tray.Text = status.Text = "Fileply · " + message;
            }
            catch (Exception)
            {
                // The shell can disappear or change tabs during a COM call.
                shortcut.Enable(false);
                explorer.Dispose();
            }
            finally { busy = false; }
        }

        void OpenSelection()
        {
            if (busy || paused) return;
            busy = true;
            try
            {
                // Release the key before any potentially slow network drive or
                // browser call. Refresh re-arms it only for an eligible view.
                shortcut.Enable(false);
                if (!explorer.StillFocused() || !explorer.Ready()) return;
                string[] files = explorer.Files();
                if (files == null) return;
                app = Browser.Find(true);
                if (app == null) { Notice(Install, true); return; }
                if (explorer.StillFocused()) app.Open(files);
            }
            catch (ArgumentException ex) { Notice(ex.Message, true); }
            catch (Exception) { Notice("파일을 열지 못했어요. 파일을 다시 선택하고 우클릭 → 연결 프로그램 → Fileply를 이용하세요.", true); }
            finally { busy = false; Refresh(); }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                timer.Stop();
                timer.Dispose();
                shortcut.Dispose();
                explorer.Dispose();
                tray.Visible = false;
                tray.Dispose();
                menu.Dispose();
            }
            base.Dispose(disposing);
        }
    }
}
