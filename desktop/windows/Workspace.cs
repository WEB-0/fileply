using System;
using System.Collections.Generic;
using System.Drawing;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Fileply
{
    sealed class Workspace : Form
    {
        readonly WebView2 view = new WebView2 { Dock = DockStyle.Fill };
        readonly Bundle bundle;
        readonly string site;
        string[] pending;
        internal bool Delivered { get; private set; }
        internal bool Failed { get; private set; }
        readonly bool testing;

        // One top-level page per selection. Only this local document consumes
        // a batch. There is deliberately no host-callable API to request paths.
        internal const string Bootstrap = @"
(() => {
  if (window !== window.top || location.origin !== 'https://fileply.invalid' ||
      location.pathname !== '/index.html') return;
  Object.defineProperty(window, 'fileplyDesktop', { value: true });
  let consume, waiting;
  function deliver() {
    if (!consume || !waiting) return;
    const batch = waiting;
    waiting = null;
    consume(batch);
  }
  Object.defineProperty(window, 'launchQueue', { value: {
    setConsumer(fn) { consume = fn; deliver(); }
  }});
  chrome.webview.addEventListener('message', event => {
    if (event.data?.type !== 'Fileply.selection') return;
    event.stopImmediatePropagation?.();
    const files = Array.from(event.additionalObjects || []);
    // Trigger the normal all-or-none error UI if a handle was lost.
    waiting = { files: files.length === event.data.count ? files : [{kind:'invalid'}] };
    deliver();
  });
})();";

        // Set the architecture-specific loader path before any other WebView2 API.
        internal static bool Configure(Bundle bundle, bool testing)
        {
            CoreWebView2Environment.SetLoaderDllFolderPath(bundle.Loader);
            try
            {
                string version = CoreWebView2Environment.GetAvailableBrowserVersionString();
                if (!String.IsNullOrEmpty(version) &&
                    CoreWebView2Environment.CompareBrowserVersions(version, "131.0.2903.40") >= 0) return true;
            }
            catch (WebView2RuntimeNotFoundException) { }
            if (!testing && MessageBox.Show(
                "Windows의 Microsoft Edge WebView2 런타임을 설치하거나 업데이트해 주세요.\n" +
                "완료하면 Fileply.exe를 다시 실행하세요.\n\nMicrosoft 공식 다운로드 페이지를 열까요?",
                "Fileply", MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes)
                Browser.Follow(Browser.Download);
            return false;
        }

        internal Workspace(Bundle bundle, string[] files, bool testing = false)
        {
            this.bundle = bundle;
            site = bundle.ActiveSite; // Pin even if a check finishes while WebView2 is starting.
            this.testing = testing;
            pending = files;
            Text = files.Length == 0 ? "Fileply" : "Fileply  ·  선택한 파일 " + files.Length + "개";
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            StartPosition = FormStartPosition.CenterScreen;
            MinimumSize = new Size(640, 480);
            Size = new Size(1120, 760);
            Controls.Add(view);
            Shown += Start;
        }

        async void Start(object sender, EventArgs e)
        {
            try
            {
                var env = await CoreWebView2Environment.CreateAsync(null, bundle.Profile);
                if (IsDisposed) return;
                await view.EnsureCoreWebView2Async(env);
                if (IsDisposed) return;
                var core = view.CoreWebView2;
                core.Settings.AreHostObjectsAllowed = false;
                core.Settings.IsWebMessageEnabled = true;
                core.SetVirtualHostNameToFolderMapping(Browser.Host, site, CoreWebView2HostResourceAccessKind.Deny);
                core.NavigationStarting += (_, a) => {
                    if (Browser.WorkspaceUrl(a.Uri)) return;
                    a.Cancel = true;
                    if (a.IsUserInitiated) OpenExternal(a.Uri);
                };
                core.NewWindowRequested += (_, a) => {
                    a.Handled = true;
                    if (a.IsUserInitiated) OpenExternal(a.Uri);
                };
                core.LaunchingExternalUriScheme += (_, a) => a.Cancel = true;
                core.NavigationCompleted += OnLoaded;
                if (testing)
                    await core.AddScriptToExecuteOnDocumentCreatedAsync(@"
                      window.testMessageCount = -1;
                      window.testError = false;
                      addEventListener('error', () => window.testError = true);
                      chrome.webview.addEventListener('message', e => {
                        if (e.data?.type !== 'Fileply.selection') return;
                        window.testMessageCount = e.additionalObjects?.length ?? -2;
                        const handles = Array.from(e.additionalObjects || []);
                        if (handles.some(h => h.kind !== 'file')) window.testRead = 31;
                        else Promise.all(handles.map(async h => await (await h.getFile()).text()))
                          .then(results => window.testRead = results.every(v => v === 'Fileply test') ? 1 : 32)
                          .catch(err => window.testRead = ({
                            NotAllowedError: 33, SecurityError: 34, NotFoundError: 35,
                            TypeError: 36, NotReadableError: 37, AbortError: 38
                          })[err.name] || 39);
                      });");
                await core.AddScriptToExecuteOnDocumentCreatedAsync(Bootstrap);
                if (!IsDisposed) core.Navigate(Browser.Home);
            }
            catch (Exception) { Error("작업창을 열 수 없어요. Microsoft Edge WebView2를 업데이트한 뒤 다시 실행하세요."); }
        }

        void OpenExternal(string url)
        {
            if (!IsDisposed && !testing) BeginInvoke((Action)(() => Browser.Follow(url)));
        }

        void OnLoaded(object sender, CoreWebView2NavigationCompletedEventArgs e)
        {
            if (IsDisposed || pending == null) return;
            var files = pending;
            pending = null;
            try
            {
                var core = view.CoreWebView2;
                if (!e.IsSuccess || !Browser.WorkspaceUrl(core.Source))
                    throw new InvalidOperationException("Could not open workspace.");
                if (files.Length > 0)
                {
                    var handles = new List<object>(files.Length);
                    foreach (var path in files)
                    {
                        // Only explicit OS selections, no directory or write capability.
                        handles.Add(core.Environment.CreateWebFileSystemFileHandle(path,
                            CoreWebView2FileSystemHandlePermission.ReadOnly));
                    }
                    if (!Browser.WorkspaceUrl(core.Source)) throw new InvalidOperationException();
                    core.PostWebMessageAsJson("{\"type\":\"Fileply.selection\",\"count\":" + files.Length + "}", handles);
                }
                Delivered = true;
            }
            catch (Exception) { Error("파일을 열 수 없어요. 파일 선택 버튼에서 직접 선택해 주세요."); }
        }

        void Error(string message)
        {
            Failed = true;
            if (IsDisposed || testing) return;
            BeginInvoke((Action)(() => {
                if (!IsDisposed) MessageBox.Show(this, message, "Fileply", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }));
        }

        internal async Task<int> CheckSelection()
        {
            if (!testing) throw new InvalidOperationException();
            // Only synthetic data is present. Report the failed step without
            // logging any paths or the contents of the document.
            var result = await view.CoreWebView2.ExecuteScriptAsync(@"(() => {
              if (!window.fileplyDesktop) return 21;
              if (window.testMessageCount === -1) return 22;
              const picker = document.querySelector('#home-files');
              if (!picker) return 22;
              const expected = [
                '교육지원청_안내 (여의도중-123 (정보)).HOX',
                '신청서(서식) [여의도중-124 (첨부)].odt',
                '교육지원청_수업 자료 (여의도중-125 (본문)).txt',
                ...picker.accept.split(',').filter(ext => ext.startsWith('.') && !['.hox','.odt','.txt'].includes(ext))
                  .map(ext => '교육지원청_형식 확인 (여의도중-126 (본문))' + ext.toUpperCase()),
              ];
              if (window.testMessageCount !== expected.length) return 23;
              if (window.testError) return 24;
              if (window.testRead >= 30) return window.testRead;
              if (document.querySelector('.toast.warn')) return 25;
              if (window.testRead !== 1) return 20;
              if (!document.querySelector('.start-row')) return 26;
              const names = Array.from(document.querySelectorAll('.start-row span'), i => i.textContent);
              if (names.join('|') !== expected.join('|')) return 27;
              return document.querySelector('.start-grid [data-tool]')?.dataset.tool === 'official-rename' ? 0 : 40;
            })()");
            int code;
            return Int32.TryParse(result, out code) ? code : 28;
        }
    }
}
