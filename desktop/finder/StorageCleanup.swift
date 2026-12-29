import Foundation
import Darwin

// The native application owns this list. The web workspace cannot supply a
// location, an extension, or a command. Only metadata is read during a scan.
struct StorageCleanup: Sendable {
  enum Group: String, Sendable, CaseIterable {
    case system = "macOS 시스템", browser = "브라우저", desktop = "데스크탑 앱", developer = "개발 도구"
    case installed = "기타 설치 앱"
  }

  private static let responseCaches: [(String, String, Group)] = [
    ("App Store", "com.apple.AppStore", .system),
    ("도움말", "com.apple.helpviewer", .system),
    ("시스템 설정", "com.apple.systempreferences", .system),
    ("지도", "com.apple.Maps", .system),
    ("날씨", "com.apple.weather", .system),
    ("주식", "com.apple.stocks", .system),
    ("팁", "com.apple.tips", .system),
    ("사전", "com.apple.Dictionary", .system),
    ("미리보기", "com.apple.Preview", .system),
    ("Safari", "com.apple.Safari", .browser),
    ("Safari Technology Preview", "com.apple.SafariTechnologyPreview", .browser),
    ("Word", "com.microsoft.Word", .desktop),
    ("Excel", "com.microsoft.Excel", .desktop),
    ("PowerPoint", "com.microsoft.Powerpoint", .desktop),
    ("Zoom", "us.zoom.xos", .desktop),
    ("SourceTree", "com.torusknot.SourceTreeNotMAS", .developer),
    ("Simulator", "com.apple.iphonesimulator", .developer),
    ("Xcode", "com.apple.dt.Xcode", .developer),
  ]

  private static let apps: [(String, String, String, Group)] = [
    ("Slack", "Slack", "com.tinyspeck.slackmacgap", .desktop),
    ("Discord", "discord", "com.hnc.Discord", .desktop),
    ("Notion", "Notion", "notion.id", .desktop),
    ("Obsidian", "obsidian", "md.obsidian", .desktop),
    ("Figma", "Figma", "com.figma.Desktop", .desktop),
    ("Mattermost", "Mattermost", "com.mattermost.desktop", .desktop),
    ("Joplin", "Joplin", "net.cozic.joplin-desktop", .desktop),
    ("Element", "Element", "im.riot.app", .desktop),
    ("Discord PTB", "discordptb", "com.hnc.DiscordPTB", .desktop),
    ("Discord Canary", "discordcanary", "com.hnc.DiscordCanary", .desktop),
    ("VS Code", "Code", "com.microsoft.VSCode", .developer),
    ("VSCodium", "VSCodium", "com.vscodium", .developer),
    ("Insomnia", "Insomnia", "com.insomnia.app", .developer),
    ("Hyper", "Hyper", "co.zeit.hyper", .developer),
    ("MongoDB Compass", "MongoDB Compass", "com.mongodb.compass", .developer),
    ("VS Code Insiders", "Code - Insiders", "com.microsoft.VSCodeInsiders", .developer),
    ("Cursor", "Cursor", "com.todesktop.230313mzl4w4u92", .developer),
    ("GitHub Desktop", "GitHub Desktop", "com.github.GitHubClient", .developer),
    ("Postman", "Postman", "com.postmanlabs.mac", .developer),
  ]

  private static let browsers = [
    ("Chrome", "Google/Chrome", "com.google.Chrome"),
    ("Chrome Beta", "Google/Chrome Beta", "com.google.Chrome.beta"),
    ("Chrome Canary", "Google/Chrome Canary", "com.google.Chrome.canary"),
    ("Chrome Dev", "Google/Chrome Dev", "com.google.Chrome.dev"),
    ("Edge Beta", "Microsoft Edge Beta", "com.microsoft.edgemac.Beta"),
    ("Edge Dev", "Microsoft Edge Dev", "com.microsoft.edgemac.Dev"),
    ("Edge Canary", "Microsoft Edge Canary", "com.microsoft.edgemac.Canary"),
    ("Brave Beta", "BraveSoftware/Brave-Browser-Beta", "com.brave.Browser.beta"),
    ("Brave Nightly", "BraveSoftware/Brave-Browser-Nightly", "com.brave.Browser.nightly"),
    ("Edge", "Microsoft Edge", "com.microsoft.edgemac"),
    ("Brave", "BraveSoftware/Brave-Browser", "com.brave.Browser"),
    ("Chromium", "Chromium", "org.chromium.Chromium"),
    ("Vivaldi", "Vivaldi", "com.vivaldi.Vivaldi"),
    ("Firefox", "Firefox/Profiles", "org.mozilla.firefox"),
  ]

  static let targets = Set(responseCaches.map(\.0) + apps.map(\.0) + browsers.map(\.0)
    + ["macOS 진단", "macOS 임시 파일"]).sorted()

  // The default scan never runs this lookup. Additional apps must be
  // explicitly requested, and the lookup cannot nominate a cache location.
  typealias Lookup = @Sendable (String) -> URL?
  private static let knownIDs = Set((responseCaches.map(\.1) + apps.map(\.2) + browsers.map(\.2))
    .map { $0.lowercased() })

  static func candidateID(_ id: String) -> Bool {
    guard (5...128).contains(id.utf8.count) else { return false }
    let parts = id.split(separator: ".", omittingEmptySubsequences: false)
    func letter(_ b: UInt8) -> Bool { (65...90).contains(b) || (97...122).contains(b) }
    let lower = id.lowercased()
    guard (3...8).contains(parts.count), (2...24).contains(parts[0].utf8.count),
      parts[0].utf8.allSatisfy(letter), !knownIDs.contains(lower),
      !["apple", "group", "system", "local", "icloud"].contains(parts[0].lowercased()),
      !["apple", "icloud", "fileply"].contains(parts[1].lowercased())
    else { return false }
    return parts.allSatisfy { part in
      (1...63).contains(part.utf8.count) && part.first != "-" && part.last != "-"
        && part.utf8.allSatisfy { letter($0) || (48...57).contains($0) || $0 == 45 }
    }
  }

  enum Kind: String, Sendable {
    case web = "웹 캐시", firefox = "페이지 캐시", script = "코드 캐시", pending = "임시 캐시", report = "진단 보고서"

    case scratch = "임시 파일", response = "요청 캐시", module = "컴파일 캐시"
    case fragment = "다운로드 잔여"

    var reason: String {
      switch self {
      case .fragment: return "중단된 다운로드 추정 · 재개할 예정이면 보관하세요"
      case .report: return "진단 기록 · 오류 분석에 필요할 수 있습니다"
      case .scratch: return "사용자 임시 폴더의 오래된 임시 파일"
      case .module: return "Xcode가 다시 컴파일할 수 있는 모듈"
      case .response: return "앱이 다시 요청할 수 있는 네트워크 응답 캐시"
      default: return "앱이 다시 만들 수 있는 캐시"
      }
    }

    func accepts(_ name: String) -> Bool {
      if name.isEmpty || name.hasPrefix(".") || name.contains("/") ||
        name.unicodeScalars.contains(where: {
          CharacterSet.controlCharacters.contains($0) || $0.properties.isBidiControl
        }) { return false }
      if self == .fragment {
        if Kind.scratch.accepts(name) { return true }
        let lower = name.lowercased()
        guard lower.utf8.count < 180, !lower.hasPrefix("~"),
          !["backup", "restore", "wallet", "secret", "private", "password", "token", "백업", "복구", "인증"]
            .contains(where: { lower.contains($0) })
        else { return false }
        if lower.hasPrefix("unconfirmed "), lower.hasSuffix(".crdownload") {
          let serial = lower.dropFirst(12).dropLast(11)
          return (3...12).contains(serial.count) && serial.utf8.allSatisfy { (48...57).contains($0) }
        }
        let parts = lower.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count >= 3, let last = parts.last, last == "crdownload" || last == "part",
          !parts.contains(where: { $0.isEmpty }) else { return false }
        return ["dmg", "pkg", "iso", "mp4", "webm", "mkv"].contains(parts[parts.count - 2])
      }
      if self == .report {
        return [".ips", ".crash", ".hang", ".spin", ".diag"].contains { name.hasSuffix($0) }
      }
      if self == .response { return name.utf8.count == 36 && UUID(uuidString: name) != nil }
      if self == .scratch {
        return name.utf8.count == 40 && name.hasSuffix(".tmp")
          && UUID(uuidString: String(name.dropLast(4))) != nil
      }
      if self == .module {
        // Xcode's precompiled module cache uses Name-HASH.pcm.
        guard name.hasSuffix(".pcm"), name.utf8.count < 200 else { return false }
        let parts = name.dropLast(4).split(separator: "-", omittingEmptySubsequences: false)
        return parts.count == 2 && !parts[0].isEmpty && Self.isModuleHash(String(parts[1]))
          && parts[0].utf8.allSatisfy { (48...57).contains($0) || (65...90).contains($0)
            || $0 == 95 || (97...122).contains($0) }
      }
      if self == .pending || self == .firefox {
        return name.utf8.count == 40 && name.utf8.allSatisfy(Self.isHex)
      }
      // Chromium simple cache entries. Keep indexes, locks and control files.
      let bytes = name.utf8
      return bytes.count == 18 && bytes.prefix(16).allSatisfy(Self.isHex)
        && bytes.dropFirst(16).first == 95 && [48, 49, 115].contains(bytes.last!)
    }

    static func isModuleHash(_ name: String) -> Bool {
      (6...20).contains(name.utf8.count)
        && name.utf8.allSatisfy { (48...57).contains($0) || (65...90).contains($0) }
    }

    private static func isHex(_ value: UInt8) -> Bool {
      (48...57).contains(value) || (65...70).contains(value) || (97...102).contains(value)
    }
  }

  struct Source: Sendable {
    let folder: URL
    let label: String
    let kind: Kind
    let appID: String?
    let group: Group
    fileprivate var installation: Installation? = nil
    var volume: DiskOverview.Volume? = nil
  }

  fileprivate struct Installation: Equatable, Sendable {
    let path: String
    let metadata: Stamp
  }

  fileprivate struct Identity: Hashable, Sendable {
    let device: dev_t
    let inode: ino_t
    init(_ info: stat) { device = info.st_dev; inode = info.st_ino }
  }

  fileprivate struct Stamp: Equatable, Sendable {
    let parent: Identity
    let id: Identity
    let size: Int64
    let modified, changed: Int
    let modifiedNS, changedNS: Int
    init(_ info: stat, _ directory: stat) {
      parent = Identity(directory)
      id = Identity(info)
      size = info.st_size
      modified = info.st_mtimespec.tv_sec
      modifiedNS = info.st_mtimespec.tv_nsec
      changed = info.st_ctimespec.tv_sec
      changedNS = info.st_ctimespec.tv_nsec
    }
  }

  struct Item: Sendable {
    let source: Source
    let name: String
    fileprivate let stamp: Stamp
    var url: URL { source.folder.appendingPathComponent(name, isDirectory: false) }
    var bytes: Int64 { stamp.size }
    var fragment: Bool { source.kind == .fragment }
    var generatedCache: Bool {
      guard source.appID != nil && source.volume != nil else { return false }
      switch source.kind {
      case .web, .script, .firefox, .response: return true
      case .report, .pending, .scratch, .module, .fragment: return false
      }
    }
    var modified: Date { Date(timeIntervalSince1970: Double(stamp.modified)) }
  }

  struct Report: Sendable {
    var items = [Item]()
    var detected = Set<String>()
    var inspected = 0
    var unreadable = 0
    var running = Set<String>()
    var limited = false
    var stopped = false
  }

  enum Outcome: Sendable {
    case trashed, changed, running, failed
  }

  private let library: URL
  private let home: URL
  private let scanTime: Int
  let wholeMac: Bool
  private let temporary: URL?
  private let group: Group?
  private let target: String?
  private let lookup: Lookup
  private let cutoff: Int
  private let maxItems: Int
  private let maxVisited: Int

  init(days: Int, group: Group? = nil, target: String? = nil,
    wholeMac: Bool = false, lookup: @escaping Lookup = { _ in nil }) {
    // Ask Darwin, not TMPDIR. Only a generated UUID.tmp in the current
    // account's own system-provided temp directory can match this rule.
    var path = [CChar](repeating: 0, count: Int(PATH_MAX))
    let size = confstr(_CS_DARWIN_USER_TEMP_DIR, &path, path.count)
    var temporary: URL?
    if size > 0 && size < path.count {
      let raw = String(cString: path)
      let url = URL(fileURLWithPath: raw.hasPrefix("/var/") ? "/private" + raw : raw, isDirectory: true)
      if url.path.hasPrefix("/private/var/folders/") && url.lastPathComponent == "T"
        && url.pathComponents.count == 7 { temporary = url }
    }
    self.init(home: FileManager.default.homeDirectoryForCurrentUser, days: days,
      temporary: temporary, group: group, target: target, wholeMac: wholeMac, lookup: lookup)
  }

  // Tests build only synthetic cache trees in a newly created temporary home.
  init(home: URL, days: Int, now: Date = Date(), maxItems: Int = 5000, maxVisited: Int = 80_000,
    temporary: URL? = nil, group: Group? = nil, target: String? = nil,
    wholeMac: Bool = false, lookup: @escaping Lookup = { _ in nil }) {
    self.home = home
    self.scanTime = Int(now.timeIntervalSince1970)
    self.wholeMac = wholeMac
    self.lookup = lookup
    self.target = target
    self.temporary = temporary
    self.group = group
    library = home.appendingPathComponent("Library", isDirectory: true)
    let additional = group == .installed
    cutoff = scanTime - min(365, max(additional || wholeMac ? 30 : 7, days)) * 86400
    self.maxItems = additional ? min(maxItems, 1000) : maxItems
    self.maxVisited = additional ? min(maxVisited, 20_000) : maxVisited
  }

  // Check the folder at scan time, and again by file descriptor during
  // review and just before Trash. Fail closed on marker lookup errors.
  private func unprotectedFolder(_ fd: Int32) -> Bool {
    for marker in [".git", ".hg", ".svn", ".dropbox", ".sync", ".stfolder", ".icloud", ".onedrive",
      "package.json", "Cargo.toml", "pyproject.toml", "Package.swift", "Backups.backupdb"] {
      var entry = stat()
      guard fstatat(fd, marker, &entry, AT_SYMLINK_NOFOLLOW) == -1 && errno == ENOENT else { return false }
    }
    return true
  }

  private func directory(_ url: URL, appBundle: Bool = false) throws -> (Int32, stat)? {
    // O_NOFOLLOW_ANY also rejects links in intermediate directories.
    let fd = open(url.path, O_DIRECTORY | O_NOFOLLOW_ANY | O_RDONLY | O_CLOEXEC | O_NONBLOCK)
    guard fd >= 0 else {
      if errno == ENOENT { return nil }
      throw CocoaError(.fileReadNoPermission)
    }
    var info = stat()
    var volume = statfs()
    guard fstatfs(fd, &volume) == 0, volume.f_flags & UInt32(MNT_LOCAL) != 0,
      volume.f_flags & UInt32(MNT_IGNORE_OWNERSHIP | MNT_REMOVABLE) == 0,
      fstat(fd, &info) == 0, (info.st_uid == geteuid() || (appBundle && info.st_uid == 0)), geteuid() != 0,
      info.st_mode & S_IFMT == S_IFDIR, info.st_mode & S_IWOTH == 0,
      info.st_flags & UInt32(SF_DATALESS) == 0,
      appBundle || (info.st_mode & S_IWGRP == 0 && unprotectedFolder(fd))
    else {
      close(fd)
      throw CocoaError(.fileReadNoPermission)
    }
    return (fd, info)
  }

  // Launch Services can return removable, downloaded or stale copies. Only
  // trust local, directly installed apps with matching on-disk APPL metadata.
  // Read the small Info.plist afresh, without loading or launching the app.
  private func installation(_ id: String) -> Installation? {
    guard Self.candidateID(id), let url = lookup(id), url.isFileURL,
      (url.host ?? "").isEmpty, url.pathExtension == "app", !url.path.utf8.contains(0),
      !url.pathComponents.contains(where: { $0 == "." || $0 == ".." }),
      url.deletingLastPathComponent().path == "/Applications"
        || url.deletingLastPathComponent().path == library.deletingLastPathComponent().path + "/Applications",
      let (fd, app) = try? directory(url, appBundle: true) else { return nil }
    defer { close(fd) }
    let plist = openat(fd, "Contents/Info.plist", O_RDONLY | O_NOFOLLOW_ANY | O_NONBLOCK | O_CLOEXEC)
    guard plist >= 0 else { return nil }
    defer { close(plist) }
    var info = stat()
    guard fstat(plist, &info) == 0, info.st_mode & S_IFMT == S_IFREG,
      info.st_dev == app.st_dev, info.st_uid == app.st_uid, info.st_nlink == 1,
      info.st_mode & S_IWOTH == 0, (1...524_288).contains(info.st_size),
      info.st_flags & UInt32(SF_DATALESS) == 0,
      let data = try? FileHandle(fileDescriptor: plist, closeOnDealloc: false).read(upToCount: Int(info.st_size)),
      data.count == info.st_size,
      let values = try? PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any],
      values["CFBundleIdentifier"] as? String == id, values["CFBundlePackageType"] as? String == "APPL",
      let executable = values["CFBundleExecutable"] as? String, !executable.isEmpty,
      !executable.contains("/"), !executable.hasPrefix("."), !executable.utf8.contains(0)
    else { return nil }
    let binary = openat(fd, "Contents/MacOS/" + executable, O_EVTONLY | O_NOFOLLOW_ANY | O_CLOEXEC | O_NONBLOCK)
    guard binary >= 0 else { return nil }
    defer { close(binary) }
    var file = stat()
    guard fstat(binary, &file) == 0, file.st_mode & S_IFMT == S_IFREG,
      file.st_mode & 0o111 != 0, file.st_dev == app.st_dev, file.st_uid == app.st_uid
    else { return nil }
    return Installation(path: url.path, metadata: Stamp(info, app))
  }

  private func stamp(_ name: String, parent: stat, fd: Int32) -> Stamp? {
    var info = stat()
    guard fstatat(fd, name, &info, AT_SYMLINK_NOFOLLOW) == 0,
      info.st_mode & S_IFMT == S_IFREG, info.st_uid == geteuid(), info.st_nlink == 1,
      info.st_dev == parent.st_dev, info.st_size > 0, info.st_size <= 1 << 40,
      info.st_flags & UInt32(UF_IMMUTABLE | UF_APPEND | UF_HIDDEN | SF_IMMUTABLE | SF_APPEND | SF_DATALESS) == 0,
      info.st_mtimespec.tv_sec < cutoff
    else { return nil }
    return Stamp(info, parent)
  }

  func scan(isRunning: (String) -> Bool, cancelled: () -> Bool,
    volumes: [DiskOverview.Volume] = []) -> Report {
    var report = Report()
    guard !wholeMac || (!volumes.isEmpty && group == nil && target == nil) else { return report }
    var skippedProfiles = false
    var seen = Set<Identity>()
    func visit(_ folder: URL, label: String? = nil, _ visitItem: (String, Int32, stat) -> Void) {
      let startCount = report.items.count
      var scannedHere = 0
      if cancelled() { report.stopped = true; return }
      guard !report.limited && !report.stopped else { return }
      do {
        guard let (fd, parent) = try directory(folder) else { return }
        if wholeMac && !volumes.contains(where: { $0.contains(folder, device: parent.st_dev) }) {
          close(fd)
          return
        }
        guard let stream = fdopendir(fd) else {
          close(fd)
          throw CocoaError(.fileReadNoPermission)
        }
        defer { closedir(stream) }
        if let label { report.detected.insert(label) }
        while true {
          if cancelled() { report.stopped = true; return }
          if group == .installed && (scannedHere >= (label == nil ? 4096 : 1500)
            || (label != nil && report.items.count - startCount >= 100)) {
            skippedProfiles = true
            return
          }
          if report.inspected >= maxVisited || report.items.count >= maxItems || report.limited {
            report.limited = true
            return
          }
          errno = 0
          guard let entry = readdir(stream) else {
            if errno != 0 { report.unreadable += 1 }
            return
          }
          let name = withUnsafeBytes(of: &entry.pointee.d_name) {
            String(bytes: $0.prefix(Int(entry.pointee.d_namlen)), encoding: .utf8)
          }
          guard let name, name != ".", name != ".." else { continue }
          report.inspected += 1
          scannedHere += 1
          visitItem(name, fd, parent)
        }
      } catch { report.unreadable += 1 }
    }
    func collect(_ source: Source) {
      visit(source.folder, label: source.label) { name, fd, parent in
        guard source.kind.accepts(name),
          let info = stamp(name, parent: parent, fd: fd),
          seen.insert(info.id).inserted
        else { return }
        var confirmed = source
        if wholeMac {
          guard let match = volumes.first(where: { $0.contains(source.folder, device: parent.st_dev) })
          else { return }
          confirmed.volume = match
        }
        report.items.append(Item(source: confirmed, name: name, stamp: info))
      }
    }
    func includes(_ category: Group) -> Bool {
      (group == nil || group == category) && !report.stopped && !report.limited
    }
    func inactive(_ id: String, _ label: String) -> Bool {
      if let target, target != label { return false }
      if Self.appBusy(id, isRunning: isRunning) { report.running.insert(label); return false }
      return true
    }
    func chromium(_ root: URL, _ title: String, _ id: String, _ category: Group) {
      let paths: [(String, Kind)] = [
        ("Cache/Cache_Data", .web), ("Code Cache/js", .script), ("Code Cache/wasm", .script)
      ]
      for (path, kind) in paths {
        collect(Source(folder: root.appendingPathComponent(path, isDirectory: true),
          label: title, kind: kind, appID: id, group: category))
      }
    }
    // Never include this branch in “모든 분류”. Probe only the direct
    // UUID response cache after a positive local application lookup.
    if group == .installed && target == nil {
      let caches = library.appendingPathComponent("Caches", isDirectory: true)
      var lookups = 0
      visit(caches) { id, fd, parent in
        var folder = stat()
        guard Self.candidateID(id),
          fstatat(fd, id, &folder, AT_SYMLINK_NOFOLLOW) == 0,
          folder.st_mode & S_IFMT == S_IFDIR, folder.st_uid == geteuid(),
          folder.st_dev == parent.st_dev, folder.st_mode & (S_IWGRP | S_IWOTH) == 0
        else { return }
        let cache = caches.appendingPathComponent(id + "/fsCachedData", isDirectory: true)
        guard let (cacheFD, info) = try? directory(cache) else { return }
        close(cacheFD)
        guard info.st_dev == parent.st_dev, info.st_mode & S_IWGRP == 0 else { return }
        guard lookups < 128 else { report.limited = true; return }
        lookups += 1
        guard let app = installation(id), inactive(id, id) else { return }
        collect(Source(folder: cache, label: id, kind: .response, appID: id,
          group: .installed, installation: app))
      }
    }
    if includes(.system) && (target == nil || target == "macOS 진단") {
      for relative in ["Logs/DiagnosticReports", "Logs/DiagnosticReports/Retired", "Logs/CrashReporter"] {
        collect(Source(folder: library.appendingPathComponent(relative, isDirectory: true),
          label: "macOS 진단", kind: .report, appID: nil, group: .system))
      }
    }
    if includes(.system), let temporary, target == nil || target == "macOS 임시 파일" {
      collect(Source(folder: temporary, label: "macOS 임시 파일", kind: .scratch,
        appID: nil, group: .system))
    }
    // A URLCache binary payload in a known application's fsCachedData directory.
    // Exclude the cache database, WAL, cookies, sessions and all other siblings.
    for (label, id, category) in Self.responseCaches where includes(category) && inactive(id, label) {
      let base = library.appendingPathComponent("Caches/" + id, isDirectory: true)
      collect(Source(folder: base.appendingPathComponent("fsCachedData", isDirectory: true),
        label: label, kind: .response, appID: id, group: category))
    }
    if includes(.developer) && inactive("com.apple.dt.Xcode", "Xcode") {
      let base = library.appendingPathComponent("Developer/Xcode/DerivedData/ModuleCache.noindex",
        isDirectory: true)
      var modules = 0
      visit(base, label: "Xcode") { name, _, _ in
        guard Kind.isModuleHash(name) else { return }
        guard modules < 256 else { skippedProfiles = true; return }
        modules += 1
        collect(Source(folder: base.appendingPathComponent(name, isDirectory: true),
          label: "Xcode", kind: .module, appID: "com.apple.dt.Xcode", group: .developer))
      }
    }
    // Known desktop apps only. Do not recurse into arbitrary Application
    // Support data, app extensions, service workers or offline content.
    for (label, folder, id, category) in Self.apps where includes(category) && inactive(id, label) {
      chromium(library.appendingPathComponent("Application Support/" + folder, isDirectory: true),
        label, id, category)
    }
    for (title, relative, id) in Self.browsers where includes(.browser) && inactive(id, title) {
      let firefox = title == "Firefox"
      for prefix in firefox ? ["Caches/"] : ["Caches/", "Application Support/"] {
        let base = library.appendingPathComponent(prefix + relative, isDirectory: true)
        var profiles = [URL]()
        visit(base) { name, _, _ in
          guard name.utf8.count <= 100, !name.hasPrefix(".") else { return }
          let allowed = firefox
            ? name.utf8.allSatisfy { $0 == 45 || $0 == 46 || $0 == 95 || (48...57).contains($0)
              || (65...90).contains($0) || (97...122).contains($0) }
            : name == "Default" || (name.hasPrefix("Profile ") && name.utf8.count > 8
              && name.utf8.dropFirst(8).allSatisfy { (48...57).contains($0) })
          guard allowed else { return }
          guard profiles.count < 64 else { skippedProfiles = true; return }
          profiles.append(base.appendingPathComponent(name, isDirectory: true))
        }
        for profile in profiles {
          if report.stopped || report.limited { break }
          if firefox {
            for (path, kind) in [("cache2/doomed", Kind.pending), ("cache2/entries", .firefox)] {
              collect(Source(folder: profile.appendingPathComponent(path, isDirectory: true),
                label: title, kind: kind, appID: id, group: .browser))
            }
          } else { chromium(profile, title, id, .browser) }
        }
      }
    }
    if skippedProfiles { report.limited = true }
    report.items.sort { $0.bytes > $1.bytes }
    return report
  }

  // File names alone do not make personal files disposable. Keep this
  // confined to the user's actual Downloads folder and an equivalent,
  // directly owned Downloads folder at the root of an additional volume.
  func allowsDownloads(_ folder: URL, on volume: DiskOverview.Volume) -> Bool {
    guard wholeMac, folder.lastPathComponent == "Downloads" else { return false }
    if folder.path == home.path + "/Downloads" { return true }
    let root = volume.root.path
    let title = volume.root.lastPathComponent.lowercased()
    let reserved = ["backup", "time machine", "icloud", "cloudstorage", "onedrive", "dropbox", "google drive",
      "project", "developer", "source", "repository", "백업", "개발", "프로젝트"]
    return root != "/" && !home.path.hasPrefix(root + "/")
      && folder.path == root + "/Downloads" && !reserved.contains(where: { title.contains($0) })
  }

  private static func appBusy(_ id: String, isRunning: (String) -> Bool) -> Bool {
    if isRunning(id) { return true }
    if id == "org.mozilla.firefox" {
      return ["org.mozilla.firefoxdeveloperedition", "org.mozilla.nightly"].contains(where: isRunning)
    }
    if id.hasPrefix("com.microsoft.edgemac.") { return isRunning(id.lowercased()) }
    return false
  }

  static func browserBusy(isRunning: (String) -> Bool) -> Bool {
    browsers.contains { appBusy($0.2, isRunning: isRunning) } || [
      "com.apple.Safari", "com.apple.SafariTechnologyPreview", "com.operasoftware.Opera",
      "company.thebrowser.Browser", "com.freedownloadmanager.fdm"
    ].contains(where: isRunning)
  }

  private func checkedDownload(_ name: String, folder: URL, fd: Int32, parent: stat,
    volume: DiskOverview.Volume) -> Stamp? {
    guard allowsDownloads(folder, on: volume), volume.contains(folder, device: parent.st_dev),
      parent.st_uid == geteuid(), geteuid() != 0, parent.st_mode & (S_IWOTH | S_IWGRP) == 0,
      parent.st_flags & UInt32(UF_HIDDEN | SF_DATALESS) == 0,
      Kind.fragment.accepts(name), let metadata = stamp(name, parent: parent, fd: fd)
    else { return nil }
    let minimum = scanTime - (Kind.scratch.accepts(name) ? 90 : 30) * 86400
    guard metadata.modified < minimum, metadata.changed < minimum else { return nil }
    return unprotectedFolder(fd) ? metadata : nil
  }

  func download(_ name: String, folder: URL, fd: Int32, parent: stat, volume: DiskOverview.Volume,
    isRunning: (String) -> Bool) -> Item? {
    guard let metadata = checkedDownload(name, folder: folder, fd: fd, parent: parent, volume: volume),
      !Self.browserBusy(isRunning: isRunning) else { return nil }
    let label = volume.root.path == "/" ? "시동 디스크" : volume.root.lastPathComponent
    return Item(source: Source(folder: folder, label: label, kind: .fragment, appID: nil,
      group: .browser, volume: volume), name: name, stamp: metadata)
  }

  // The destination is always the macOS Trash. No direct removal fallback.
  func move(_ item: Item, isRunning: (String) -> Bool) -> Outcome {
    // Validate before coordinating a potentially stale path, and again inside
    // the write accessor immediately before handing the file to Finder.
    guard (try? current(item)) == true else { return .changed }
    var result = Outcome.failed
    var coordinationError: NSError?
    NSFileCoordinator().coordinate(writingItemAt: item.url, options: .forDeleting,
      error: &coordinationError) { coordinated in
      guard coordinated.path == item.url.path else { result = .changed; return }
      result = moveIfCurrent(item, isRunning: isRunning) { url in
        try FileManager.default.trashItem(at: url, resultingItemURL: nil)
      }
    }
    return result
  }

  private func current(_ item: Item) throws -> Bool {
    guard wholeMac == (item.source.volume != nil) else { return false }
    if let volume = item.source.volume {
      guard volume.unchanged(), volume.contains(item.source.folder, device: item.stamp.id.device)
      else { return false }
    }
    if item.fragment {
      guard let volume = item.source.volume, let (fd, parent) = try directory(item.source.folder)
      else { return false }
      defer { close(fd) }
      return checkedDownload(item.name, folder: item.source.folder, fd: fd, parent: parent,
        volume: volume) == item.stamp
    }
    if item.source.group == .installed {
      guard group == .installed, item.source.kind == .response,
        let id = item.source.appID, item.source.label == id,
        let original = item.source.installation, installation(id) == original,
        item.source.folder == library.appendingPathComponent("Caches/" + id + "/fsCachedData", isDirectory: true),
        let (cacheFD, cache) = try directory(item.source.folder.deletingLastPathComponent())
      else { return false }
      close(cacheFD)
      guard cache.st_mode & S_IWGRP == 0 else { return false }
    }
    let allowed = item.source.kind == .scratch
      ? item.source.folder == temporary : item.source.folder.path.hasPrefix(library.path + "/")
    guard allowed, group == nil || group == item.source.group, target == nil || target == item.source.label,
      item.source.kind.accepts(item.name), let (fd, parent) = try directory(item.source.folder)
    else { return false }
    defer { close(fd) }
    if item.source.group == .installed && parent.st_mode & S_IWGRP != 0 { return false }
    return stamp(item.name, parent: parent, fd: fd) == item.stamp
  }

  func moveIfCurrent(_ item: Item, isRunning: (String) -> Bool,
    trash: (URL) throws -> Void) -> Outcome
  {
    if let id = item.source.appID, Self.appBusy(id, isRunning: isRunning) { return .running }
    do {
      guard (try? current(item)) == true else { return .changed }
      if item.fragment && Self.browserBusy(isRunning: isRunning) { return .running }
      if let id = item.source.appID, Self.appBusy(id, isRunning: isRunning) { return .running }
      // A process lookup can take time. Check the actual parent and file
      // again as close as possible to the path-based Trash operation.
      guard let (fd, parent) = try? directory(item.source.folder) else { return .changed }
      defer { close(fd) }
      guard stamp(item.name, parent: parent, fd: fd) == item.stamp else { return .changed }
      try trash(item.url)
      return .trashed
    } catch { return .failed }
  }
}
