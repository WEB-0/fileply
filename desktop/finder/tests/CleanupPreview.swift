import AppKit

// Local-only host for the same cleanup window as Fileply. No hotkeys, update
// clients, workspace, login item or scan on launch. Never linked by build.sh.
@main @MainActor
final class CleanupPreview: NSObject, NSApplicationDelegate {
  private var cleaner: CleanupWindow?

  static func main() {
    let app = NSApplication.shared
    let delegate = CleanupPreview()
    app.delegate = delegate
    if CommandLine.arguments.dropFirst().first == "--layout-check" {
      let cleaner = CleanupWindow()
      withExtendedLifetime(cleaner) {
        guard let window = app.windows.first(where: { $0.title == "Fileply · 저장 공간 정리 (베타)" }),
          let content = window.contentView else { fatalError("Missing cleanup view") }
        content.layoutSubtreeIfNeeded()
        precondition(!window.isVisible && !content.hasAmbiguousLayout)
        print("Local cleanup preview ready. No scan started.")
      }
      return
    }
    app.setActivationPolicy(.regular)
    withExtendedLifetime(delegate) { app.run() }
  }

  func applicationDidFinishLaunching(_ notification: Notification) {
    let menu = NSMenu()
    let root = menu.addItem(withTitle: "Fileply", action: nil, keyEquivalent: "")
    let commands = NSMenu()
    commands.addItem(withTitle: "저장 공간 정리 종료", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    root.submenu = commands
    NSApp.mainMenu = menu
    cleaner = CleanupWindow()
    cleaner?.present()
  }

  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
}
