using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace Fileply
{
    sealed partial class Cleanup
    {
        // Protected locations have their own read-only data type and no Rule or Item.
        // No full path or file handle is returned to the transfer/deletion workflow.
        internal sealed class SystemReport
        {
            internal readonly string Title, Folder;
            internal int Count, Skipped;
            internal long Bytes, OlderBytes;
            internal string Status = "완료";
            internal SystemReport(string title, string folder)
            {
                Title = title; Folder = folder;
            }
        }

        internal const int SystemAreaCount = 17;
        static SystemReport[] ProtectedFolders(string windows, string common, string systemDrive)
        {
            return new[] {
                new SystemReport("Windows 임시 파일", Path.Combine(windows, "Temp")),
                new SystemReport("시스템 오류 덤프", Path.Combine(windows, "Minidump")),
                new SystemReport("커널 진단 보고서", Path.Combine(windows, "LiveKernelReports")),
                new SystemReport("구성 요소 서비스 로그", Path.Combine(windows, @"Logs\CBS")),
                new SystemReport("이미지 관리 로그", Path.Combine(windows, @"Logs\DISM")),
                new SystemReport("업데이트 서비스 로그", Path.Combine(windows, @"Logs\WindowsUpdate")),
                new SystemReport("업그레이드 로그", Path.Combine(windows, @"Logs\MoSetup")),
                new SystemReport("설치 정리 로그", Path.Combine(windows, @"Logs\SetupCleanupTask")),
                new SystemReport("전송 최적화 로그", Path.Combine(windows, @"Logs\dosvc")),
                new SystemReport("업데이트 저장소 로그", Path.Combine(windows, @"SoftwareDistribution\DataStore\Logs")),
                new SystemReport("전송 최적화 공용 캐시", Path.Combine(common, @"Microsoft\Windows\DeliveryOptimization\Cache")),
                new SystemReport("Windows 설치 로그", Path.Combine(windows, "Panther")),
                new SystemReport("오류 보고 대기열", Path.Combine(common, @"Microsoft\Windows\WER\ReportQueue")),
                new SystemReport("오류 보고 보관함", Path.Combine(common, @"Microsoft\Windows\WER\ReportArchive")),
                new SystemReport("전송 최적화 캐시", Path.Combine(windows, @"ServiceProfiles\NetworkService\AppData\Local\Microsoft\Windows\DeliveryOptimization\Cache")),
                new SystemReport("업데이트 다운로드", Path.Combine(windows, @"SoftwareDistribution\Download")),
                // Never enumerate Windows.old itself, including its Users and Program Files siblings.
                new SystemReport("이전 Windows 시스템", Path.Combine(systemDrive, "Windows.old", "Windows"))
            };
        }

        internal static void AnalyzeSystem(IProgress<SystemReport> progress, CancellationToken token)
        {
            string windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows, Environment.SpecialFolderOption.DoNotVerify);
            string common = Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData, Environment.SpecialFolderOption.DoNotVerify);
            if (!LocalFolder(windows) || !LocalFolder(common)) throw new IOException();
            foreach (var report in ProtectedFolders(windows, common, Path.GetPathRoot(windows)))
            {
                token.ThrowIfCancellationRequested();
                Measure(report, token);
                progress.Report(report);
            }
        }

        static void Measure(SystemReport report, CancellationToken token)
        {
            const int maxEntries = 10000, maxDepth = 6;
            var cutoff = DateTime.UtcNow.AddDays(-30);
            var pending = new Stack<Tuple<string, int>>();
            pending.Push(Tuple.Create(report.Folder, 0));
            int visited = 0;
            while (pending.Count != 0)
            {
                token.ThrowIfCancellationRequested();
                var current = pending.Pop();
                try
                {
                    using (var guard = new FolderLease(current.Item1, false))
                    foreach (string path in Directory.EnumerateFileSystemEntries(current.Item1))
                    {
                        token.ThrowIfCancellationRequested();
                        if (++visited > maxEntries) { report.Status = "일부만 분석 · 한도"; return; }
                        try
                        {
                            var attributes = File.GetAttributes(path);
                            if ((attributes & (FileAttributes.ReparsePoint | FileAttributes.Offline | (FileAttributes)0x00440000)) != 0)
                            { report.Skipped++; continue; }
                            if (attributes.HasFlag(FileAttributes.Directory))
                            {
                                if (current.Item2 >= maxDepth) { report.Skipped++; continue; }
                                pending.Push(Tuple.Create(path, current.Item2 + 1));
                                continue;
                            }
                            // Metadata-only access. This path never acquires DELETE or write rights.
                            using (var file = Open(path, false, false))
                            {
                                Stamp stamp;
                                if (!GetFileInformationByHandle(file, out stamp) || stamp.Links != 1 || stamp.Length < 0)
                                { report.Skipped++; continue; }
                                bool old = stamp.Modified <= cutoff;
                                report.Bytes += stamp.Length;
                                if (old) report.OlderBytes += stamp.Length;
                                report.Count++;
                            }
                        }
                        catch (Exception e) when (Inaccessible(e)) { report.Skipped++; }
                    }
                }
                catch (Exception e) when (Inaccessible(e))
                {
                    if (current.Item2 == 0)
                    {
                        report.Status = e is DirectoryNotFoundException ? "폴더 없음" : "접근 불가";
                        return;
                    }
                    report.Skipped++;
                }
            }
            if (report.Skipped > 0) report.Status = "일부 제외";
        }

#if !FILEPLY_STORE
        // The only public action takes no input. No shell, arguments, elevation or cleanup flags.
        static ProcessStartInfo InteractiveCleanup(string system)
        {
            return new ProcessStartInfo(Path.Combine(system, "cleanmgr.exe")) {
                WorkingDirectory = system, UseShellExecute = false
            };
        }

        internal static void OpenDiskCleanup()
        {
            string system = Environment.SystemDirectory;
            string windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows, Environment.SpecialFolderOption.DoNotVerify);
            if (!LocalFolder(system) || !LocalFolder(windows) ||
                !String.Equals(system, Path.Combine(windows, "System32"), StringComparison.OrdinalIgnoreCase)) throw new IOException();
            var app = InteractiveCleanup(system);
            using (var folder = new FolderLease(system, false))
            using (var executable = Open(app.FileName, false, false))
            using (var process = Process.Start(app))
                if (process == null) throw new IOException();
        }
#endif

        static bool CheckSystemCatalog()
        {
            // Use placeholder roots. Never ask Windows for a live system path here.
            var catalog = ProtectedFolders("MockWindows", "MockProgramData", "MockDrive");
            string previous = Path.Combine("MockDrive", "Windows.old", "Windows");
#if !FILEPLY_STORE
            var app = InteractiveCleanup("MockSystem");
            if (app.FileName != Path.Combine("MockSystem", "cleanmgr.exe") || app.WorkingDirectory != "MockSystem" ||
                app.UseShellExecute || app.Arguments.Length != 0 || app.Verb.Length != 0) return false;
#endif
            return catalog.Length == SystemAreaCount &&
                catalog.Count(r => r.Folder == previous) == 1 &&
                catalog.All(r => !r.Folder.Contains("Windows.old") || r.Folder == previous) &&
                catalog.Select(r => r.Folder).Distinct(StringComparer.OrdinalIgnoreCase).Count() == catalog.Length &&
                catalog.All(r => !Path.IsPathRooted(r.Folder) && !r.Folder.Contains(".."));
        }
    }

    sealed class CleanupSystemWindow : Form
    {
        readonly Button scan = new Button { Text = "시스템 영역 분석", AutoSize = true };
        readonly Button cancel = new Button { Text = "중지", AutoSize = true, Enabled = false };
        readonly Button settings = new Button { Text = "Windows 저장소 설정 열기", AutoSize = true };
#if !FILEPLY_STORE
        readonly Button diskCleanup = new Button { Text = "디스크 정리 열기…", AutoSize = true };
#endif
        readonly Label status = new Label { AutoSize = true, Text = "분석할 준비가 되었습니다." };
        readonly ListView list = new ListView { View = View.Details, Dock = DockStyle.Fill, FullRowSelect = true, ShowItemToolTips = true };
        CancellationTokenSource current;

        internal CleanupSystemWindow()
        {
            Text = "Fileply  ·  Windows 시스템 분석";
            StartPosition = FormStartPosition.CenterParent;
            AutoScaleMode = AutoScaleMode.Dpi;
            Font = SystemFonts.MessageBoxFont;
            Size = new Size(960, 560);
            MinimumSize = new Size(760, 460);
            var layout = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 5, Padding = new Padding(14) };
            layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
            for (int row = 0; row < 5; row++)
                layout.RowStyles.Add(row == 2 ? new RowStyle(SizeType.Percent, 100) : new RowStyle(SizeType.AutoSize));
            layout.Controls.Add(new Label {
                AutoSize = true, Text = "Windows 임시 파일과 진단 보고서, 업데이트 다운로드 등 " + Cleanup.SystemAreaCount +
                    "개 영역의 크기와 수정 시각을 읽습니다.\r\n이전 설치는 Windows.old 안의 Windows 폴더만 확인합니다. " +
                    "파일 내용을 읽거나 시스템 파일을 변경하지 않습니다."
            }, 0, 0);
            var actions = new FlowLayoutPanel { AutoSize = true, Dock = DockStyle.Fill };
            actions.Controls.AddRange(new Control[] { scan, cancel, settings });
#if !FILEPLY_STORE
            actions.Controls.Add(diskCleanup);
            diskCleanup.Click += delegate {
                try { Cleanup.OpenDiskCleanup(); }
                catch (Exception) { status.Text = "디스크 정리를 열 수 없습니다. ‘Windows 저장소 설정 열기’에서 임시 파일을 확인하세요."; }
            };
#endif
            layout.Controls.Add(actions, 0, 1);
            list.Columns.Add("영역", 170);
            list.Columns.Add("파일", 72, HorizontalAlignment.Right);
            list.Columns.Add("크기", 100, HorizontalAlignment.Right);
            list.Columns.Add("30일 이상", 100, HorizontalAlignment.Right);
            list.Columns.Add("건너뜀", 75, HorizontalAlignment.Right);
            list.Columns.Add("상태", 120);
            list.Columns.Add("폴더", 500);
            layout.Controls.Add(list, 0, 2);
            layout.Controls.Add(status, 0, 3);
            layout.Controls.Add(new Label {
                AutoSize = true, ForeColor = SystemColors.GrayText,
                Text = "분석 결과에는 사용 중인 파일과 보관해야 할 파일도 포함됩니다. 실제 확보할 수 있는 공간과 다릅니다.\r\n" +
                    "정리는 Windows 저장소 설정의 ‘임시 파일’에서 검토하세요. 다운로드와 휴지통의 파일은 먼저 확인하세요."
            }, 0, 4);
            Controls.Add(layout);
            scan.Click += async delegate { await Review(); };
            cancel.Click += delegate { current?.Cancel(); cancel.Enabled = false; };
            FormClosing += delegate { current?.Cancel(); };
            settings.Click += delegate {
                try { using (Process.Start(new ProcessStartInfo("ms-settings:storagesense") { UseShellExecute = true })) { } }
                catch (Exception) { status.Text = "Windows 설정에서 시스템 > 저장소를 직접 열어 주세요."; }
            };
        }

        async Task Review()
        {
            if (current != null) return;
            list.Items.Clear();
            using (var source = new CancellationTokenSource())
            {
                current = source;
                scan.Enabled = settings.Enabled = false;
#if !FILEPLY_STORE
                diskCleanup.Enabled = false;
#endif
                cancel.Enabled = true;
                status.Text = "보호된 시스템 영역을 분석하고 있습니다…";
                long bytes = 0, older = 0;
                var progress = new Progress<Cleanup.SystemReport>(report => {
                    if (IsDisposed || current != source) return;
                    bytes += report.Bytes;
                    older += report.OlderBytes;
                    list.Items.Add(new ListViewItem(new[] {
                        report.Title, report.Count.ToString("N0"), CleanupWindow.SizeLabel(report.Bytes),
                        CleanupWindow.SizeLabel(report.OlderBytes), report.Skipped.ToString("N0"), report.Status, report.Folder
                    }) { ToolTipText = report.Folder });
                    status.Text = list.Items.Count + "개 영역 확인  ·  읽은 파일 " + CleanupWindow.SizeLabel(bytes) +
                        "  ·  30일 이상 " + CleanupWindow.SizeLabel(older);
                });
                try { await Task.Run(() => Cleanup.AnalyzeSystem(progress, source.Token)); }
                catch (OperationCanceledException) { if (!IsDisposed) status.Text = "분석 중지  ·  " + status.Text; }
                catch (Exception) { if (!IsDisposed) status.Text = "시스템 위치를 안전하게 확인할 수 없습니다."; }
                finally
                {
                    current = null;
                    if (!IsDisposed)
                    {
                        scan.Enabled = settings.Enabled = true;
                        cancel.Enabled = false;
#if !FILEPLY_STORE
                        diskCleanup.Enabled = true;
#endif
                    }
                }
            }
        }
    }
}
