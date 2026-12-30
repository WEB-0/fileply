import AppKit
import ApplicationServices
import ServiceManagement

@main @MainActor final class Fileply: NSObject, NSApplicationDelegate {
  private var windows = [UUID: Workspace]()
  private var opened = false
  private var loginLaunch = false
  private var guide: Guide?
  private lazy var cleanupWindow = CleanupWindow()
  private let shortcut = Shortcut()
  private var indicator: NSStatusItem!
  private let status = NSMenuItem(title: "Fileply", action: nil, keyEquivalent: "")
  private let enabled = NSMenuItem(
    title: "Finder에서 / 사용", action: #selector(toggle), keyEquivalent: "")
  private let login = NSMenuItem(
    title: "로그인 시 실행", action: #selector(toggleLogin), keyEquivalent: "")
  private lazy var webUpdates = WebUpdates()
  private let webStatus = NSMenuItem(title: "작업 화면", action: nil, keyEquivalent: "")
  private let checkItem = NSMenuItem(
    title: "작업 화면 업데이트 확인", action: #selector(checkWeb), keyEquivalent: "")
  private lazy var appUpdates = NativeUpdates()
  private let appStatus = NSMenuItem(title: "앱 업데이트", action: nil, keyEquivalent: "")
  private let appCheck = NSMenuItem(
    title: "앱 업데이트 확인", action: #selector(checkApp), keyEquivalent: "")
  private let appAutomatic = NSMenuItem(
    title: "앱 자동 업데이트", action: #selector(toggleUpdates), keyEquivalent: "")
  private var applying = false
  private var verifiedSnapshot: WebSnapshot?
  private let verification = ["--verify", "--verify-update"].contains(CommandLine.arguments.dropFirst().first ?? "")
  private var paused: Bool {
    get { UserDefaults.standard.bool(forKey: "slashPaused") }
    set { UserDefaults.standard.set(newValue, forKey: "slashPaused") }
  }

  static func main() {
    if CommandLine.arguments.dropFirst().first == "--self-test" {
      precondition(Site.isCleanerPage(URL(string: "fileply://workspace/index.html?lang=ko#/cleaner")))
      precondition(!Site.isCleanerPage(Site.start))
      precondition(!Site.isCleanerPage(URL(string: "https://workspace/index.html#/cleaner")))
      precondition(!Site.isCleanerPage(URL(string: "fileply://workspace/index.html#/cleaner?path=/")))
      precondition(FinderSelection.matches(44, []))
      for flag: CGEventFlags in [
        .maskAlternate, .maskShift, .maskCommand, .maskControl, .maskSecondaryFn,
      ] {
        precondition(!FinderSelection.matches(44, flag))
      }
      for code: Int64 in 0...127 where code != 44 {
        precondition(!FinderSelection.matches(code, []))
      }
      for role in [
        "AXTextField", "AXTextArea", "AXComboBox", "AXMenuItem", "AXButton", "AXWebArea",
      ] {
        precondition(!FinderSelection.allowed(role, nil, false))
      }
      precondition(!FinderSelection.allowed("AXGroup", "AXSearchField", false))
      precondition(!FinderSelection.allowed("AXOutline", nil, true))
      precondition(!FinderSelection.allowed(nil, nil, false))
      precondition(FinderSelection.allowed("AXOutline", nil, false))
      precondition(SlashBinding.from(Data(#"{"shortcut":"shift-slash"}"#.utf8)) == .shifted)
      precondition(SlashBinding.from(Data(#"{"shortcut":"slash"}"#.utf8)) == .slash)
      precondition(SlashBinding.from(Data(#"{"shortcut":"shift-slash","cmd":"open"}"#.utf8)) == .slash)
      precondition(FinderSelection.matches(44, .maskShift, binding: .shifted))
      precondition(!FinderSelection.matches(44, [], binding: .shifted))
      precondition(!FinderSelection.matches(44, [.maskShift, .maskCommand], binding: .shifted))
      for trusted in [false, true] {
        for paused in [false, true] {
          for seen in [false, true] {
            for reminder in [false, true] {
              for prior in [0, 219, 220] {
                let show = PermissionGuide.needed(trusted: trusted, paused: paused, seen: seen,
                  lastTrustedBuild: prior, alreadyReminded: reminder, build: 220)
                precondition(show == (!trusted && !paused && !reminder && (!seen || prior == 219)))
              }
            }
          }
        }
      }
      precondition((try? NativeRelease.shouldDownload(221, after: 220, automatic: true)) == true)
      precondition((try? NativeRelease.shouldDownload(220, after: 220, automatic: true)) == false)
      precondition((try? NativeRelease.shouldDownload(220, after: 221, automatic: true)) == nil)
      precondition((try? NativeRelease.shouldDownload(221, after: 220, automatic: false)) == nil)
      print("Slash, signed settings, app version checks, permission reminders and editing filters passed")
      return
    }
    let args = CommandLine.arguments
    if args.count >= 2 && args[1] == "--verify-app-update" {
      guard args.count == 4 else { exit(2) }
      do {
        try NativeInstaller.test(URL(fileURLWithPath: args[2]), URL(fileURLWithPath: args[3]))
        return
      } catch {
        print("App package verification failed:", error)
        exit(1)
      }
    }
    var fixture: WebSnapshot?
    if args.count >= 2 && ["--verify-update", "--verify-update-rollback"].contains(args[1]) {
      do {
        fixture = try UpdateChecks.verify(args)
        if args[1] == "--verify-update-rollback" || args.count == 3 { return }
      } catch {
        print("Snapshot verification failed:", error)
        exit(1)
      }
    }
    let app = NSApplication.shared
    let delegate = Fileply()
    delegate.verifiedSnapshot = fixture
    app.delegate = delegate
    app.setActivationPolicy(delegate.verification ? .accessory : .regular)
    withExtendedLifetime(delegate) { app.run() }
  }

  func applicationWillFinishLaunching(_ notification: Notification) {
    guard !verification else { return }
    loginLaunch =
      NSAppleEventManager.shared().currentAppleEvent?
      .paramDescriptor(forKeyword: AEKeyword(keyAEPropData))?.enumCodeValue
      == keyAELaunchedAsLogInItem
  }

  func applicationDidFinishLaunching(_ notification: Notification) {
    if verification {
      guard CommandLine.arguments.count > 2 else { exit(2) }
      DispatchQueue.main.asyncAfter(deadline: .now() + 20) {
        print("Verification timeout")
        exit(1)
      }
      let offset = verifiedSnapshot == nil ? 2 : 3
      present(CommandLine.arguments.dropFirst(offset).map { URL(fileURLWithPath: $0) })
      return
    }
    let bindingAsset = "assets/desktop-settings.json"
    let builtIn = Bundle.main.resourceURL?.appendingPathComponent("site/" + bindingAsset)
    shortcut.binding = SlashBinding.from(webUpdates.current?.files[bindingAsset]
      ?? builtIn.flatMap { try? WebCache.read($0, limit: 128) })
    enabled.title = "Finder에서 \(shortcut.binding.label) 사용"
    menus()
    appUpdates.changed = { [weak self] text, checking, automatic in
      self?.appStatus.title = text
      self?.appCheck.isEnabled = !checking
      self?.appAutomatic.state = automatic ? .on : .off
    }
    appUpdates.start()
    webUpdates.changed = { [weak self] text, checking in
      self?.webStatus.title = text
      self?.checkItem.isEnabled = !checking
    }
    webUpdates.start()
    shortcut.onSelection = { [weak self] selection in
      guard let self else { return }
      switch selection {
      case .success(let urls):
        if !urls.isEmpty { self.present(urls) }
      case .failure(FinderSelection.Problem.denied):
        self.automationHelp()
      case .failure:
        self.warning(
          "Finder에서 선택한 파일을 불러오지 못했어요.",
          "파일을 다시 선택하거나 우클릭한 뒤 ‘다음으로 열기 → Fileply’를 선택하세요.")
      }
    }
    update()
    Timer.scheduledTimer(withTimeInterval: 2.5, repeats: true) { [weak self] _ in
      MainActor.assumeIsolated { self?.update() }
    }.tolerance = 0.5
    if !opened && !loginLaunch {
      newWorkspace()
      showGuideIfNeeded()
    }
  }

  private func menus() {
    let bar = NSMenu()
    func menu(_ title: String, _ items: [(String, Selector, String)]) {
      let sub = NSMenu(title: title)
      for (label, selector, key) in items {
        sub.addItem(withTitle: label, action: selector, keyEquivalent: key)
      }
      bar.addItem(withTitle: title, action: nil, keyEquivalent: "").submenu = sub
    }
    menu(
      "Fileply",
      [
        ("단축키 설정…", #selector(showGuide), ","),
        ("Fileply 가리기", #selector(NSApplication.hide(_:)), "h"),
        ("Fileply 종료", #selector(NSApplication.terminate(_:)), "q"),
      ])
    menu(
      "파일",
      [
        ("새 작업창", #selector(newWorkspace), "n"),
        ("저장 공간 정리 (베타)…", #selector(showCleanup), ""),
        ("창 닫기", #selector(NSWindow.performClose(_:)), "w"),
      ])
    menu(
      "편집",
      [
        ("실행 취소", NSSelectorFromString("undo:"), "z"),
        ("다시 실행", NSSelectorFromString("redo:"), "Z"),
        ("오려두기", NSSelectorFromString("cut:"), "x"), ("복사하기", NSSelectorFromString("copy:"), "c"),
        ("붙여넣기", NSSelectorFromString("paste:"), "v"),
        ("전체 선택", NSSelectorFromString("selectAll:"), "a"),
      ])
    NSApp.mainMenu = bar

    indicator = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    let tray = NSMenu()
    let create = NSMenuItem(title: "새 작업창", action: #selector(newWorkspace), keyEquivalent: "")
    let cleanup = NSMenuItem(title: "저장 공간 정리 (베타)…", action: #selector(showCleanup), keyEquivalent: "")
    let settings = NSMenuItem(title: "단축키 설정…", action: #selector(showGuide), keyEquivalent: "")
    let quit = NSMenuItem(title: "Fileply 종료", action: #selector(quitApp), keyEquivalent: "")
    tray.autoenablesItems = false
    status.isEnabled = false
    webStatus.isEnabled = false
    appStatus.isEnabled = false
    for item in [
      status, .separator(), create, cleanup, enabled, settings, login, .separator(),
      webStatus, checkItem, .separator(), appStatus, appCheck, appAutomatic, .separator(), quit,
    ] {
      item.target = self
      tray.addItem(item)
    }
    indicator.menu = tray
    indicator.button?.title = "/"
    indicator.button?.font = NSFont.monospacedSystemFont(ofSize: 17, weight: .bold)
  }

  @objc private func showCleanup() {
    guard !applying && !verification else { return }
    cleanupWindow.present()
  }

  @objc private func checkApp() { appUpdates.check(manual: true) }
  @objc private func toggleUpdates() { appUpdates.toggle() }

  // Only a normal quit installs a verified release. Never force a restart or
  // close work in response to a timer. A crash during download is a no-op.
  func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
    guard !verification, let package = appUpdates.pending else { return .terminateNow }
    guard !applying else { return .terminateLater }
    if !windows.isEmpty {
      let alert = NSAlert()
      alert.messageText = "작업창을 닫고 앱을 업데이트할까요?"
      alert.informativeText = "저장하지 않은 작업은 사라집니다. 먼저 저장하려면 ‘계속 작업’을 선택하세요."
      alert.addButton(withTitle: "계속 작업")
      alert.addButton(withTitle: "종료하고 업데이트")
      guard alert.runModal() == .alertSecondButtonReturn else { return .terminateCancel }
    }
    applying = true
    appUpdates.stop()
    shortcut.stop()
    appStatus.title = "앱 업데이트 적용 중…"
    indicator.menu?.items.forEach { $0.isEnabled = false }
    // macOS waits for the reply. No login agent, shell script or elevated helper.
    Task {
      let result = await Task.detached(priority: .userInitiated) { () -> NativeRelease.Failure? in
        do { try NativeInstaller.install(package); return nil }
        catch { return error as? NativeRelease.Failure ?? .unavailable }
      }.value
      if let result {
        UserDefaults.standard.set(Int(package.release.revision), forKey: "appUpdateFailedBuild")
        if result == .recovery {
          self.warning("Fileply를 확인해 주세요.",
            "앱을 자동으로 복구할 수 없어요. 작업 파일은 바뀌지 않았습니다. fileply.kr에서 앱을 다시 받아 주세요.")
        }
      } else {
        UserDefaults.standard.removeObject(forKey: "appUpdateFailedBuild")
      }
      sender.reply(toApplicationShouldTerminate: true)
    }
    return .terminateLater
  }

  @objc private func checkWeb() { webUpdates.check() }
  @objc private func quitApp() { NSApp.terminate(nil) }
  func applicationWillTerminate(_ notification: Notification) { shortcut.stop() }
  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
    if !hasVisibleWindows && !verification && !applying {
      newWorkspace()
      showGuideIfNeeded()
    }
    return true
  }
  func application(_ application: NSApplication, open urls: [URL]) {
    if !verification { present(urls) }
  }

  private func update() {
    guard !applying else { return }
    let trusted = AXIsProcessTrusted()
    let prefs = UserDefaults.standard
    if trusted && prefs.integer(forKey: "trustedAppBuild") != Int(NativeRelease.build) {
      prefs.set(Int(NativeRelease.build), forKey: "trustedAppBuild")
      prefs.set(true, forKey: "introSeen")
    }
    let pid = NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.finder")
      .first?.processIdentifier
    shortcut.update(!paused && trusted ? pid : nil)
    let label =
      paused
      ? "일시 정지됨"
      : !trusted ? "손쉬운 사용 허용 필요" : shortcut.active ? "Finder에서 \(shortcut.binding.label) 사용 중" : "Finder 연결 대기 중"
    status.title = "Fileply  ·  " + label + (!trusted && !paused ? "…" : "")
    status.isEnabled = !trusted && !paused
    status.action = status.isEnabled ? #selector(showGuide) : nil
    indicator.button?.toolTip = status.title
    indicator.button?.appearsDisabled = !shortcut.active
    enabled.state = paused ? .off : .on
    login.state = SMAppService.mainApp.status == .enabled ? .on : .off
    guide?.refresh(label, active: shortcut.active, paused: paused, trusted: trusted)
  }

  @objc private func toggle() {
    paused.toggle()
    update()
    if !paused && !AXIsProcessTrusted() { showGuide() }
  }
  @objc private func toggleLogin() {
    do {
      switch SMAppService.mainApp.status {
      case .enabled: try SMAppService.mainApp.unregister()
      case .requiresApproval: SMAppService.openSystemSettingsLoginItems()
      default:
        try SMAppService.mainApp.register()
        if SMAppService.mainApp.status == .requiresApproval {
          SMAppService.openSystemSettingsLoginItems()
        }
      }
    } catch { NSAlert(error: error).runModal() }
    update()
  }
  private func showGuideIfNeeded() {
    let prefs = UserDefaults.standard
    let build = Int(NativeRelease.build)
    let prior = prefs.integer(forKey: "trustedAppBuild")
    guard PermissionGuide.needed(trusted: AXIsProcessTrusted(), paused: paused,
      seen: prefs.bool(forKey: "introSeen"), lastTrustedBuild: prior,
      alreadyReminded: prefs.integer(forKey: "guideShownBuild") == build, build: build) else { return }
    prefs.set(true, forKey: "introSeen")
    prefs.set(build, forKey: "guideShownBuild")
    displayGuide(needsRenewal: prior > 0)
  }

  @objc private func showGuide() {
    displayGuide(needsRenewal: UserDefaults.standard.integer(forKey: "trustedAppBuild") > 0
        && !AXIsProcessTrusted())
  }

  private func displayGuide(needsRenewal: Bool) {
    if guide?.window.isVisible != true {
      guide = Guide(key: shortcut.binding.label, needsRenewal: needsRenewal) { [weak self] in
        guard let self else { return }
        if self.paused { self.paused = false }
        self.update()
        if !AXIsProcessTrusted() {
          let options =
            [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
          _ = AXIsProcessTrustedWithOptions(options)
          self.settings("Accessibility")
        } else {
          self.guide?.window.close()
        }
      }
    }
    update()
    guide?.window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
  }

  private func settings(_ section: String) {
    NSWorkspace.shared.open(
      URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_" + section)!)
  }
  private func automationHelp() {
    let alert = NSAlert()
    alert.messageText = "Finder의 파일 선택을 읽을 수 없어요."
    alert.informativeText =
      "‘시스템 설정 → 개인정보 보호 및 보안 → 자동화’에서 Fileply 아래 Finder를 켜세요. 허용하지 않으려면 파일을 우클릭하고 ‘다음으로 열기 → Fileply’를 선택하세요."
    alert.addButton(withTitle: "자동화 설정 열기")
    alert.addButton(withTitle: "닫기")
    NSApp.activate(ignoringOtherApps: true)
    if alert.runModal() == .alertFirstButtonReturn { settings("Automation") }
  }
  private func warning(_ title: String, _ text: String) {
    let alert = NSAlert()
    alert.messageText = title
    alert.informativeText = text
    NSApp.activate(ignoringOtherApps: true)
    alert.runModal()
  }

  @objc private func newWorkspace() { present([]) }
  private func present(_ urls: [URL]) {
    guard !applying else { return }
    opened = true
    guard
      urls.allSatisfy({ url in
        url.isFileURL && (url.host == nil || url.host == "" || url.host == "localhost")
          && (try? url.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile) == true
          && FileManager.default.isReadableFile(atPath: url.path)
      })
    else {
      if verification {
        print("Invalid selection")
        exit(2)
      }
      warning(
        "열 수 있는 파일만 골라 주세요.",
        "폴더나 읽을 수 없는 항목이 포함되어 있어요. 파일을 다시 선택하거나 Fileply 창에 끌어 놓으세요.")
      return
    }
    let id = UUID()
    let snapshot = verification ? verifiedSnapshot : webUpdates.current
    let workspace = Workspace(urls, snapshot: snapshot, testing: verification) { [weak self] in
      self?.windows[id] = nil
    }
    workspace.requestCleanup = { [weak self] in self?.showCleanup() }
    windows[id] = workspace
    workspace.present()
  }
}
