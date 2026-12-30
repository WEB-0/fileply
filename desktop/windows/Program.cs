using System;
using System.Drawing;
using Microsoft.Win32;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

[assembly: DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
[assembly: AssemblyTitle("Fileply")]
[assembly: AssemblyDescription("Fileply for Windows")]
[assembly: AssemblyProduct("Fileply")]
[assembly: AssemblyVersion("2.4.0.0")]

namespace Fileply
{
    static class Program
    {
        [STAThread]
        static int Main(string[] args)
        {
            if (args.Length == 1 && args[0] == "--self-test") return Checks();
            if (args.Length > 0 && args[0] == "--verify-update") return WebRelease.Verify(args);
            bool test = args.Length == 1 && args[0] == "--windows-test";
#if FILEPLY_STORE
            if (args.Length == 1 && args[0] == "--store-test") return Checks();
            // The Store build cannot be used as the portable update helper.
            if (!test && args.Length > 0 && args[0].StartsWith("--", StringComparison.Ordinal)) return 1;
            const bool startup = false;
#else
            if (args.Length == 1 && args[0] == "--store-test") return 1;
            bool startup = args.Length == 1 && args[0] == "--tray";
            if (args.Length > 0 && args[0] == "--verify-app-update") return AppRelease.Verify(args);
            if (args.Length == 2 && args[0] == "--finish-app-update") return AppInstaller.Finish(args[1]);
            if (args.Length == 2 && args[0] == "--test-app-update") return AppInstaller.Test(args[1]);
            if (args.Length == 2 && args[0] == "--test-update-exit") return AppInstaller.TestExit(args[1]);
            if (args.Length == 2 && args[0] == "--app-health")
            {
                try
                {
                    if (args[1] != AppRelease.Build.ToString(System.Globalization.CultureInfo.InvariantCulture)) return 1;
                    int check = Checks();
                    if (check != 0) return check;
                    using (var bundle = new Bundle(true)) return Health(bundle);
                }
                catch (Exception) { return 2; }
            }
#endif
            try
            {
                Bundle.LoadSdk();
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                if (startup || test) args = new string[0];
                Browser.Validate(args);
                using (var bundle = new Bundle(test))
                    return Run(bundle, args, startup, test);
            }
            catch (ArgumentException ex)
            {
                if (!test) MessageBox.Show(ex.Message, "Fileply", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return 1;
            }
            catch (Exception)
            {
                if (!test) MessageBox.Show("Fileply를 시작할 수 없어요. 저장 공간과 앱 파일을 확인하세요.", "Fileply",
                    MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return 2;
            }
        }

#if !FILEPLY_STORE
        [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
        static int Health(Bundle bundle) { return Workspace.Configure(bundle, true) ? 0 : 3; }
#endif

        // Defer loading classes which reference WebView2 until Bundle.LoadSdk.
        [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
        static int Run(Bundle bundle, string[] files, bool startup, bool test)
        {
            if (!Workspace.Configure(bundle, test)) return 3;
            if (test) return TestWindows.Run(bundle);
            bool first;
            using (var instance = new Mutex(true, @"Local\Fileply.KR.Desktop", out first))
            {
                // A second invocation opens its own window, without forwarding
                // a path through IPC or registering another shortcut.
                if (!first)
                {
                    if (!startup)
                        using (var form = new Workspace(bundle, files)) Application.Run(form);
                    return 0;
                }
#if FILEPLY_STORE
                using (var tray = new Tray(bundle, false))
#else
                Integration.RefreshFilter();
                using (var updates = new AppUpdates())
                using (var tray = new Tray(bundle, false, updates))
#endif
                {
                    if (!startup) tray.Open(files);
                    Application.Run(tray);
#if !FILEPLY_STORE
                    tray.InstallOnQuit();
#endif
                }
            }
            return 0;
        }

        static int Checks()
        {
            if (!Cleanup.CheckRules()) return 14;
            if (!Explorer.ListFocus("DirectUIHWND", false) || !Explorer.ListFocus("SysListView32", false)) return 1;
            foreach (var field in new[] { "Edit", "RichEditD2DPT", "Windows.UI.Core.CoreWindow", "Chrome_WidgetWin_1", "" })
                if (Explorer.ListFocus(field, false)) return 2;
            if (Explorer.ListFocus("DirectUIHWND", true)) return 3;
            foreach (string path in new[] { "relative.png", @"C:\a.exe", @"C:\a.hox.exe", @"C:\b.odt.lnk", @"C:\file.lnk", "--arg.webp", "C:\\foo\".pdf",
                @"C:\test:ads.pdf", @"\\?\GLOBALROOT\etc\x.jpg", @"C:\sub\..\a.pdf" })
                if (Browser.Supported(path)) return 4;
            foreach (var path in new[] { @"C:\도면.DWG", @"D:\그림.psd", @"D:\발표.PPSX", @"C:\모델.STL", @"D:\단편.mkv", @"C:\문서\원본 (1).HWPX", @"C:\문서\안내.HOX", @"D:\자료\연수.OdT", @"D:\a & b %s.png", @"\\shared\dir\one.PDF" })
                if (!Browser.Supported(path)) return 5;
            try { Browser.ValidateFile(@"C:\비공개\서식.BAD"); return 15; }
            catch (ArgumentException e)
            {
                if (!e.Message.Contains(".BAD") || e.Message.Contains("비공개")) return 16;
            }
            var source = Browser.Home + "?lang=ko#/cleaner";
            if (!Browser.CleanupLink(source, Browser.Cleaner, true) ||
                Browser.CleanupLink(source, Browser.Cleaner + "?path=.", true) ||
                Browser.CleanupLink(Browser.Home, Browser.Cleaner, true) ||
                Browser.CleanupLink(source, Browser.Cleaner, false) ||
                Browser.CleanupLink("https://example.org/index.html#/cleaner", Browser.Cleaner, true)) return 31;
            if (!Browser.WorkspaceUrl(Browser.Home + "?lang=ko#/merge")) return 6;
            foreach (var url in new[] { "http://fileply.invalid/index.html", "https://fileply.invalid.attacker.test/index.html",
                "https://fileply.invalid:8080/index.html", "https://fileply.invalid/about/ko.html",
                "https://fileply.invalid@host.test/index.html", "file:///C:/test.html", "about:blank" })
                if (Browser.WorkspaceUrl(url)) return 7;
            foreach (var url in new[] { "file:///C:/test.exe", "javascript:alert(1)", "cmd:run", "https://host@bad.test/" })
                if (Browser.ExternalUrl(url) != null) return 8;
            if (Browser.ExternalUrl("https://fileply.invalid/about/ko.html#privacy") != "https://fileply.kr/about/ko.html#privacy") return 9;
            foreach (var path in new[] { "../x", "js/../foo", "/absolute", "x:ads", "a\\b", "js/.. /x" })
                if (Bundle.SafeName(path)) return 10;
            Bundle.Check();
            WebRelease.SelfTest();
#if FILEPLY_STORE
            var assembly = typeof(Program).Assembly;
            if (assembly.GetManifestResourceInfo("Fileply.Native.xml") != null) return 12;
            foreach (var type in new[] { "AppRelease", "AppUpdates", "AppInstaller", "Integration" })
                if (assembly.GetType("Fileply." + type) != null) return 13;
#else
            AppRelease.SelfTest();
#endif
            if (!WebRelease.ShiftSetting("{\"shortcut\":\"shift-slash\"}") ||
                WebRelease.ShiftSetting("{\"shortcut\":\"slash\"}") ||
                WebRelease.ShiftSetting("{\"shortcut\":\"shift-slash\",\"extra\":1}") ||
                WebRelease.ShiftSetting("{\"shortcut\":\"a\"}")) return 11;
            return 0;
        }
    }

    sealed class Hotkey : NativeWindow, IDisposable
    {
        [DllImport("user32.dll", SetLastError=true)]
        static extern bool RegisterHotKey(IntPtr window, int id, uint modifiers, uint key);
        [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr window, int id);

        readonly Action launch;
        readonly bool shift;
        bool active;
        const int Id = 10;
        const int WM_HOTKEY = 0x0312;
        const uint MOD_NOREPEAT = 0x4000, VK_OEM_2 = 0xBF;

        internal Hotkey(Action launch, bool shift = false)
        {
            this.launch = launch;
            this.shift = shift;
            CreateHandle(new CreateParams { Parent = new IntPtr(-3) }); // HWND_MESSAGE
        }
        internal bool Enable(bool enabled)
        {
            if (enabled == active) return true;
            if (enabled) return active = RegisterHotKey(Handle, Id, MOD_NOREPEAT | (shift ? 4u : 0u), VK_OEM_2);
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
        readonly Bundle bundle;
        readonly Explorer explorer = new Explorer();
        readonly NotifyIcon tray;
        readonly ContextMenuStrip menu = new ContextMenuStrip();
        readonly ToolStripMenuItem status;
        CleanupWindow cleaner;
        readonly ToolStripMenuItem updateCheck, updateInfo;
#if !FILEPLY_STORE
        readonly ToolStripMenuItem appCheck, appInfo;
        readonly AppUpdates appUpdates;
        readonly System.Windows.Forms.Timer appTimer = new System.Windows.Forms.Timer { Interval = 6 * 60 * 60 * 1000 };
#endif
        readonly System.Windows.Forms.Timer updateTimer = new System.Windows.Forms.Timer { Interval = 30 * 60 * 1000 };
        readonly Hotkey shortcut;
        readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer { Interval = 80 };
        bool paused, conflict, busy, notified, quitting;
        readonly string keyName;
        string Ready
        {
            get
            {
                return "탐색기나 바탕 화면에서 파일을 선택하고 " + keyName + " 키를 누르세요.\n" +
                    "창을 닫아도 단축키는 작동합니다. 알림 영역의 Fileply 아이콘에서 단축키를 끄거나 앱을 종료할 수 있어요.";
            }
        }

#if FILEPLY_STORE
        internal Tray(Bundle bundle, bool test)
#else
        internal Tray(Bundle bundle, bool test, AppUpdates updater = null)
#endif
        {
            this.bundle = bundle;
            bool shift = bundle.ShiftShortcut;
            keyName = shift ? "Shift + /" : "/";
            shortcut = new Hotkey(OpenSelection, shift);
            status = new ToolStripMenuItem("Fileply") { Enabled = false };
            menu.Items.Add(status);
            menu.Items.Add("새 작업창", null, delegate { Open(new string[0]); });
            menu.Items.Add("저장 공간 정리 (베타)…", null, delegate { if (!test) ShowCleanup(); });
#if FILEPLY_STORE
            const string preference = @"HKEY_CURRENT_USER\Software\Fileply\Store";
#else
            const string preference = @"HKEY_CURRENT_USER\Software\Fileply\Desktop";
#endif
            if (!test)
            {
                try { paused = Object.Equals(Registry.GetValue(preference, "PauseShortcut", 0), 1); }
                catch (Exception) { paused = true; }
            }
            var pause = new ToolStripMenuItem("단축키 사용 (" + keyName + ")") { Checked = !paused };
            pause.Click += delegate {
                try
                {
                    if (!test) Registry.SetValue(preference, "PauseShortcut", paused ? 0 : 1, RegistryValueKind.DWord);
                    paused = !paused;
                    pause.Checked = !paused;
                    Refresh();
                    timer.Enabled = !test && (!paused || menu.Visible);
                }
                catch (Exception) { MessageBox.Show("단축키 설정을 저장하지 못했어요.", "Fileply"); }
            };
            menu.Items.Add(pause);
#if FILEPLY_STORE
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("Microsoft Store에서 앱 업데이트 확인", null, delegate {
                // Fixed Store destination, never supplied by a web page or file.
                try
                {
                    using (System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(
                        "ms-windows-store://downloadsandupdates") { UseShellExecute = true })) { }
                }
                catch (Exception)
                {
                    MessageBox.Show("Microsoft Store를 열고 다운로드에서 업데이트를 확인하세요.", "Fileply");
                }
            });
#else
            menu.Items.Add(Integration.Option(true));
            menu.Items.Add(Integration.Option(false));
            if (!test)
            {
                appUpdates = updater;
                var automatic = new ToolStripMenuItem("앱 자동 업데이트") { Checked = appUpdates.Automatic,
                    Enabled = appUpdates.Supported };
                automatic.Click += delegate {
                    try { appUpdates.SetAutomatic(!appUpdates.Automatic); automatic.Checked = appUpdates.Automatic; }
                    catch (Exception) { MessageBox.Show("업데이트 설정을 저장하지 못했어요.", "Fileply"); }
                };
                appCheck = new ToolStripMenuItem("앱 업데이트 확인", null, delegate { appUpdates.Check(true); });
                appInfo = new ToolStripMenuItem(appUpdates.Status) { Enabled = false };
                menu.Items.Add(new ToolStripSeparator());
                menu.Items.Add(automatic);
                menu.Items.Add(appCheck);
                menu.Items.Add(appInfo);
                appTimer.Tick += delegate { appUpdates.Check(false); };
                appTimer.Start();
                appUpdates.Check(false);
            }
#endif
            if (!test)
            {
                updateCheck = new ToolStripMenuItem("작업 화면 업데이트 확인", null, delegate { bundle.Updates.Check(); });
                updateInfo = new ToolStripMenuItem(bundle.Updates.Status) { Enabled = false };
                menu.Items.Add(updateCheck);
                menu.Items.Add(updateInfo);
                menu.Items.Add(new ToolStripSeparator());
                menu.Opening += delegate { UpdateStatus(); };
                menu.Opened += delegate { if (!quitting) timer.Start(); };
                menu.Closed += delegate { if (paused) timer.Stop(); };
                updateTimer.Tick += delegate { bundle.Updates.Check(); };
                updateTimer.Start();
                bundle.Updates.Check();
            }
            menu.Items.Add("사용 방법", null, delegate { MessageBox.Show(Ready, "Fileply"); });
            menu.Items.Add("라이선스", null, delegate { Notices(); });
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("종료", null, delegate {
                if (Application.OpenForms.Count > 0 &&
                    MessageBox.Show("작업창을 모두 닫고 Fileply를 종료할까요? 저장하지 않은 결과는 사라집니다.", "Fileply",
                        MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes) return;
                quitting = true;
                timer.Stop();
                shortcut.Enable(false);
                Application.Exit();
            });
            tray = new NotifyIcon {
                Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath) ?? SystemIcons.Application,
                Text = "Fileply", Visible = true, ContextMenuStrip = menu
            };
            tray.DoubleClick += delegate { Open(new string[0]); };
            timer.Tick += delegate { Refresh(); };
            if (test) return;
            Refresh();
            if (!paused) timer.Start();
        }

#if !FILEPLY_STORE
        internal void InstallOnQuit()
        {
            if (quitting && appUpdates != null) appUpdates.OnQuit();
        }
#endif

        static void Notices()
        {
            using (var form = new Form { Text = "Fileply  ·  Microsoft WebView2 SDK", Size = new Size(700, 480),
                                         StartPosition = FormStartPosition.CenterScreen })
            {
                form.Controls.Add(new TextBox { Dock = DockStyle.Fill, ReadOnly = true, Multiline = true,
                    ScrollBars = ScrollBars.Vertical, Text = Bundle.Notices().Replace("\r\n", "\n").Replace("\n", "\r\n") });
                form.ShowDialog();
            }
        }

        void ShowCleanup()
        {
            if (quitting) return;
            try
            {
                if (cleaner == null || cleaner.IsDisposed) cleaner = new CleanupWindow();
                if (cleaner.WindowState == FormWindowState.Minimized) cleaner.WindowState = FormWindowState.Normal;
                cleaner.Show();
                cleaner.Activate();
            }
            catch (Exception)
            {
                MessageBox.Show("일반 사용자로 Fileply를 실행하고 로컬 앱 데이터 폴더의 접근 권한을 확인하세요.", "Fileply");
            }
        }

        internal void Open(string[] files)
        {
            var window = new Workspace(bundle, files);
            window.CleanupRequested += ShowCleanup;
            window.FormClosed += delegate {
                if (quitting || notified || paused || Application.OpenForms.Count > 1) return;
                notified = true;
                tray.ShowBalloonTip(6000, "Fileply", Ready, ToolTipIcon.Info);
            };
            window.Show();
            window.Activate();
        }

        void UpdateStatus()
        {
            var updates = bundle.Updates;
            if (updates == null) return;
            if (updateInfo.Text != updates.Status) updateInfo.Text = updates.Status;
            updateCheck.Enabled = !updates.Busy;
#if !FILEPLY_STORE
            appCheck.Enabled = appUpdates.Supported && !appUpdates.Busy;
            if (appInfo.Text != appUpdates.Status) appInfo.Text = appUpdates.Status;
#endif
        }

        void Refresh()
        {
            if (busy || quitting) return;
            busy = true;
            try
            {
                if (menu.Visible) UpdateStatus();
                if (paused) explorer.Dispose();
                bool enabled = !paused && explorer.Ready();
                if (!shortcut.Enable(enabled))
                {
                    if (!conflict) tray.ShowBalloonTip(5000, "Fileply",
                        "다른 앱이 " + keyName + " 키를 사용 중이에요. 알림 영역에서 Fileply를 두 번 눌러 파일을 여세요.", ToolTipIcon.Warning);
                    conflict = true;
                }
                else if (enabled) conflict = false;
                var message = paused ? "일시 정지" : conflict ? "단축키 충돌" : "파일 선택 후 " + keyName;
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
            if (busy || paused || quitting) return;
            busy = true;
            try
            {
                shortcut.Enable(false);
                // Files checks the view that armed this shortcut. Calling Ready
                // again here could rebind the request to a newly focused tab.
                var files = explorer.Files();
                if (files != null && explorer.StillFocused()) Open(files);
            }
            catch (ArgumentException ex) { tray.ShowBalloonTip(5000, "Fileply", ex.Message, ToolTipIcon.Warning); }
            catch (Exception) { tray.ShowBalloonTip(5000, "Fileply", "파일을 직접 선택하거나 작업창에 끌어 놓으세요.", ToolTipIcon.Warning); }
            finally { busy = false; Refresh(); }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                timer.Stop();
                timer.Dispose();
                updateTimer.Stop();
                updateTimer.Dispose();
#if !FILEPLY_STORE
                appTimer.Stop();
                appTimer.Dispose();
#endif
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
