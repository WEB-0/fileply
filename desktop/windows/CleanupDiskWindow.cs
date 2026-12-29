using System;
using System.Drawing;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace Fileply
{
    sealed class CleanupDiskWindow : Form
    {
        readonly CleanupWindow parent;
        readonly ComboBox scope = new ComboBox { Width = 194, DropDownStyle = ComboBoxStyle.DropDownList, AccessibleName = "분석할 드라이브" };
        readonly Button refresh = new Button { Text = "드라이브 새로고침", AutoSize = true };
        readonly Button analyze = new Button { Text = "용량 분석 시작", AutoSize = true };
        readonly Button stop = new Button { Text = "중지", AutoSize = true };
        readonly Button copy = new Button { Text = "선택한 경로 복사", AutoSize = true, Enabled = false };
        readonly Button review = new Button { Text = "체크한 파일 검토…", AutoSize = true, Enabled = false };
        readonly Button clear = new Button { Text = "체크 해제", AutoSize = true, Enabled = false };
        readonly Button show = new Button { Text = "탐색기에서 선택", AutoSize = true, Enabled = false };
        readonly Label picked = new Label { AutoSize = true, Anchor = AnchorStyles.Left };
        readonly Label status = new Label { AutoSize = true, Padding = new Padding(2, 6, 0, 6) };
        readonly Label total = new Label { AutoSize = true, Padding = new Padding(2, 0, 0, 6) };
        readonly TabControl tabs = new TabControl { Dock = DockStyle.Fill };
        readonly ListView drives = Table(), areas = Table(), components = Table(), folders = Table(), largest = Table();
        readonly ListView candidates = Table(), manual = Table();
        readonly TabPage external;
        Cleanup.Result available;
        string[] analyzed = new string[0];
        bool closeWhenIdle, clearing;
        CleanupDisk.Volume[] volumes = new CleanupDisk.Volume[0];
        CancellationTokenSource work;

        internal CleanupDiskWindow(CleanupWindow owner)
        {
            parent = owner;
            Text = "Fileply  ·  PC 전체 분석 및 정리";
            StartPosition = FormStartPosition.CenterParent;
            Size = new Size(1080, 720);
            MinimumSize = new Size(810, 570);
            AutoScaleMode = AutoScaleMode.Dpi;
            Font = SystemFonts.MessageBoxFont;
            var layout = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 7, Padding = new Padding(14) };
            layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
            for (int row = 0; row < layout.RowCount; row++)
                layout.RowStyles.Add(row == 4 ? new RowStyle(SizeType.Percent, 100) : new RowStyle(SizeType.AutoSize));
            layout.Controls.Add(new Label {
                AutoSize = true, Text = "선택한 고정 드라이브의 파일 크기와 내 계정의 정리 후보를 함께 확인합니다. 분석 중 파일은 변경되지 않습니다.\r\n" +
                    "정리 후보에서 원하는 파일을 체크하고 다음 창에서 보관을 확인하세요. 다른 계정 프로필, 링크, 보호·오프라인 항목 등은 제외합니다."
            }, 0, 0);
            var controls = new FlowLayoutPanel { Dock = DockStyle.Fill, AutoSize = true };
            controls.Controls.AddRange(new Control[] { scope, analyze, stop, refresh, copy });
            layout.Controls.Add(controls, 0, 1);
            layout.Controls.Add(total, 0, 2);
            layout.Controls.Add(status, 0, 3);
            AddTab("드라이브", drives, "드라이브", "전체 용량", "사용 중", "사용률", "남은 공간", "내가 사용 가능", "정리 후보", "후보 크기");
            candidates.CheckBoxes = true;
            AddTab("정리 후보", candidates, "파일", "크기", "앱", "분류", "수정한 날짜", "원래 경로");
            Actions(candidates, review, clear, picked);
            external = new TabPage("다른 드라이브 다운로드");
            manual.AccessibleName = external.Text;
            manual.Columns.Add("미완료 파일", 244);
            manual.Columns.Add("크기", 114, HorizontalAlignment.Right);
            manual.Columns.Add("수정한 날짜", 148);
            manual.Columns.Add("경로", 464);
            external.Controls.Add(manual);
            Actions(manual, show, new Label { AutoSize = true, Anchor = AnchorStyles.Left,
                Text = "등록된 다른 드라이브의 미완료 다운로드입니다. 탐색기에서 파일을 확인한 뒤 직접 정리하세요." });
            AddTab("영역별", areas, "영역", "크기", "파일 수", "드라이브");
            AddTab("시스템·앱 폴더", components, "폴더", "크기", "파일 수", "영역", "경로");
            AddTab("폴더별", folders, "폴더", "크기", "파일 수", "영역", "경로");
            AddTab("큰 파일", largest, "파일", "크기", "영역", "경로");
            layout.Controls.Add(tabs, 0, 4);
            layout.Controls.Add(new Label {
                AutoSize = true, Text = String.Format(
                    "드라이브당 최대 {0:N0}개 항목과 하위 {1}단계까지 분석합니다. 폴더와 100 MiB 이상 파일은 각각 상위 {2}개를 표시합니다.",
                    CleanupDisk.MaxEntries, CleanupDisk.MaxDepth, CleanupDisk.MaxRows)
            }, 0, 5);
            layout.Controls.Add(new Label {
                AutoSize = true, ForeColor = SystemColors.GrayText,
                Text = "폴더 크기는 하위 폴더를 포함하므로 서로 더하지 마세요. 파일 크기 합계는 압축·하드 링크·제외 항목 등의 영향으로\r\n" +
                    "실제 사용량과 다를 수 있습니다. 보관만 하면 여유 공간은 늘지 않습니다. 미완료 다운로드는 보관 및 복원만 지원합니다."
            }, 0, 6);
            Controls.Add(layout);
            SetBusy(false);
            Shown += async delegate { await LoadVolumes(); };
            refresh.Click += async delegate { await LoadVolumes(); };
            analyze.Click += async delegate { await Analyze(); };
            stop.Click += delegate {
                work?.Cancel();
                stop.Enabled = false;
                status.Text = "현재 항목을 마친 뒤 중지합니다.";
            };
            FormClosed += delegate { if (external.Parent == null) external.Dispose(); };
            FormClosing += (sender, e) => {
                // The owner shares this scanner. Wait for its worker to exit before
                // another review can access the same cache rules and receipts.
                if (work == null) return;
                e.Cancel = true;
                closeWhenIdle = true;
                stop.Enabled = false;
                work.Cancel();
                status.Text = "검사를 중지한 뒤 닫습니다.";
            };
            scope.SelectedIndexChanged += delegate {
                if (work != null || !scope.Enabled) return;
                ClearAnalysis();
                status.Text = "분석할 드라이브가 바뀌었습니다. 다시 분석해 주세요.";
            };
            candidates.ItemCheck += (sender, e) => {
                if (!clearing && !CleanupWindow.AcceptCheck(candidates, e))
                    status.Text = CleanupWindow.CheckLimitMessage;
            };
            candidates.ItemChecked += delegate { if (!clearing) UpdateSelection(); };
            clear.Click += delegate {
                if (work != null) return;
                clearing = true;
                candidates.BeginUpdate();
                try { foreach (ListViewItem row in candidates.Items) row.Checked = false; }
                finally { candidates.EndUpdate(); clearing = false; }
                UpdateSelection();
            };
            review.Click += delegate {
                var chosen = Checked();
                if (work != null || available == null || !Cleanup.SafeSelection(chosen)) return;
                parent.ReviewDriveItems(available, analyzed, chosen);
                Close();
            };
            manual.SelectedIndexChanged += delegate { show.Enabled = work == null && manual.SelectedItems.Count == 1; };
            show.Click += delegate {
                if (work != null || manual.SelectedItems.Count != 1) return;
                var item = (Cleanup.DownloadPreview)manual.SelectedItems[0].Tag;
                if (!Cleanup.ShowDownload(item, analyzed))
                    MessageBox.Show(this, "파일이 변경되었거나 다운로드 위치를 다시 확인할 수 없습니다. 브라우저를 종료하고 다시 분석하세요.", Text);
            };
            tabs.SelectedIndexChanged += delegate { UpdateCopy(); };
            components.SelectedIndexChanged += delegate { UpdateCopy(); };
            folders.SelectedIndexChanged += delegate { UpdateCopy(); };
            largest.SelectedIndexChanged += delegate { UpdateCopy(); };
            copy.Click += delegate {
                string path = Selection();
                if (path == null) return;
                try { Clipboard.SetText(path); }
                catch (System.Runtime.InteropServices.ExternalException)
                { MessageBox.Show(this, "클립보드를 사용할 수 없습니다. 잠시 후 다시 시도하세요.", Text); }
            };
        }

        static void Actions(ListView list, params Control[] controls)
        {
            var row = new FlowLayoutPanel { Dock = DockStyle.Bottom, AutoSize = true, Padding = new Padding(2, 6, 0, 4) };
            row.Controls.AddRange(controls);
            list.Parent.Controls.Add(row);
        }

        Cleanup.Item[] Checked()
        {
            return candidates.CheckedItems.Cast<ListViewItem>().Select(row => (Cleanup.Item)row.Tag).ToArray();
        }

        void UpdateSelection()
        {
            review.Enabled = clear.Enabled = false;
            if (work != null || available == null) return;
            var chosen = Checked();
            clear.Enabled = chosen.Length != 0;
            review.Enabled = Cleanup.SafeSelection(chosen);
            scope.Enabled = analyze.Enabled = refresh.Enabled = chosen.Length == 0;
            picked.Text = String.Format("후보 {0:N0}개  {1}    ·    체크 {2:N0}개  {3}",
                available.Items.Count, SizeOf(available.Items.Sum(i => i.File.Length)),
                chosen.Length, SizeOf(chosen.Sum(i => i.File.Length)));
        }

        static ListView Table()
        {
            return new ListView { Dock = DockStyle.Fill, View = View.Details, FullRowSelect = true,
                HideSelection = false, ShowItemToolTips = true, MultiSelect = false };
        }

        void AddTab(string title, ListView table, params string[] columns)
        {
            var page = new TabPage(title);
            table.AccessibleName = title;
            foreach (var name in columns)
            {
                bool numeric = name == "크기" || name == "파일 수" || table == drives && name != "드라이브";
                table.Columns.Add(name, name.EndsWith("경로") ? 490 : numeric ? 119 : table == drives ? 98 : name == "영역" ? 144 : 173,
                    numeric ? HorizontalAlignment.Right : HorizontalAlignment.Left);
            }
            page.Controls.Add(table);
            tabs.TabPages.Add(page);
        }

        string Selection()
        {
            var list = tabs.SelectedTab?.Controls.OfType<ListView>().FirstOrDefault();
            if (list == null || list.SelectedItems.Count != 1) return null;
            return list.SelectedItems[0].Tag as string;
        }

        void UpdateCopy() { copy.Enabled = work == null && Selection() != null; }
        void SetBusy(bool reading)
        {
            analyze.Enabled = scope.Enabled = !reading && volumes.Length != 0;
            refresh.Enabled = !reading;
            stop.Enabled = work != null;
            candidates.Enabled = !reading;
            show.Enabled = !reading && manual.SelectedItems.Count == 1;
            if (reading) clear.Enabled = review.Enabled = false;
            else UpdateSelection();
            UpdateCopy();
        }

        static string SizeOf(long bytes)
        {
            string[] units = { "B", "KiB", "MiB", "GiB", "TiB", "PiB", "EiB" };
            int unit = 0;
            double value = bytes;
            while (value >= 1024 && unit < units.Length - 1) { value /= 1024; unit++; }
            return value.ToString(unit == 0 ? "N0" : "N2") + " " + units[unit];
        }

        void ClearAnalysis()
        {
            analyzed = new string[0];
            available = null;
            picked.Text = "";
            review.Enabled = false;
            candidates.Items.Clear();
            manual.Items.Clear();
            if (tabs.TabPages.Contains(external)) tabs.TabPages.Remove(external);
            foreach (ListViewItem row in drives.Items)
                row.SubItems[6].Text = row.SubItems[7].Text = "—";
            areas.Items.Clear();
            components.Items.Clear();
            folders.Items.Clear();
            largest.Items.Clear();
            tabs.SelectedIndex = 0;
        }

        async Task LoadVolumes()
        {
            SetBusy(true);
            volumes = new CleanupDisk.Volume[0];
            scope.Items.Clear();
            drives.Items.Clear();
            ClearAnalysis();
            total.Text = "";
            status.Text = "고정 드라이브 용량을 확인하고 있습니다.";
            try
            {
                int unavailable = 0;
                var found = await Task.Run(() => CleanupDisk.Volumes(out unavailable));
                if (IsDisposed) return;
                volumes = found;
                if (volumes.Length != 0) scope.Items.Add("모든 로컬 고정 드라이브");
                foreach (var v in volumes)
                {
                    scope.Items.Add(v);
                    long used = v.Used;
                    drives.Items.Add(new ListViewItem(new[] {
                        v.ToString(), SizeOf(v.Capacity), SizeOf(used),
                        v.Capacity > 0 ? ((double)used / v.Capacity).ToString("P1") : "—",
                        SizeOf(v.Free), SizeOf(v.Available), "—", "—"
                    }));
                }
                if (volumes.Length != 0) scope.SelectedIndex = 0;
                total.Text = String.Format("고정 드라이브 {0}개   ·   전체 {1}   ·   사용 중 {2}   ·   내가 사용 가능한 공간 {3}",
                    volumes.Length, SizeOf(volumes.Sum(v => v.Capacity)), SizeOf(volumes.Sum(v => v.Used)),
                    SizeOf(volumes.Sum(v => v.Available)));
                status.Text = (volumes.Length == 0 ? "분석할 고정 드라이브가 없습니다." : "전체 또는 한 드라이브를 선택해 분석하세요.") +
                    (unavailable > 0 ? "  접근 불가 " + unavailable + "개" : "");
            }
            catch (Exception) { if (!IsDisposed) status.Text = "드라이브 정보를 읽지 못했습니다."; }
            finally { if (!IsDisposed) SetBusy(false); }
        }

        async Task Analyze()
        {
            if (scope.SelectedIndex < 0 || work != null) return;
            var selected = scope.SelectedItem as CleanupDisk.Volume;
            var targets = selected == null ? volumes : new[] { selected };
            var source = work = new CancellationTokenSource();
            SetBusy(true);
            ClearAnalysis();
            status.Text = "분석을 시작합니다.";
            var progress = new Progress<string>(message => {
                if (!IsDisposed && work == source && !source.IsCancellationRequested) status.Text = message;
            });
            try
            {
                var report = await Task.Run(() => CleanupDisk.Scan(targets, source.Token, progress));
                if (IsDisposed) return;
                foreach (var row in report.Areas.OrderByDescending(x => x.Bytes))
                    areas.Items.Add(new ListViewItem(new[] { row.Area, SizeOf(row.Bytes), row.Files.ToString("N0"), row.Name }));
                foreach (var row in report.Components) AddPath(components, row);
                foreach (var row in report.Folders) AddPath(folders, row);
                foreach (var row in report.Largest) AddPath(largest, row);
                tabs.SelectedTab = (TabPage)areas.Parent;
                status.Text = String.Format("{0}  ·  {1}  ·  파일 {2:N0}개  ·  합계 {3}  ·  보호 등 제외 {4:N0}개  ·  읽기 실패 {5:N0}건",
                    selected == null ? "전체" : selected.ToString(), report.Stopped ? "중지한 시점까지" : "분석 결과",
                    report.Files, SizeOf(report.Bytes), report.Excluded, report.Failed) +
                    (report.Limited.Count > 0 ? "\r\n항목 한도 도달  " + String.Join("  ", report.Limited) : "") +
                    (report.TooDeep > 0 ? "   깊이 초과 " + report.TooDeep.ToString("N0") + "개" : "");
                if (source.IsCancellationRequested || report.Stopped) return;
                string summary = status.Text;
                status.Text = "선택한 드라이브에서 내 계정의 정리 후보를 확인합니다.";
                string[] roots = targets.Select(v => v.Drive.Name).ToArray();
                var result = await Task.Run(() => parent.ScanDrives(roots, source.Token));
                var previews = await Task.Run(() => Cleanup.PreviewDownloads(roots, source.Token, result));
                source.Token.ThrowIfCancellationRequested();
                if (IsDisposed) return;
                ShowCandidates(roots, result);
                foreach (var preview in previews)
                    manual.Items.Add(new ListViewItem(new[] {
                        System.IO.Path.GetFileName(preview.FilePath), SizeOf(preview.Info.Length),
                        preview.Info.Modified.ToLocalTime().ToString("yyyy-MM-dd HH:mm"), preview.FilePath
                    }) { Tag = preview, ToolTipText = preview.FilePath });
                if (previews.Count != 0) tabs.TabPages.Add(external);
                tabs.SelectedTab = result.Items.Count != 0 ? (TabPage)candidates.Parent :
                    previews.Count != 0 ? external : (TabPage)areas.Parent;
                var warnings = result.Warnings.Distinct().ToArray();
                status.Text = summary + "\r\n정리 후보 " + result.Items.Count.ToString("N0") + "개  " +
                    SizeOf(result.Items.Sum(i => i.File.Length)) + "  ·  건너뜀 " + result.Skipped.ToString("N0") + "개" +
                    (result.Limited ? "  ·  후보 일부만 표시" : "") +
                    (previews.Count > 0 ? "  ·  탐색기에서 확인할 다운로드 " + previews.Count + "개" : "") +
                    (warnings.Length > 0 ? "  ·  " + String.Join("  ·  ", warnings.Take(2)) : "") +
                    (warnings.Length > 2 ? " 외 " + (warnings.Length - 2) + "건" : "");
            }
            catch (OperationCanceledException) { if (!IsDisposed) status.Text = "정리 후보 검사를 중지했습니다."; }
            catch (Exception) { if (!IsDisposed) status.Text = "프로필 보호 정보 또는 드라이브를 읽지 못해 분석을 중단했습니다."; }
            finally
            {
                work = null;
                source.Dispose();
                if (!IsDisposed)
                {
                    if (closeWhenIdle) Close();
                    else SetBusy(false);
                }
            }
        }

        void ShowCandidates(string[] roots, Cleanup.Result result)
        {
            foreach (ListViewItem row in drives.Items)
            {
                if (!roots.Contains(row.Text, StringComparer.OrdinalIgnoreCase)) continue;
                var files = result.Items.Where(item => item.Original.StartsWith(row.Text, StringComparison.OrdinalIgnoreCase)).ToArray();
                row.SubItems[6].Text = files.Length.ToString("N0");
                row.SubItems[7].Text = SizeOf(files.Sum(item => item.File.Length));
            }
            candidates.BeginUpdate();
            try
            {
                foreach (var file in result.Items)
                    candidates.Items.Add(new ListViewItem(new[] {
                        System.IO.Path.GetFileName(file.Original), SizeOf(file.File.Length), file.Group.App, file.Group.Title,
                        file.File.Modified.ToLocalTime().ToString("yyyy-MM-dd HH:mm"), file.Original
                    }) { Tag = file, ToolTipText = file.Original });
            }
            finally { candidates.EndUpdate(); }
            analyzed = roots;
            available = result;
        }

        void AddPath(ListView table, CleanupDisk.Row row)
        {
            var item = new ListViewItem(System.IO.Path.GetFileName(row.Name)) { Tag = row.Name, ToolTipText = row.Name };
            item.SubItems.Add(SizeOf(row.Bytes));
            if (table != largest) item.SubItems.Add(row.Files.ToString("N0"));
            item.SubItems.Add(row.Area);
            item.SubItems.Add(row.Name);
            table.Items.Add(item);
        }
    }
}
