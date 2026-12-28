import AppKit
import ApplicationServices
import Carbon.HIToolbox

// The verified workspace may suggest one of two Finder-only bindings. It
// cannot specify a key code, modifier mask, script, command, target or URL.
enum SlashBinding {
  case slash, shifted

  var label: String { self == .shifted ? "Shift + /" : "/" }

  static func from(_ data: Data?) -> Self {
    guard let data, data.count <= 128, let value = String(data: data, encoding: .ascii),
      value.trimmingCharacters(in: .whitespacesAndNewlines) == #"{"shortcut":"shift-slash"}"#
    else { return .slash }
    return .shifted
  }

  func accepts(_ characters: String?) -> Bool {
    characters == "/" || (self == .shifted && characters == "?")
  }
}

enum FinderSelection {
  enum Problem: Error { case denied, unreadable }

  static func matches(_ code: Int64, _ flags: CGEventFlags, binding: SlashBinding = .slash) -> Bool {
    code == kVK_ANSI_Slash && flags.contains(.maskShift) == (binding == .shifted)
      && flags.intersection([
        .maskControl, .maskAlternate, .maskCommand, .maskSecondaryFn,
      ]).isEmpty
  }

  static func allowed(_ role: String?, _ subrole: String?, _ editable: Bool) -> Bool {
    guard let role, !editable else { return false }
    if let subrole,
      ["AXSearchField", "AXSecureTextField", "AXDialog", "AXSystemDialog"].contains(subrole)
    {
      return false
    }
    return [
      "AXOutline", "AXTable", "AXList", "AXBrowser", "AXScrollArea", "AXGroup", "AXLayoutArea",
      "AXCell", "AXRow", "AXImage", "AXIcon", "AXGrid", "AXWindow", "AXApplication",
      "AXUnknown", "AXSplitGroup", "AXColumn",
    ].contains(role)
  }

  private static func attribute(_ item: AXUIElement, _ name: String) -> CFTypeRef? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(item, name as CFString, &value) == .success else {
      return nil
    }
    return value
  }

  static func focus(_ pid: pid_t) -> AXUIElement? {
    guard let front = NSWorkspace.shared.frontmostApplication,
      front.processIdentifier == pid, front.bundleIdentifier == "com.apple.finder"
    else { return nil }
    let app = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(app, 0.04)
    guard let focus = attribute(app, kAXFocusedUIElementAttribute),
      CFGetTypeID(focus) == AXUIElementGetTypeID()
    else { return nil }
    let item = focus as! AXUIElement
    AXUIElementSetMessagingTimeout(item, 0.04)
    let role = attribute(item, kAXRoleAttribute) as? String
    guard
      allowed(
        role, attribute(item, kAXSubroleAttribute) as? String,
        attribute(item, "AXEditable") as? Bool == true)
    else { return nil }
    if ["AXList", "AXOutline", "AXTable", "AXGrid"].contains(role ?? "") {
      var count = 0
      for key in [kAXSelectedRowsAttribute, kAXSelectedChildrenAttribute] {
        if AXUIElementGetAttributeValueCount(item, key as CFString, &count) == .success {
          if count == 0 { return nil }
          break
        }
      }
    }
    return item
  }

  // Only follow the already selected entries, never enumerate a directory or
  // inspect a focused text field. Finder views expose different AX hierarchies.
  private static func fileURL(_ item: AXUIElement, depth: Int = 0) -> URL? {
    if let url = attribute(item, kAXURLAttribute) as? URL, url.isFileURL { return url }
    if let raw = attribute(item, kAXURLAttribute) as? String,
      let url = URL(string: raw), url.isFileURL
    {
      return url
    }
    if depth < 2, let cells = attribute(item, kAXChildrenAttribute) as? [AXUIElement] {
      for cell in cells.prefix(8) {
        if let url = fileURL(cell, depth: depth + 1) { return url }
      }
    }
    return nil
  }

  static func files(_ item: AXUIElement, _ pid: pid_t) throws -> [URL] {
    if ["AXList", "AXOutline", "AXTable", "AXGrid"].contains(
      attribute(item, kAXRoleAttribute) as? String ?? "")
    {
      for key in [kAXSelectedRowsAttribute, kAXSelectedChildrenAttribute] {
        guard let rows = attribute(item, key) as? [AXUIElement] else { continue }
        if rows.isEmpty { return [] }
        if rows.count > 128 { break }
        var urls = [URL]()
        for row in rows {
          guard let url = fileURL(row) else { break }
          urls.append(url)
        }
        if urls.count == rows.count, Set(urls).count == rows.count { return urls }
        break
      }
    }
    // Some Finder views do not provide AXURL. Ask Finder for the complete
    // selection with one fixed script. Never interpolate paths into script text.
    guard let current = focus(pid), CFEqual(current, item) else { return [] }
    guard
      let script = NSAppleScript(
        source: """
          with timeout of 30 seconds
            tell application id "com.apple.finder" to set chosen to (selection as alias list)
            set paths to {}
            repeat with theFile in chosen
              set end of paths to POSIX path of theFile
            end repeat
            return paths
          end timeout
          """)
    else { throw Problem.unreadable }
    var failure: NSDictionary?
    let selection = script.executeAndReturnError(&failure)
    if let failure {
      if (failure[NSAppleScript.errorNumber] as? NSNumber)?.intValue == -1743 {
        throw Problem.denied
      }
      throw Problem.unreadable
    }
    var urls = [URL]()
    for index in 0..<selection.numberOfItems {
      guard let path = selection.atIndex(index + 1)?.stringValue, path.hasPrefix("/") else {
        throw Problem.unreadable
      }
      urls.append(URL(fileURLWithPath: path))
    }
    return urls
  }
}

// The event tap targets Finder only. Do no Finder scripting, filesystem access,
// pasteboard access or UI presentation inside the event callback.
private func handler(
  proxy: CGEventTapProxy, type: CGEventType, event: CGEvent,
  refcon: UnsafeMutableRawPointer?
) -> Unmanaged<CGEvent>? {
  guard let refcon else { return .passUnretained(event) }
  let shortcut = Unmanaged<Shortcut>.fromOpaque(refcon).takeUnretainedValue()
  if type == .tapDisabledByTimeout, let port = shortcut.port {
    CGEvent.tapEnable(tap: port, enable: true)
  }
  guard type == .keyDown || type == .keyUp,
    event.getIntegerValueField(.keyboardEventKeycode) == kVK_ANSI_Slash
  else {
    return .passUnretained(event)
  }
  if type == .keyUp {
    defer { shortcut.pressed = false }
    return shortcut.pressed ? nil : .passUnretained(event)
  }
  if event.getIntegerValueField(.keyboardEventAutorepeat) != 0 {
    return shortcut.pressed ? nil : .passUnretained(event)
  }
  shortcut.pressed = false
  let pid = shortcut.pid
  guard FinderSelection.matches(event.getIntegerValueField(.keyboardEventKeycode), event.flags, binding: shortcut.binding),
    shortcut.binding.accepts(NSEvent(cgEvent: event)?.charactersIgnoringModifiers),
    let focus = FinderSelection.focus(pid)
  else { return .passUnretained(event) }
  shortcut.pressed = true
  DispatchQueue.main.async { [weak shortcut] in
    guard let shortcut, shortcut.pid == pid, !shortcut.busy,
      let current = FinderSelection.focus(pid),
      CFEqual(current, focus)
    else { return }
    shortcut.busy = true
    defer { shortcut.busy = false }
    shortcut.onSelection?(Result { try FinderSelection.files(current, pid) })
  }
  return nil
}

final class Shortcut {
  var binding = SlashBinding.slash
  fileprivate var port: CFMachPort?
  fileprivate var pressed = false
  fileprivate var busy = false
  fileprivate var pid: pid_t = 0
  var onSelection: (@MainActor (Result<[URL], Error>) -> Void)?
  var active: Bool { port != nil }
  func stop() {
    if let port { CFMachPortInvalidate(port) }
    port = nil
    pressed = false
    pid = 0
  }
  func update(_ finder: pid_t?) {
    guard let finder else {
      stop()
      return
    }
    if pid == finder, let port, CFMachPortIsValid(port), CGEvent.tapIsEnabled(tap: port) { return }
    stop()
    pid = finder
    let mask: CGEventMask = (1 << CGEventType.keyDown.rawValue) | (1 << CGEventType.keyUp.rawValue)
    guard
      let tap = CGEvent.tapCreateForPid(
        pid: finder, place: .headInsertEventTap, options: .defaultTap, eventsOfInterest: mask,
        callback: handler, userInfo: Unmanaged.passUnretained(self).toOpaque())
    else { return }
    port = tap
    CFRunLoopAddSource(CFRunLoopGetMain(), CFMachPortCreateRunLoopSource(nil, tap, 0), .commonModes)
  }
}
