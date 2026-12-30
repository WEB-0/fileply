using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace Fileply
{
    // Independent of WebView2. The source list and the holding folder are native only.
    sealed class CleanupWindow : Form
    {
        readonly Cleanup engine;
        readonly Button scan = new Button { Text = "정리 후보 검사", AutoSize = true };
        readonly Button held = new Button { Text = "보관 파일 검사", AutoSize = true };
        readonly Button reveal = new Button { Text = "보관함 열기", AutoSize = true };
        readonly Button revealRoaming = new Button { Text = "로밍 보관함 열기", AutoSize = true };
        readonly Button system = new Button { Text = "Windows 시스템 분석…", AutoSize = true };
        readonly Button disk = new Button { Text = "PC 전체 분석…", AutoSize = true };
        readonly Button stop = new Button { Text = "중지", AutoSize = true, Enabled = false };
        readonly Button choose = new Button { Text = "앱별 큰 캐시 선택", AutoSize = true };
        readonly Button clear = new Button { Text = "선택 해제", AutoSize = true };
        readonly Button apply = new Button { Text = "선택 파일 보관", AutoSize = true };
        readonly Button erase = new Button {
            Text = "선택 파일 영구 삭제…", ForeColor = Color.Firebrick, AutoSize = true, Visible = false, Enabled = false
        };
        readonly ComboBox scope = new ComboBox { Width = 210, DropDownStyle = ComboBoxStyle.DropDownList, AccessibleName = "검사 범위" };
        readonly ComboBox category = new ComboBox {
            Width = 270, DropDownWidth = 465, DropDownStyle = ComboBoxStyle.DropDownList, AccessibleName = "앱 및 분류별 검사 결과"
        };
        sealed class Filter
        {
            internal string App, Detail, Label;
            public override string ToString() { return Label; }
        }
        readonly Label locked = new Label {
            AutoSize = true, Anchor = AnchorStyles.Left, Visible = false,
            Text = "범위를 바꾸거나 다시 검사하려면 선택을 해제하세요."
        };
        readonly Label progress = new Label { AutoSize = true, Text = "검사할 항목을 선택하세요. 검사할 때 파일은 변경되지 않습니다." };
        readonly Label total = new Label { AutoSize = true, Anchor = AnchorStyles.Left };
        readonly ListView list = new ListView {
            View = View.Details, CheckBoxes = true, FullRowSelect = true, HideSelection = false, ShowItemToolTips = true,
            Dock = DockStyle.Fill, MultiSelect = false
        };
        readonly List<Cleanup.Item> items = new List<Cleanup.Item>();
        Cleanup.Result driveReview;
        Cleanup.Scope driveScope;
        CancellationTokenSource work;
        bool restoring, refreshing;

        internal CleanupWindow()
        {
            engine = Cleanup.CurrentUser();
            Text = "Fileply  ·  저장 공간 정리 (베타)";
            StartPosition = FormStartPosition.CenterScreen;
            Size = new Size(1060, 710);
            MinimumSize = new Size(790, 520);
            AutoScaleMode = AutoScaleMode.Dpi;
            Font = SystemFonts.MessageBoxFont;
            var layout = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 8, Padding = new Padding(14) };
            layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
            for (int row = 0; row < layout.RowCount; row++)
                layout.RowStyles.Add(row == 5 ? new RowStyle(SizeType.Percent, 100) : new RowStyle(SizeType.AutoSize));

            layout.Controls.Add(Row(disk, system, new Label {
                Text = "PC 분석 후 내 계정의 정리 후보를 선택할 수 있습니다. 보호된 시스템 파일은 Windows에서 관리하세요.",
                AutoSize = true, Anchor = AnchorStyles.Left
            }), 0, 0);
            layout.Controls.Add(new Label {
                Text = "현재 계정에서 7일 이상 지난 임시 파일과 앱·브라우저·셰이더 캐시, 30일 이상 지난 오류 보고와 미리 보기 캐시를 찾습니다.\r\n" +
                    "앱을 종료하고 한 번에 최대 " + Cleanup.MaxSelection + "개까지 선택하세요. 미완료 다운로드는 한 번에 하나씩 보관·복원만 가능합니다.",
                AutoSize = true
            }, 0, 1);
            foreach (var range in engine.Scopes()) scope.Items.Add(range);
            scope.SelectedIndex = 0;
            revealRoaming.Visible = engine.SeparateRoaming;
            layout.Controls.Add(Row(new Label { Text = "검사 범위", AutoSize = true, Anchor = AnchorStyles.Left },
                scope, scan, held, reveal, revealRoaming, stop), 0, 2);
            layout.Controls.Add(progress, 0, 3);
            layout.Controls.Add(Row(category, choose, clear, locked), 0, 4);
            list.Columns.Add("파일 이름", 165);
            list.Columns.Add("크기", 95, HorizontalAlignment.Right);
            list.Columns.Add("앱", 114);
            list.Columns.Add("프로필 · 분류", 208);
            list.Columns.Add("수정한 날짜", 132);
            list.Columns.Add("상태", 100);
            list.Columns.Add("원래 경로", 450);
            layout.Controls.Add(list, 0, 5);
            layout.Controls.Add(Row(apply, erase, total), 0, 6);
            layout.Controls.Add(new Label {
                Text = "보관만 하면 여유 공간이 늘지 않습니다. ‘보관 파일 검사’에서 ‘이 창에서 보관’ 항목만 다시 선택해 영구 삭제할 수 있습니다.\r\n" +
                    "창을 닫거나 파일을 변경하면 복원만 가능합니다. 캐시는 다시 생성될 수 있고 오류 덤프를 옮기면 진단에 영향을 줄 수 있습니다.",
                AutoSize = true, ForeColor = SystemColors.GrayText
            }, 0, 7);
            Controls.Add(layout);

            scan.Click += async delegate { await Review(false); };
            held.Click += async delegate { await Review(true); };
            disk.Click += delegate {
                if (work != null || Selected().Length != 0) return;
                try { using (var window = new CleanupDiskWindow(this)) window.ShowDialog(this); }
                finally { driveReview = null; }
            };
            system.Click += delegate { using (var window = new CleanupSystemWindow()) window.ShowDialog(this); };
            scope.SelectedIndexChanged += delegate {
                items.Clear();
                restoring = false;
                SetGroups();
                progress.Text = "새 범위를 선택했습니다. 정리 후보나 보관 파일을 검사하세요.";
            };
            stop.Click += delegate {
                if (work == null) return;
                work.Cancel();
                stop.Enabled = false;
                progress.Text = "현재 파일을 마친 뒤 중지합니다.";
            };
            reveal.Click += delegate {
                try { engine.ShowHoldingFolder(); }
                catch (Exception) { progress.Text = "보관함이 없거나 열 수 없습니다."; }
            };
            revealRoaming.Click += delegate {
                try { engine.ShowHoldingFolder(true); }
                catch (Exception) { progress.Text = "별도 드라이브의 로밍 보관함이 없거나 열 수 없습니다."; }
            };
            choose.Click += delegate { CheckList(true); };
            clear.Click += delegate { CheckList(false); };
            category.SelectedIndexChanged += delegate { if (!refreshing) Display(); };
            list.ItemCheck += (sender, e) => {
                if (!refreshing && !AcceptCheck(list, e))
                    progress.Text = CheckLimitMessage;
            };
            list.ItemChecked += delegate { if (!refreshing) UpdateSelection(); };
            apply.Click += async delegate { await Transfer(); };
            erase.Click += async delegate { await Erase(); };
            FormClosing += delegate { work?.Cancel(); };
            FormClosed += delegate { if (work == null) engine.Dispose(); };
            SetGroups();
        }

        // This runs while the native disk review dialog owns the modal UI.
        // A drive letter can narrow the allowlist, never provide a source path.
        internal Cleanup.Result ScanDrives(string[] roots, CancellationToken token)
        {
            driveReview = null;
            var range = Cleanup.Scope.ForDrives(roots);
            var result = engine.Scan(false, token, range);
            token.ThrowIfCancellationRequested();
            driveReview = result;
            return result;
        }

        internal void ReviewDriveItems(Cleanup.Result result, string[] roots, Cleanup.Item[] selected)
        {
            if (work != null || Selected().Length != 0 || result == null || result != driveReview || result.Range == null ||
                !result.Range.SameDrives(roots) || !Cleanup.SafeSelection(selected)) return;
            var offered = new HashSet<Cleanup.Item>(result.Items);
            var chosen = new HashSet<Cleanup.Item>(selected);
            if (chosen.Count != selected.Length || !chosen.IsSubsetOf(offered) ||
                offered.Any(item => item.Held || !result.Range.Covers(item.Original))) return;
            driveReview = null;
            if (driveScope != null) scope.Items.Remove(driveScope);
            driveScope = result.Range;
            scope.Items.Add(driveScope);
            scope.SelectedItem = driveScope;
            restoring = false;
            items.Clear();
            // Do not expand the reviewed set when handing it back to the main window.
            items.AddRange(selected);
            SetGroups();
            refreshing = true;
            list.BeginUpdate();
            foreach (ListViewItem row in list.Items) row.Checked = chosen.Contains((Cleanup.Item)row.Tag);
            list.EndUpdate();
            refreshing = false;
            if (list.CheckedItems.Count != 0) list.CheckedItems[0].EnsureVisible();
            UpdateSelection();
            progress.Text = "PC 분석에서 선택한 " + selected.Length + "개 파일을 확인하세요. ‘선택 파일 보관’을 눌러야 옮겨집니다." +
                (result.Limited ? "\r\n검사 한도에 도달했습니다. 추가 항목은 앱별로 검사하세요." : "");
        }

        static FlowLayoutPanel Row(params Control[] controls)
        {
            var row = new FlowLayoutPanel { AutoSize = true, Dock = DockStyle.Fill, Margin = new Padding(0, 6, 0, 6) };
            row.Controls.AddRange(controls);
            return row;
        }
        internal static string SizeLabel(long bytes)
        {
            double n = bytes;
            var units = new[] { "B", "KB", "MB", "GB", "TB" };
            int i = 0;
            while (n >= 1024 && i < units.Length-1) { n /= 1024; i++; }
            return n.ToString(i == 0 ? "N0" : "N1") + " " + units[i];
        }
        void SetGroups()
        {
            refreshing = true;
            category.Items.Clear();
            category.Items.Add(new Filter { Label = "모든 앱과 분류" });
            var apps = items.GroupBy(i => i.Group.App).OrderByDescending(g => g.Sum(i => i.File.Length)).ToArray();
            foreach (var app in apps)
                category.Items.Add(new Filter { App = app.Key, Label = app.Key + "  ·  " + app.Count() +
                    "개  ·  " + SizeLabel(app.Sum(i => i.File.Length)) });
            foreach (var app in apps)
            foreach (var group in app.GroupBy(i => i.Group.Title))
                category.Items.Add(new Filter { App = app.Key, Detail = group.Key, Label = app.Key + "  /  " +
                    group.Key + "  ·  " + group.Count() + "개  ·  " + SizeLabel(group.Sum(i => i.File.Length)) });
            category.SelectedIndex = 0;
            refreshing = false;
            Display();
        }
        void Display()
        {
            refreshing = true;
            list.BeginUpdate();
            list.Items.Clear();
            var filter = (Filter)category.SelectedItem;
            foreach (var item in items)
            {
                if ((filter.App != null && item.Group.App != filter.App) ||
                    (filter.Detail != null && item.Group.Title != filter.Detail)) continue;
                var row = new ListViewItem(new[] {
                    System.IO.Path.GetFileName(item.Original), SizeLabel(item.File.Length), item.Group.App, item.Group.Title,
                    item.File.Modified.ToLocalTime().ToString("yyyy-MM-dd HH:mm"),
                    item.Held ? engine.Eligible(item) ? "이 창에서 보관" : "복원 전용" :
                        item.Group.Kind == Cleanup.Area.Downloads ? "개별 확인" : "보관 후보", item.Original
                }) { Tag = item, ToolTipText = item.Group.App + " · " + item.Group.Title + "\r\n" + item.Path };
                list.Items.Add(row);
            }
            list.EndUpdate();
            refreshing = false;
            apply.Text = restoring ? "선택 파일 복원" : "선택 파일 보관";
            UpdateSelection();
        }
        internal static readonly string CheckLimitMessage = "한 번에 최대 " + Cleanup.MaxSelection +
            "개까지 선택할 수 있습니다. 미완료 다운로드는 다른 항목을 해제하고 하나씩 선택하세요.";

        internal static bool AcceptCheck(ListView source, ItemCheckEventArgs e)
        {
            if (e.NewValue != CheckState.Checked || e.CurrentValue == CheckState.Checked) return true;
            var check = source.CheckedItems.Cast<ListViewItem>()
                .Where(row => row.Index != e.Index).Select(row => (Cleanup.Item)row.Tag)
                .Concat(new[] { source.Items[e.Index].Tag as Cleanup.Item }).ToArray();
            if (Cleanup.SafeSelection(check)) return true;
            e.NewValue = e.CurrentValue;
            return false;
        }

        ListViewItem[] BatchRows()
        {
            var filter = category.SelectedItem as Filter;
            if (restoring || filter == null || filter.App == null) return new ListViewItem[0];
            return list.Items.Cast<ListViewItem>()
                .Where(row => Cleanup.BatchCache((Cleanup.Item)row.Tag, filter.App))
                .OrderByDescending(row => ((Cleanup.Item)row.Tag).File.Length).Take(Cleanup.MaxSelection).ToArray();
        }

        void CheckList(bool value)
        {
            if (work != null || (value && Selected().Length != 0)) return;
            var rows = value ? BatchRows() : list.CheckedItems.Cast<ListViewItem>().ToArray();
            refreshing = true;
            list.BeginUpdate();
            try { foreach (ListViewItem row in rows) row.Checked = value; }
            finally { list.EndUpdate(); refreshing = false; }
            UpdateSelection();
        }
        Cleanup.Item[] Selected()
        {
            return list.CheckedItems.Cast<ListViewItem>().Select(row => (Cleanup.Item)row.Tag).ToArray();
        }
        void UpdateSelection()
        {
            var selected = Selected();
            bool idle = work == null;
            // Never discard a checked set by filtering it out or starting a new scan.
            bool canReview = idle && selected.Length == 0;
            category.Enabled = canReview && items.Count > 0;
            scan.Enabled = held.Enabled = scope.Enabled = canReview;
            disk.Enabled = canReview;
            system.Enabled = idle;
            locked.Visible = idle && selected.Length > 0;
            var batch = canReview ? BatchRows() : new ListViewItem[0];
            choose.Enabled = batch.Length > 0;
            choose.Visible = !restoring;
            choose.Text = batch.Length > 0 ? "큰 캐시 " + batch.Length + "개 선택 · " +
                SizeLabel(batch.Sum(r => ((Cleanup.Item)r.Tag).File.Length)) : "앱별 큰 캐시 선택";
            clear.Enabled = idle && selected.Length > 0;
            apply.Enabled = idle && Cleanup.SafeSelection(selected);
            erase.Visible = restoring;
            erase.Enabled = idle && restoring && Cleanup.SafeSelection(selected) && selected.All(engine.Eligible);
            total.Text = "전체 " + items.Count + "개  " + SizeLabel(items.Sum(i => i.File.Length)) +
                "    ·    현재 목록 " + list.Items.Count + "개    ·    선택 " + selected.Length + "개  " +
                SizeLabel(selected.Sum(i => i.File.Length));
        }

        async Task Review(bool fromHolding)
        {
            restoring = fromHolding;
            items.Clear();
            SetGroups();
            var range = (Cleanup.Scope)scope.SelectedItem;
            await Run("파일을 검사하고 있습니다…", async token => {
                var result = await Task.Run(() => engine.Scan(fromHolding, token, range));
                if (IsDisposed) return;
                token.ThrowIfCancellationRequested();
                items.AddRange(result.Items);
                var warnings = result.Warnings.Distinct().ToArray();
                progress.Text = (fromHolding ? "보관함" : "정리 후보") + "  ·  " + items.Select(i => i.Group.App).Distinct().Count() +
                    "개 앱  ·  " + items.Count + "개 파일  ·  건너뜀 " + result.Skipped + "개" +
                    (result.Limited ? "  ·  일부만 표시합니다. 앱별로 검사하세요." : "") +
                    (warnings.Length == 0 ? "" : "\r\n" + String.Join("  ·  ", warnings.Take(4)) +
                    (warnings.Length > 4 ? "  외 " + (warnings.Length-4) + "건" : ""));
                if (fromHolding && items.Any(item => !engine.Eligible(item)))
                    progress.Text += "\r\n미완료 다운로드와 이 창의 보관 이력을 확인할 수 없는 파일은 복원 전용입니다. 영구 삭제는 NTFS에서만 지원합니다.";
                SetGroups();
            });
        }

#if FILEPLY_STORE
        // Windows deletes the package's own folder together with the app.
        const string HoldingNote = "\r\n보관함에서도 디스크 공간을 사용합니다." +
            "\r\nFileply를 제거하거나 초기화하면 보관한 파일도 삭제됩니다. 필요한 파일은 먼저 복원하세요.";
#else
        const string HoldingNote = "\r\n보관함에서도 디스크 공간을 사용합니다.";
#endif

        async Task Transfer()
        {
            var selected = Selected();
            if (!Cleanup.SafeSelection(selected) || work != null || selected.Any(i => i.Held != restoring)) return;
            string question = selected.Length + "개 파일 (" + SizeLabel(selected.Sum(item => item.File.Length)) + ")" +
                (restoring ? "을 원래 위치로 복원할까요?" : "을 Fileply 보관함으로 옮길까요?") +
                "\r\n\r\n" + String.Join("\r\n", selected.Take(3).Select(item => item.Original)) +
                (selected.Length > 3 ? "\r\n외 " + (selected.Length-3) + "개" : "") +
                "\r\n\r\n사용 중이거나 변경된 파일, 같은 이름의 파일이 있는 경우는 건너뜁니다." +
                (restoring ? "" : HoldingNote);
            if (MessageBox.Show(this, question, Text, MessageBoxButtons.YesNo, MessageBoxIcon.Warning,
                MessageBoxDefaultButton.Button2) != DialogResult.Yes) return;
            var downloads = selected.Where(item => item.Group.Kind == Cleanup.Area.Downloads).ToArray();
            bool confirmed = false;
            if (!restoring && downloads.Length > 0)
            {
                string caution = "미완료 다운로드 " + downloads.Length + "개 (" + SizeLabel(downloads.Sum(item => item.File.Length)) +
                    ")를 보관하면 이어받기가 중단될 수 있습니다.\r\n" +
                    "이 파일은 Fileply에서 영구 삭제할 수 없습니다. 보관함으로 옮길까요?\r\n\r\n" +
                    String.Join("\r\n", downloads.Take(3).Select(item => item.Original)) +
                    (downloads.Length > 3 ? "\r\n외 " + (downloads.Length - 3) + "개" : "");
                if (MessageBox.Show(this, caution, "미완료 다운로드 추가 확인", MessageBoxButtons.YesNo, MessageBoxIcon.Warning,
                    MessageBoxDefaultButton.Button2) != DialogResult.Yes) return;
                confirmed = true;
            }
            await Run("선택한 파일을 처리하고 있습니다…", async token => {
                var moved = await Task.Run(() => engine.Transfer(selected, token, confirmed));
                if (IsDisposed) return;
                var done = new HashSet<Cleanup.Item>(moved);
                items.RemoveAll(done.Contains);
                progress.Text = (token.IsCancellationRequested ? "중지됨  ·  " : "") +
                    (restoring ? "복원 " : "보관 ") + moved.Count + "개  ·  " + SizeLabel(moved.Sum(i => i.File.Length)) +
                    "  ·  미처리 " + (selected.Length-moved.Count) + "개";
                if (restoring && selected.Length != moved.Count)
                    progress.Text += "\r\n원래 폴더가 없어졌거나 같은 이름의 파일이 있으면 ‘보관함 열기’에서 다른 위치로 복사하세요." +
                        "\r\n복사한 파일 이름 끝의 .fphold를 지우면 원래 이름으로 사용할 수 있습니다.";
                if (!restoring && moved.Count > 0)
                    progress.Text += "\r\n‘보관 파일 검사’에서 다시 선택해 복원하거나, 이 창에서 보관한 파일의 영구 삭제 가능 여부를 확인하세요.";
                SetGroups();
            });
        }

        string ConfirmErase(Cleanup.Item[] selected)
        {
            using (var dialog = new Form {
                Text = "영구 삭제 확인", Font = Font, AutoScaleMode = AutoScaleMode.Dpi,
                FormBorderStyle = FormBorderStyle.FixedDialog, MinimizeBox = false, MaximizeBox = false,
                StartPosition = FormStartPosition.CenterParent, ShowInTaskbar = false, AutoSize = true,
                AutoSizeMode = AutoSizeMode.GrowAndShrink
            })
            {
                var layout = new FlowLayoutPanel {
                    FlowDirection = FlowDirection.TopDown, WrapContents = false, Padding = new Padding(16),
                    AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink
                };
                long bytes = selected.Sum(i => i.File.Length);
                layout.Controls.Add(new Label {
                    AutoSize = true, ForeColor = Color.Firebrick,
                    Text = selected.Length.ToString("N0") + "개 파일 (" + SizeLabel(bytes) + " · " + bytes.ToString("N0") +
                        "바이트)을 영구 삭제합니다.\r\n휴지통을 거치지 않으며 삭제 후에는 복구할 수 없습니다."
                });
                var files = new ListBox {
                    Width = 575, Height = 175, HorizontalScrollbar = true, SelectionMode = SelectionMode.None,
                    AccessibleName = "영구 삭제할 보관 파일의 크기와 경로"
                };
                foreach (var item in selected) files.Items.Add(SizeLabel(item.File.Length) + "    " + item.Path);
                layout.Controls.Add(files);
                layout.Controls.Add(new Label { AutoSize = true, Text = "계속하려면 아래에 ‘삭제’를 정확히 입력하고 영구 삭제 버튼을 누르세요." });
                var input = new TextBox { Width = 230, AccessibleName = "확인 문구 삭제" };
                var cancel = new Button { AutoSize = true, Text = "취소", DialogResult = DialogResult.Cancel };
                var confirm = new Button {
                    AutoSize = true, Text = "영구 삭제", ForeColor = Color.Firebrick, DialogResult = DialogResult.OK, Enabled = false
                };
                input.TextChanged += delegate { confirm.Enabled = Cleanup.Confirmed(input.Text); };
                layout.Controls.Add(input);
                layout.Controls.Add(Row(cancel, confirm));
                dialog.Controls.Add(layout);
                dialog.CancelButton = cancel;
                dialog.AcceptButton = cancel;
                dialog.ActiveControl = input;
                return dialog.ShowDialog(this) == DialogResult.OK ? input.Text : null;
            }
        }

        async Task Erase()
        {
            var selected = Selected();
            if (work != null || !restoring || !Cleanup.SafeSelection(selected) || !selected.All(engine.Eligible)) return;
            string text = ConfirmErase(selected);
            if (!Cleanup.Confirmed(text) || IsDisposed) return;
            await Run("선택한 보관 파일을 다시 확인하고 영구 삭제하고 있습니다…", async token => {
                var erased = await Task.Run(() => engine.EraseSelected(selected, text, token));
                if (IsDisposed) return;
                var done = new HashSet<Cleanup.Item>(erased);
                items.RemoveAll(done.Contains);
                progress.Text = (token.IsCancellationRequested ? "중지됨  ·  " : "") + "영구 삭제 " + erased.Count +
                    "개  ·  " + SizeLabel(erased.Sum(i => i.File.Length)) + "  ·  미처리 " + (selected.Length-erased.Count) + "개";
                if (selected.Length != erased.Count)
                    progress.Text += "\r\n사용 중이거나 변경된 파일과 안전하게 확인할 수 없는 파일은 삭제하지 않습니다. 보관 파일을 다시 검사하세요.";
                SetGroups();
            });
        }

        async Task Run(string status, Func<CancellationToken, Task> action)
        {
            using (var job = new CancellationTokenSource())
            {
                work = job;
                reveal.Enabled = revealRoaming.Enabled = list.Enabled = false;
                stop.Enabled = true;
                progress.Text = status;
                UpdateSelection();
                try { await action(job.Token); }
                catch (OperationCanceledException) { if (!IsDisposed) progress.Text = "검사를 중지했습니다."; }
                catch (Exception) { if (!IsDisposed) progress.Text = "작업을 완료하지 못했습니다. 다시 검사하세요."; }
                finally
                {
                    work = null;
                    if (!IsDisposed)
                    {
                        reveal.Enabled = revealRoaming.Enabled = list.Enabled = true;
                        stop.Enabled = false;
                        UpdateSelection();
                    }
                    else engine.Dispose();
                }
            }
        }
    }
}
