import AppKit

@MainActor final class Guide: NSObject {
  let window = NSWindow(
    contentRect: NSRect(x: 0, y: 0, width: 468, height: 400),
    styleMask: [.titled, .closable], backing: .buffered, defer: false)
  private let status = NSTextField(labelWithString: "")
  private let primary = NSButton(title: "손쉬운 사용 열기", target: nil, action: nil)
  private let dismiss = NSButton(title: "나중에", target: nil, action: nil)
  private let action: () -> Void

  init(_ action: @escaping () -> Void) {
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
      weight: NSFont.Weight = .regular
    ) {
      let field = NSTextField(wrappingLabelWithString: text)
      field.preferredMaxLayoutWidth = 416
      field.font = .systemFont(ofSize: size, weight: weight)
      field.textColor = color
      field.widthAnchor.constraint(equalToConstant: 416).isActive = true
      stack.addArrangedSubview(field)
    }
    line("Finder에서 / 키로 열기", size: 23, weight: .bold)
    line("파일을 선택하고 / 키를 누르면 Fileply 작업창이 열립니다. 단축키를 쓰려면 Mac의 손쉬운 사용 권한이 필요합니다.")
    status.font = .systemFont(ofSize: 13, weight: .semibold)
    stack.addArrangedSubview(status)
    line("1.  ‘손쉬운 사용 열기’를 누르고 Fileply를 켜세요.\n     목록에 없다면 + 를 눌러 응용 프로그램에서 추가하세요.")
    line("2.  Finder에서 파일을 선택하고 / 키를 눌러 보세요.\n     Finder 제어 요청이 나타나면 ‘허용’을 누르세요.")
    if !NSRunningApplication.runningApplications(withBundleIdentifier: "kr.fileply.slash").isEmpty {
      line("기존 Fileply Slash가 실행 중입니다. 단축키가 겹치지 않도록 기존 앱을 먼저 종료하세요.", color: .systemOrange)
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
    status.stringValue = "●  " + text
    status.textColor = active ? .systemGreen : .secondaryLabelColor
    primary.title = !trusted ? "손쉬운 사용 열기" : paused ? "단축키 켜기" : "확인"
    dismiss.isHidden = active
  }
}
