import AppKit
import WebKit

@main
@MainActor
final class Desktop: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate,
  WKDownloadDelegate
{
  private var window: NSWindow!
  private var web: WKWebView!
  private var status: NSTextField!
  private var current: Task<Void, Never>?
  private var cancelButton: NSButton!
  private let home = URL(string: "https://web-0.github.io/fileply/")!

  static func main() {
    let app = NSApplication.shared
    let delegate = Desktop()
    app.delegate = delegate
    app.setActivationPolicy(.regular)
    withExtendedLifetime(delegate) { app.run() }
  }

  private var checking: Bool { CommandLine.arguments.contains("--check-workspace") }
  func applicationDidFinishLaunching(_ notification: Notification) {
    if checking {
      print("Starting workspace check")
      fflush(stdout)
    }
    let main = NSMenu()
    let appMenu = NSMenu()
    appMenu.addItem(
      withTitle: tr("Fileply 종료", "Quit Fileply"), action: #selector(NSApplication.terminate(_:)),
      keyEquivalent: "q")
    let root = NSMenuItem()
    root.submenu = appMenu
    main.addItem(root)
    let edit = NSMenu(title: tr("편집", "Edit"))
    for (key, label, selector) in [
      ("x", tr("잘라내기", "Cut"), "cut:"), ("c", tr("복사", "Copy"), "copy:"),
      ("v", tr("붙이기", "Paste"), "paste:"), ("a", tr("전체 선택", "Select All"), "selectAll:"),
    ] {
      edit.addItem(withTitle: label, action: NSSelectorFromString(selector), keyEquivalent: key)
    }
    let editItem = NSMenuItem()
    editItem.submenu = edit
    main.addItem(editItem)
    NSApp.mainMenu = main
    window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 1200, height: 780),
      styleMask: [.titled, .resizable, .closable, .miniaturizable], backing: .buffered, defer: false
    )
    window.title = "Fileply"
    window.minSize = NSSize(width: 720, height: 500)
    window.isReleasedWhenClosed = false
    let host = window.contentView!
    let config = WKWebViewConfiguration()
    if checking {
      config.websiteDataStore = .nonPersistent()
      config.preferences.inactiveSchedulingPolicy = .none
      let source =
        "window.diagnostics=[];addEventListener('error', e=>diagnostics.push(e.message||e.target?.src||'resource'),true);addEventListener('unhandledrejection',e=>diagnostics.push(String(e.reason)))"
      config.userContentController.addUserScript(
        WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }
    web = WKWebView(frame: .zero, configuration: config)
    web.navigationDelegate = self
    web.uiDelegate = self
    let tools = NSPopUpButton(frame: .zero, pullsDown: true)
    tools.addItem(withTitle: tr("Mac에서 변환", "Convert on Mac"))
    for action in Action.allCases {
      let item = NSMenuItem(
        title: action.title + "…", action: #selector(run(_:)), keyEquivalent: "")
      item.target = self
      item.tag = action.rawValue
      tools.menu?.addItem(item)
    }
    tools.menu?.addItem(.separator())
    for action in [Action.jpeg, .png, .mp4] {
      let item = NSMenuItem(
        title: tr("폴더 자동 변환 · ", "Watch folder · ") + action.title + "…",
        action: #selector(watchFolder(_:)), keyEquivalent: "")
      item.target = self
      item.tag = action.rawValue
      tools.menu?.addItem(item)
    }
    let reload = NSButton(
      title: tr("작업 공간 열기", "Open workspace"), target: self, action: #selector(openHome))
    status = NSTextField(
      labelWithString: tr("Mac 변환 도구는 오프라인에서도 사용할 수 있어요.", "Mac conversion tools work offline."))
    status.lineBreakMode = .byTruncatingTail
    status.textColor = .secondaryLabelColor
    status.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
    cancelButton = NSButton(title: tr("중지", "Stop"), target: self, action: #selector(stop))
    cancelButton.isHidden = true
    let bar = NSStackView(views: [tools, status, cancelButton, reload])
    bar.spacing = 12
    for view in [bar, web!] {
      host.addSubview(view)
      view.translatesAutoresizingMaskIntoConstraints = false
    }
    NSLayoutConstraint.activate([
      bar.topAnchor.constraint(equalTo: host.topAnchor, constant: 8),
      bar.leftAnchor.constraint(equalTo: host.leftAnchor, constant: 12),
      bar.rightAnchor.constraint(equalTo: host.rightAnchor, constant: -12),
      web.topAnchor.constraint(equalTo: bar.bottomAnchor, constant: 8),
      web.leftAnchor.constraint(equalTo: host.leftAnchor),
      web.rightAnchor.constraint(equalTo: host.rightAnchor),
      web.bottomAnchor.constraint(equalTo: host.bottomAnchor),
    ])
    if CommandLine.arguments.contains("--check-workspace") {
      DispatchQueue.main.asyncAfter(deadline: .now() + 45) {
        print("Load timeout", self.web.url?.host ?? "-", self.web.estimatedProgress)
        exit(2)
      }
      window.alphaValue = 0
      window.orderBack(nil)
      openHome()
      return
    }
    window.center()
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
    openHome()
  }

  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
  @objc private func openHome() { web.load(URLRequest(url: home)) }
  @objc private func stop() { current?.cancel() }

  @objc private func watchFolder(_ sender: NSMenuItem) {
    guard current == nil, let action = Action(rawValue: sender.tag) else {
      NSSound.beep()
      return
    }
    func choose(_ prompt: String, _ message: String) -> URL? {
      let picker = NSOpenPanel()
      picker.canChooseFiles = false
      picker.canChooseDirectories = true
      picker.title = action.title
      picker.prompt = prompt
      picker.message = message
      return picker.runModal() == .OK ? picker.url : nil
    }
    guard
      let src = choose(
        tr("입력 폴더", "Input folder"),
        tr(
          "이 폴더 안의 기존 파일과 새로 추가하거나 수정한 파일을 변환합니다. 하위 폴더는 제외합니다.",
          "Convert existing, added and changed files at the top level of this folder.")),
      let dst = choose(
        tr("저장 폴더", "Output folder"),
        tr(
          "앱을 열어 둔 동안 5초마다 확인합니다. 중지는 상단에서 누르세요.",
          "Checks every 5 seconds while this app is open. Select Stop in the toolbar to finish."))
    else { return }
    cancelButton.isHidden = false
    current = Task {
      defer {
        current = nil
        cancelButton.isHidden = true
      }
      do {
        let watch = try FolderWatch(src, dst, action)
        while true {
          try Task.checkCancellation()
          let (saved, failed) = try await watch.scan()
          status.stringValue = tr(
            "폴더 확인 중 · 저장 \(saved)개 · 실패 \(failed)개",
            "Watching folder · Saved \(saved) · Failed \(failed)")
          try await Task.sleep(for: .seconds(5))
        }
      } catch {
        status.stringValue =
          Task.isCancelled ? tr("중지했어요.", "Stopped.") : error.localizedDescription
      }
    }
  }

  @objc private func run(_ sender: NSMenuItem) {
    guard current == nil, let action = Action(rawValue: sender.tag) else {
      NSSound.beep()
      return
    }
    let input = NSOpenPanel()
    input.allowedContentTypes = action.input
    input.allowsMultipleSelection = action == .merge
    input.title = action.title
    if action == .merge { input.message = tr("파일 이름순으로 합칩니다.", "Merge in filename order.") }
    guard input.runModal() == .OK else { return }
    let urls = input.urls.sorted {
      $0.lastPathComponent.localizedStandardCompare($1.lastPathComponent) == .orderedAscending
    }
    guard let first = urls.first else { return }
    let save = NSSavePanel()
    save.allowedContentTypes = [action.output]
    save.nameFieldStringValue =
      first.deletingPathExtension().lastPathComponent + "-Fileply."
      + (action.output.preferredFilenameExtension ?? "out")
    guard save.runModal() == .OK, let dst = save.url else { return }
    let fm = FileManager.default
    guard !fm.fileExists(atPath: dst.path) else {
      status.stringValue = tr(
        "기존 파일을 유지했어요. 새 이름으로 저장하세요.", "Existing file left intact. Choose a new name.")
      return
    }
    status.stringValue = action.title + "…"
    cancelButton.isHidden = false
    current = Task {
      defer {
        self.current = nil
        cancelButton.isHidden = true
      }
      do {
        let dir = try fm.url(
          for: .itemReplacementDirectory, in: .userDomainMask, appropriateFor: dst, create: true)
        defer { try? fm.removeItem(at: dir) }
        let tmp = dir.appendingPathComponent(dst.lastPathComponent)
        try await action.convert(urls, to: tmp)
        try Task.checkCancellation()
        try fm.moveItem(at: tmp, to: dst)
        status.stringValue = tr("저장 완료 · ", "Saved · ") + dst.lastPathComponent
        NSWorkspace.shared.activateFileViewerSelecting([dst])
      } catch {
        status.stringValue =
          Task.isCancelled ? tr("중지했어요.", "Stopped.") : error.localizedDescription
      }
    }
  }

  func webView(
    _ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    guard let url = navigationAction.request.url else {
      decisionHandler(.cancel)
      return
    }
    if checking {
      print("Requested", url.host ?? "-", url.path)
      fflush(stdout)
    }
    if navigationAction.shouldPerformDownload && ["blob", "data"].contains(url.scheme ?? "") {
      decisionHandler(.download)
    } else if url.scheme == "https", url.host == home.host, url.port == nil,
      url.path == "/fileply" || url.path.hasPrefix("/fileply/")
    {
      decisionHandler(.allow)
    } else if navigationAction.targetFrame?.isMainFrame == false
      && ["about", "blob", "data"].contains(url.scheme ?? "")
    {
      decisionHandler(.allow)
    } else {
      if navigationAction.navigationType == .linkActivated && url.scheme == "https" {
        NSWorkspace.shared.open(url)
      }
      decisionHandler(.cancel)
    }
  }
  func webView(
    _ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload
  ) { download.delegate = self }
  func download(
    _ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
    completionHandler: @escaping (URL?) -> Void
  ) {
    let panel = NSSavePanel()
    panel.nameFieldStringValue = (suggestedFilename as NSString).lastPathComponent
    panel.beginSheetModal(for: window) { response in
      completionHandler(response == .OK ? panel.url : nil)
    }
  }
  func webView(
    _ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
    initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void
  ) {
    let panel = NSOpenPanel()
    panel.allowsMultipleSelection = parameters.allowsMultipleSelection
    panel.canChooseDirectories = parameters.allowsDirectories
    panel.beginSheetModal(for: window) { response in
      completionHandler(response == .OK ? panel.urls : nil)
    }
  }
  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    guard CommandLine.arguments.contains("--check-workspace") else { return }
    checkPage(30)
  }
  private func checkPage(_ remaining: Int) {
    web.evaluateJavaScript("Boolean(document.querySelector('.studio-hero'))") { result, _ in
      if result as? Bool == true {
        print("Workspace ready")
        exit(0)
      }
      if remaining > 0 {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { self.checkPage(remaining - 1) }
      } else {
        self.web.evaluateJavaScript("[document.body.innerText.slice(0,140),window.diagnostics]") {
          result, _ in
          print(result ?? "not ready")
          exit(1)
        }
      }
    }
  }
  func webView(
    _ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
    withError error: Error
  ) {
    if checking {
      print(error)
      exit(3)
    }
    if (error as NSError).code == NSURLErrorCancelled { return }
    status.stringValue = tr(
      "연결을 확인하거나 왼쪽의 Mac 변환 도구를 사용하세요.", "Check connectivity or use Convert on Mac.")
  }
}
