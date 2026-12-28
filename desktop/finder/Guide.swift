import AppKit

enum PermissionGuide {
  // A skipped/denied prompt is respected. A previously working shortcut needs
  // a single reminder only if macOS no longer recognizes the updated app.
  static func needed(trusted: Bool, paused: Bool, seen: Bool,
    lastTrustedBuild: Int, alreadyReminded: Bool, build: Int) -> Bool
  {
    !trusted && !paused && !alreadyReminded &&
      (!seen || (lastTrustedBuild > 0 && lastTrustedBuild < build))
  }
}

@MainActor final class Guide: NSObject {
  let window = NSWindow(
    contentRect: NSRect(x: 0, y: 0, width: 468, height: 400),
    styleMask: [.titled, .closable], backing: .buffered, defer: false)
  private var permissionSteps = [NSTextField]()
  private let status = NSTextField(labelWithString: "")
  private let primary = NSButton(title: "손쉬운 사용 열기", target: nil, action: nil)
  private let dismiss = NSButton(title: "나중에", target: nil, action: nil)
  private let action: () -> Void

  init(key: String, needsRenewal: Bool, _ action: @escaping () -> Void) {
    self.action = action
    super.init()
    window.title = "Fileply"
    window.isReleasedWhenClosed = false
    window.center()
    let stack = NSStackView()
    stack.orientation = .vertical
    stack.alignment = .leading
    stack.spacing = 14
    stack.edgeInsets = NSEdgeInsets(top: 22, left: 26, bottom: 24, right: 26)
    func line(
      _ text: String, size: CGFloat = 14, color: NSColor = .labelColor,
      weight: NSFont.Weight = .regular, requiresPermission: Bool = false
    ) {
      let field = NSTextField(wrappingLabelWithString: text)
      field.preferredMaxLayoutWidth = 416
      field.font = .systemFont(ofSize: size, weight: weight)
      field.textColor = color
      field.widthAnchor.constraint(equalToConstant: 416).isActive = true
      if requiresPermission { permissionSteps.append(field) }
      stack.addArrangedSubview(field)
    }
    line(needsRenewal ? "단축키를 다시 켜 주세요" : "Finder에서 \(key) 키로 열기", size: 23, weight: .bold)
    line(needsRenewal
      ? "Mac이 Fileply의 손쉬운 사용 권한을 다시 확인해야 해요. 아래 버튼으로 설정을 열어 주세요."
      : "파일을 선택하고 \(key) 키를 누르면 작업창이 열립니다. 단축키를 쓰려면 손쉬운 사용 권한이 필요해요.", requiresPermission: true)
    status.font = .systemFont(ofSize: 13, weight: .semibold)
    stack.addArrangedSubview(status)
    line("‘손쉬운 사용 열기’를 누르고 Fileply를 켜세요. 목록에 없다면 + 를 눌러 응용 프로그램에서 추가하세요.", requiresPermission: true)
    line("Finder에서 파일을 선택하고 \(key) 키를 눌러 보세요. Finder 제어 요청이 나타날 때만 허용하세요.")
    if !NSRunningApplication.runningApplications(withBundleIdentifier: "kr.fileply.slash").isEmpty {
      line("단축키가 겹치면 실행 중인 Fileply Slash를 먼저 종료하세요.", color: .systemOrange)
    }
    line(
      "손쉬운 사용은 Mac 제어를 허용하는 권한입니다. Fileply는 Finder에서만 단축키를 확인하며 키 입력을 기록하지 않습니다. 권한 없이도 파일을 앱에 끌어 놓을 수 있습니다.",
      size: 13, color: .secondaryLabelColor)
    let buttons = NSStackView(views: [NSView(), dismiss, primary])
    for button in [dismiss, primary] {
      button.bezelStyle = .rounded
      button.controlSize = .large
      button.target = self
    }
    primary.action = #selector(choose)
    dismiss.action = #selector(close)
    dismiss.keyEquivalent = "\u{1b}"
    primary.keyEquivalent = "\r"
    stack.addArrangedSubview(buttons)
    buttons.widthAnchor.constraint(equalToConstant: 416).isActive = true
    let size = stack.fittingSize
    window.contentView = stack
    window.setContentSize(size)
    window.center()
  }
  @objc private func choose() { action() }
  @objc private func close() { window.close() }
  func refresh(_ text: String, active: Bool, paused: Bool, trusted: Bool) {
    for step in permissionSteps where step.isHidden != trusted { step.isHidden = trusted }
    status.stringValue = "●  " + text
    status.textColor = active ? .systemGreen : .secondaryLabelColor
    primary.title = !trusted ? "손쉬운 사용 열기" : paused ? "단축키 켜기" : "확인"
    dismiss.isHidden = active
  }
}
