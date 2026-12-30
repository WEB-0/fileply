// Temporary diagnostic. Runs only on a disposable CI machine, inside a brand new account.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32.SafeHandles;

namespace Fileply
{
    sealed partial class Cleanup
    {
        static class ProfileProbe
        {
            static StreamWriter log;
            static readonly CancellationToken None = CancellationToken.None;
            static void Say(string text) { log.WriteLine(text); log.Flush(); Console.WriteLine(text); }

            [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
            static extern int GetCurrentPackageFullName(ref uint length, StringBuilder name);
            [StructLayout(LayoutKind.Sequential)]
            struct Basic { internal long Creation, Access, Written, Changed; internal uint Attributes; }
            [DllImport("kernel32.dll", EntryPoint = "SetFileInformationByHandle", SetLastError = true)]
            static extern bool SetBasic(SafeFileHandle file, int kind, ref Basic info, uint size);

            static string Folder(Environment.SpecialFolder id)
            {
                return Environment.GetFolderPath(id, Environment.SpecialFolderOption.DoNotVerify);
            }

            static string Owner(string path)
            {
                try
                {
                    bool folder = Directory.Exists(path);
                    if (!folder && !File.Exists(path)) return "(none)";
                    FileSystemSecurity security = folder
                        ? (FileSystemSecurity)Directory.GetAccessControl(path, AccessControlSections.Owner)
                        : File.GetAccessControl(path, AccessControlSections.Owner);
                    var sid = (SecurityIdentifier)security.GetOwner(typeof(SecurityIdentifier));
                    string name;
                    try { name = sid.Translate(typeof(NTAccount)).Value; } catch (Exception) { name = sid.Value; }
                    using (var me = WindowsIdentity.GetCurrent()) return name + (sid == me.User ? "   <-- me" : "");
                }
                catch (Exception e) { return e.GetType().Name; }
            }

            static void Owners()
            {
                string local = Folder(Environment.SpecialFolder.LocalApplicationData), home = Folder(Environment.SpecialFolder.UserProfile);
                foreach (var path in new[] { home, Path.Combine(home, "AppData"), local,
                    Folder(Environment.SpecialFolder.ApplicationData), Path.Combine(local, "Temp"), Path.Combine(local, "Microsoft"),
                    Path.Combine(local, @"Microsoft\Windows\Explorer"), Path.Combine(local, @"Microsoft\Windows\WER"),
                    Path.Combine(local, "CrashDumps"), Path.Combine(local, "D3DSCache"), Path.Combine(home, "Downloads"),
                    Path.Combine(home, "Documents") })
                    Say("  owner " + path.PadRight(62) + Owner(path));
            }

            static string Old(string path)
            {
                Directory.CreateDirectory(Path.GetDirectoryName(path));
                File.WriteAllText(path, "fileply probe " + Path.GetFileName(path));
                long time = DateTime.UtcNow.AddDays(-45).ToFileTimeUtc();
                using (var file = new FileStream(path, FileMode.Open, FileAccess.ReadWrite))
                {
                    var info = new Basic { Creation = time, Access = time, Written = time, Changed = time, Attributes = 0x80 };
                    if (!SetBasic(file.SafeFileHandle, 0, ref info, (uint)Marshal.SizeOf(typeof(Basic)))) throw new IOException("times");
                }
                return path;
            }

            static List<string> Seed()
            {
                string local = Folder(Environment.SpecialFolder.LocalApplicationData), roaming = Folder(Environment.SpecialFolder.ApplicationData);
                return new List<string> {
                    Old(Path.Combine(local, @"Temp\fileply-probe.tmp")),
                    Old(Path.Combine(local, @"D3DSCache\probe.cache")),
                    Old(Path.Combine(local, @"Google\Chrome\User Data\Default\Cache\Cache_Data\f_abc123")),
                    Old(Path.Combine(roaming, @"Slack\Cache\Cache_Data\f_abc124")),
                    Old(Path.Combine(Folder(Environment.SpecialFolder.UserProfile), @"Downloads\demo.zip.crdownload"))
                };
            }

            static void Print(string title, Result result)
            {
                Say(String.Format("{0}: items={1} skipped={2} limited={3} warnings=[{4}]", title, result.Items.Count,
                    result.Skipped, result.Limited, String.Join(" | ", result.Warnings.Distinct())));
                foreach (var item in result.Items) Say("    " + item.Group.App + " / " + item.Group.Title + " / " + item.Path);
            }

            static int Cycle(bool bypass)
            {
                var files = Seed();
                Say("seeded " + files.Count + " old files");
                using (var engine = bypass ? new Cleanup(Folder(Environment.SpecialFolder.LocalApplicationData), BuiltIn(),
                    Folder(Environment.SpecialFolder.ApplicationData), true, Folder(Environment.SpecialFolder.UserProfile)) : CurrentUser())
                {
                    var found = engine.Scan(false, None);
                    Print("SCAN", found);
                    int moved = 0;
                    foreach (var item in found.Items.Where(i => files.Contains(i.Path)))
                    {
                        int n = engine.Transfer(new[] { item }, None, true).Count;
                        moved += n;
                        Say("  hold " + (n == 1 ? "ok   " : "FAIL ") + item.Path);
                    }
                    var held = engine.Scan(true, None);
                    Print("HELD", held);
                    int restored = 0, erased = 0;
                    foreach (var item in held.Items)
                    {
                        if (engine.Eligible(item) && item.Group.Folder != "D3DSCache")
                        {
                            int n = engine.EraseSelected(new[] { item }, "삭제", None).Count;
                            erased += n;
                            Say("  erase " + (n == 1 ? "ok   " : "FAIL ") + item.Path);
                        }
                        else
                        {
                            int n = engine.Transfer(new[] { item }, None).Count;
                            restored += n;
                            Say("  restore " + (n == 1 ? "ok   " : "FAIL ") + item.Original);
                        }
                    }
                    Say(String.Format("RESULT seeded={0} candidates={1} held={2} restored={3} erased={4}", files.Count,
                        found.Items.Count(i => files.Contains(i.Path)), moved, restored, erased));
                    return moved == files.Count ? 0 : 5;
                }
            }

            static void Vfs()
            {
                foreach (var name in new[] { "Fileply.Store", "Fileply" })
                {
                    string path = Path.Combine(Folder(Environment.SpecialFolder.LocalApplicationData), name, "ProbeFolder");
                    Directory.CreateDirectory(path);
                    using (var handle = CreateFile(path, 0x80, FileShare.ReadWrite, IntPtr.Zero, 3, 0x02200000, IntPtr.Zero))
                    {
                        var final = new StringBuilder(1024);
                        GetFinalPathNameByHandle(handle, final, 1024, 0);
                        Say("  asked " + path);
                        Say("  final " + final + (AtPath(handle, path) ? "" : "   <-- redirected"));
                    }
                }
            }

            static void Pump(int ms, Func<bool> done = null)
            {
                var until = DateTime.UtcNow.AddMilliseconds(ms);
                while (DateTime.UtcNow < until && (done == null || !done())) { Application.DoEvents(); Thread.Sleep(15); }
            }
            static T Get<T>(object form, string field)
            {
                return (T)form.GetType().GetField(field, BindingFlags.Instance | BindingFlags.NonPublic).GetValue(form);
            }
            static void Shot(Form form, string file)
            {
                Pump(400);
                using (var image = new Bitmap(form.Width, form.Height))
                {
                    form.DrawToBitmap(image, new Rectangle(Point.Empty, form.Size));
                    image.Save(file, ImageFormat.Png);
                }
            }

            static void Windows(string output)
            {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Seed();
                using (var main = new CleanupWindow())
                {
                    main.Show();
                    Shot(main, Path.Combine(output, "cleanup-1-open.png"));
                    Get<Button>(main, "scan").PerformClick();
                    Pump(60000, () => Get<object>(main, "work") == null);
                    Say("UI scan: " + Get<Label>(main, "progress").Text.Replace("\r\n", " // ") + "   rows=" + Get<ListView>(main, "list").Items.Count);
                    Shot(main, Path.Combine(output, "cleanup-2-scan.png"));
                    using (var system = new CleanupSystemWindow())
                    {
                        system.Show();
                        Get<Button>(system, "scan").PerformClick();
                        Pump(60000, () => Get<object>(system, "current") == null);
                        Pump(300);
                        Say("UI system: " + Get<Label>(system, "status").Text);
                        Shot(system, Path.Combine(output, "cleanup-3-system.png"));
                    }
                    using (var disk = new CleanupDiskWindow(main))
                    {
                        disk.Show();
                        Pump(5000, () => Get<Button>(disk, "analyze").Enabled);
                        Get<Button>(disk, "analyze").PerformClick();
                        Pump(150000, () => Get<object>(disk, "work") == null);
                        Say("UI disk: " + Get<Label>(disk, "status").Text.Replace("\r\n", " // "));
                        Shot(disk, Path.Combine(output, "cleanup-4-disk.png"));
                    }
                }
            }

            [STAThread]
            static int Main(string[] args)
            {
                using (log = new StreamWriter(args[1], false, new UTF8Encoding(false)))
                {
                    try
                    {
                        using (var me = WindowsIdentity.GetCurrent())
                            Say("user " + me.Name + "  admin=" + new WindowsPrincipal(me).IsInRole(WindowsBuiltInRole.Administrator));
                        uint size = 512;
                        var name = new StringBuilder(512);
                        int code = GetCurrentPackageFullName(ref size, name);
                        Say("package " + (code == 0 ? name.ToString() : "none (" + code + ")"));
                        switch (args[0])
                        {
                            case "owners": Owners(); return 0;
                            case "cycle": Owners(); return Cycle(false);
                            case "bypass": Vfs(); return Cycle(true);
                            case "vfs": Vfs(); return 0;
                            case "windows": Windows(args[2]); return 0;
                            default: return 2;
                        }
                    }
                    catch (Exception e) { Say("EXCEPTION " + e); return 9; }
                    finally { Say("done"); }
                }
            }
        }
    }
}
