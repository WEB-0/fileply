using System;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Win32;

namespace Fileply
{
    // The user explicitly opts into either command from the tray menu.
    // Both are scoped to the current Windows account. No default app is changed.
    static class Integration
    {
        const string Run = @"Software\Microsoft\Windows\CurrentVersion\Run";
        const string Name = "Fileply.KR.Desktop";
        const string Verb = @"Software\Classes\*\shell\Fileply.KR.Desktop";
        const string Command = Verb + @"\command";
        static string Exe { get { return "\"" + Application.ExecutablePath + "\""; } }
        static string Start { get { return Exe + " --tray"; } }
        static string Open { get { return Exe + " \"%1\""; } }
        [DllImport("shell32.dll")] static extern void SHChangeNotify(uint eventId, uint flags, IntPtr first, IntPtr second);

        static string Read(string path, string key)
        {
            using (var k = Registry.CurrentUser.OpenSubKey(path))
                return k == null ? null : k.GetValue(key) as string;
        }

        static bool Registered(bool startup)
        {
            return startup ? Read(Run, Name) == Start : Read(Command, "") == Open;
        }

        static readonly string Filter = String.Join(" OR ", Array.ConvertAll(Browser.Extensions.Split(' '),
            ext => "System.FileExtension:=\"" + ext + "\""));

        // An in-place upgrade keeps the command but may add more file types.
        // Never create a verb on startup or take over a different executable's verb.
        internal static void RefreshFilter()
        {
            try
            {
                if (!Registered(false) || Read(Verb, "AppliesTo") == Filter) return;
                using (var key = Registry.CurrentUser.OpenSubKey(Verb, true))
                {
                    if (key == null || !Registered(false)) return;
                    key.SetValue("AppliesTo", Filter);
                }
                SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero);
            }
            catch (Exception) { } // Policy restrictions must not stop the app starting.
        }

        static void Set(bool startup, bool enable)
        {
            if (startup)
            {
                using (var key = Registry.CurrentUser.CreateSubKey(Run))
                {
                    if (enable) key.SetValue(Name, Start);
                    else if (Registered(true)) key.DeleteValue(Name, false);
                }
                return;
            }
            if (enable)
            {
                using (var key = Registry.CurrentUser.CreateSubKey(Verb))
                {
                    key.SetValue("", "Fileply로 열기");
                    key.SetValue("Icon", Exe + ",0");
                    key.SetValue("MultiSelectModel", "Single");
                    key.SetValue("AppliesTo", Filter);
                    using (var command = key.CreateSubKey("command")) command.SetValue("", Open);
                }
            }
            else if (Registered(false)) Registry.CurrentUser.DeleteSubKeyTree(Verb, false);
            SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero);
        }

        internal static ToolStripMenuItem Option(bool startup)
        {
            var option = new ToolStripMenuItem(startup ? "로그인 시 시작" : "탐색기 우클릭 메뉴에 추가");
            try { option.Checked = Registered(startup); }
            catch (Exception) { option.Enabled = false; }
            option.Click += delegate {
                try
                {
                    Set(startup, !option.Checked);
                    option.Checked = Registered(startup);
                }
                catch (Exception)
                {
                    MessageBox.Show("Windows 설정을 바꾸지 못했어요. 회사나 학교의 보안 정책을 확인하세요.", "Fileply");
                }
            };
            return option;
        }
    }
}
