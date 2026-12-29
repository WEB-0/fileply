import AppKit
import UniformTypeIdentifiers
import WebKit

// Only the signed web UI is served. A URL requested by JavaScript can never
// name a Finder selection, a parent directory, or a separate local resource.
@MainActor final class Site: NSObject, WKURLSchemeHandler {
  static let start = URL(string: "fileply://workspace/index.html")!
  static let cleanerLink = URL(string: "fileply://workspace/native/cleanup")!

  static func isCleanerPage(_ source: URL?) -> Bool {
    guard var parts = source.flatMap({ URLComponents(url: $0, resolvingAgainstBaseURL: false) }),
      parts.fragment == "/cleaner"
    else { return false }
    parts.fragment = nil
    parts.query = nil
    return parts.url == start
  }

  private let root = Bundle.main.resourceURL!.appendingPathComponent("site").resolvingSymlinksInPath()
  private let snapshot: WebSnapshot?

  init(_ snapshot: WebSnapshot?) {
    self.snapshot = snapshot
    super.init()
  }

  private func read(_ path: String) -> Data? {
    // Never mix revisions, even when one asset is missing or a check completes.
    if let snapshot {
      guard path.hasPrefix("/") else { return nil }
      return snapshot.files[String(path.dropFirst())]
    }
    let file = root.appendingPathComponent(path).standardizedFileURL.resolvingSymlinksInPath()
    guard file.path.hasPrefix(root.path + "/") else { return nil }
    return try? Data(contentsOf: file)
  }

  func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
    guard let url = task.request.url, url.host == Site.start.host else {
      task.didFailWithError(URLError(.badURL))
      return
    }
    let path = url.path.hasSuffix("/") || url.hasDirectoryPath ? url.path + "/index.html" : url.path
    let suffix = (path as NSString).pathExtension
    guard let data = read(path) else {
      task.didFailWithError(URLError(.fileDoesNotExist))
      return
    }
    let mime =
      [
        "js": "text/javascript", "mjs": "text/javascript", "css": "text/css", "svg": "image/svg+xml",
        "html": "text/html", "woff2": "font/woff2", "wasm": "application/wasm",
      ][suffix]
      ?? UTType(filenameExtension: suffix)?.preferredMIMEType
      ?? "application/octet-stream"
    let response = HTTPURLResponse(
      url: url, statusCode: 200, httpVersion: "HTTP/1.1",
      headerFields: ["Content-Type": mime, "Access-Control-Allow-Origin": "*",
        "Cache-Control": "no-store"])!
    task.didReceive(response)
    task.didReceive(data)
    task.didFinish()
  }
  func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

@MainActor
final class Workspace: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate,
  NSWindowDelegate
{
  let window: NSWindow
  let web: WKWebView
  let finished: () -> Void
  var requestCleanup: (() -> Void)?
  private var pending: [URL]
  private var accepting = false
  private var delivered = false
  private var closed = false
  private let count: Int
  private let testing: Bool
  private var downloads = Set<WKDownload>()

  init(_ urls: [URL], snapshot: WebSnapshot?, testing: Bool = false, finished: @escaping () -> Void) {
    self.finished = finished
    self.testing = testing
    count = urls.count
    pending = urls
    let config = WKWebViewConfiguration()
    config.setURLSchemeHandler(Site(snapshot), forURLScheme: "fileply")
    config.userContentController.addUserScript(
      WKUserScript(
        source: """
          if (location.protocol === 'fileply:' && location.host === 'workspace') {
            window.fileplyDesktop = true;
            window.fileplyCleanupWindow = true;
          }
          """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    if testing {
      config.websiteDataStore = .nonPersistent()
      config.preferences.inactiveSchedulingPolicy = .none
      config.userContentController.addUserScript(
        WKUserScript(
          source:
            "window.issues=[]; addEventListener('error',e=>issues.push(e.message||e.target?.src),true); addEventListener('unhandledrejection', e=>issues.push(String(e.reason)))",
          injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }
    web = WKWebView(frame: .zero, configuration: config)
    window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 1060, height: 675),
      styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false
    )
    super.init()
    window.title = count == 0 ? "Fileply" : "Fileply  ·  Finder에서 선택한 파일 \(count)개"
    window.minSize = NSSize(width: 640, height: 450)
    window.isReleasedWhenClosed = false
    window.contentView = web
    window.delegate = self
    web.uiDelegate = self
    web.navigationDelegate = self
  }

  func present() {
    window.center()
    if testing {
      window.alphaValue = 0
      window.orderBack(nil)
    } else {
      window.makeKeyAndOrderFront(nil)
      NSApp.activate(ignoringOtherApps: true)
    }
    web.load(URLRequest(url: Site.start))
  }

  func windowWillClose(_ notification: Notification) {
    closed = true
    pending.removeAll()
    web.stopLoading()
    finished()
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    guard webView.url == Site.start, !delivered else { return }
    activateInput(40)
  }

  // Feed the existing home input exactly once, via WebKit's file chooser.
  // File objects stay file-backed, including large movies. No path interpolation.
  private func activateInput(_ tries: Int) {
    guard !closed else { return }
    if tries == 0 {
      fail("Fileply 작업 화면을 준비하지 못했습니다.")
      return
    }
    web.evaluateJavaScript("!!document.querySelector('#home-files')") { ready, _ in
      guard ready as? Bool == true else {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { self.activateInput(tries - 1) }
        return
      }
      if self.pending.isEmpty {
        self.delivered = true
        return
      }
      self.accepting = true
      self.web.evaluateJavaScript("document.querySelector('#home-files').click()") { _, error in
        if let error { self.fail(error.localizedDescription) }
      }
      self.checkSelection(60)
    }
  }

  private func checkSelection(_ tries: Int) {
    guard !closed else { return }
    web.evaluateJavaScript("document.querySelectorAll('.start-row').length") { result, _ in
      if self.delivered, result as? Int == self.count {
        if self.testing {
          self.verifyFiles()
        }
        return
      }
      if tries == 0 {
        self.fail("선택한 파일을 불러올 수 없어요. 파일 선택을 눌러 다시 시도하세요.")
        return
      }
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { self.checkSelection(tries - 1) }
    }
  }

  // CLI checks use the actual File objects rather than UI labels. Read a short
  // sample of each file to catch missing WebKit read access as well as reordering.
  private func verifyFiles() {
    let inputs = CommandLine.arguments.suffix(count).map { URL(fileURLWithPath: $0) }
    let expected = inputs.map { file -> [String: Any] in
      let handle = try! FileHandle(forReadingFrom: file)
      defer { try? handle.close() }
      let header = (try? handle.read(upToCount: 32)) ?? Data()
      return ["name": file.lastPathComponent, "header": Array(header).map(Int.init)]
    }
    web.callAsyncJavaScript(
      """
          const {shelf} = await import('./js/core/shelf.js');
          if (!window.fileplyDesktop || document.querySelector('#desktop-install:not([hidden])')) return false;
          const files = shelf.selection;
          if (!document.querySelector('.start-choices button, .start-choices .tool-link')) return false;
          if (files.length !== expected.length) return false;
          for (let i = 0; i < files.length; i++) {
              if (files[i].name.normalize() !== expected[i].name.normalize()) return false;
              const header = new Uint8Array(await files[i].slice(0,32).arrayBuffer());
              if (header.toString() !== expected[i].header.toString()) return false;
          }
          return true;
      """, arguments: ["expected": expected], in: nil, in: .page
    ) { result in
      switch result {
      case .success(let ok) where ok as? Bool == true:
        print("Validated selection, order, file reads and suggested actions:", self.count)
        exit(0)
      default:
        print("Selection verification failed", result)
        exit(1)
      }
    }
  }
  private func fail(_ message: String) {
    guard !closed else { return }
    accepting = false
    pending.removeAll()
    if testing {
      web.evaluateJavaScript("[document.body.innerText.slice(0,120), window.issues]") { info, _ in
        print(message, info ?? "no details")
        exit(1)
      }
    } else {
      let alert = NSAlert()
      alert.messageText = message
      alert.beginSheetModal(for: window)
    }
  }

  func webView(
    _ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
    initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void
  ) {
    guard !testing, frame.isMainFrame, !closed else {
      completionHandler(false)
      return
    }
    let alert = NSAlert()
    alert.messageText = message
    alert.addButton(withTitle: "확인")
    alert.addButton(withTitle: "취소")
    alert.beginSheetModal(for: window) { completionHandler($0 == .alertFirstButtonReturn) }
  }

  func webView(
    _ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
    initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void
  ) {
    guard frame.isMainFrame, frame.request.url?.host == Site.start.host,
      frame.request.url?.scheme == Site.start.scheme
    else {
      completionHandler(nil)
      return
    }
    if accepting, webView.url == Site.start, !pending.isEmpty, parameters.allowsMultipleSelection {
      accepting = false
      delivered = true
      let files = pending
      pending.removeAll()
      completionHandler(files)
      return
    }
    if testing {
      completionHandler(nil)
      return
    }
    let panel = NSOpenPanel()
    panel.allowsMultipleSelection = parameters.allowsMultipleSelection
    panel.canChooseDirectories = parameters.allowsDirectories
    panel.beginSheetModal(for: window) { completionHandler($0 == .OK ? panel.urls : nil) }
  }

  func webView(
    _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    guard let url = action.request.url else {
      decisionHandler(.cancel)
      return
    }
    // The only native action is to present the review window. Never take
    // a path or trigger a scan from the web document.
    if url == Site.cleanerLink {
      decisionHandler(.cancel)
      if !testing, !closed, webView === web, action.sourceFrame.isMainFrame,
        action.targetFrame?.isMainFrame == true, action.navigationType == .linkActivated,
        Site.isCleanerPage(webView.url) {
        requestCleanup?()
      }
      return
    }
    if action.shouldPerformDownload && ["blob", "data"].contains(url.scheme ?? "") {
      decisionHandler(.download)
    } else if url.scheme == Site.start.scheme, url.host == Site.start.host {
      if action.targetFrame == nil, action.navigationType == .linkActivated,
        var parts = URLComponents(url: url, resolvingAgainstBaseURL: false)
      {
        // Open public help links in the browser without granting it access to the WebView.
        parts.scheme = "https"
        parts.host = "fileply.kr"
        if let help = parts.url { NSWorkspace.shared.open(help) }
        decisionHandler(.cancel)
      } else {
        decisionHandler(.allow)
      }
    } else if action.targetFrame?.isMainFrame == false
      && ["about", "blob", "data"].contains(url.scheme ?? "")
    {
      decisionHandler(.allow)
    } else {
      if action.navigationType == .linkActivated && url.scheme == "https" {
        NSWorkspace.shared.open(url)
      }
      decisionHandler(.cancel)
    }
  }
  func webView(
    _ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload
  ) {
    downloads.insert(download)
    download.delegate = self
  }
  func download(
    _ download: WKDownload, decideDestinationUsing response: URLResponse,
    suggestedFilename: String, completionHandler: @escaping (URL?) -> Void
  ) {
    let panel = NSSavePanel()
    panel.nameFieldStringValue = (suggestedFilename as NSString).lastPathComponent
    panel.beginSheetModal(for: window) { completionHandler($0 == .OK ? panel.url : nil) }
  }
  func downloadDidFinish(_ download: WKDownload) { downloads.remove(download) }
  func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
    downloads.remove(download)
    if (error as NSError).code != NSURLErrorCancelled { fail(error.localizedDescription) }
  }
}
