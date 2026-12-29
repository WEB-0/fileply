import Foundation

// Use a newly-created fixture home and a mock Trash. No installed browsers,
// user profiles, personal files, OS Trash or application preferences are touched.
@main struct StorageCleanupChecks {
  static func main() throws {
    precondition(CommandLine.arguments.count == 2)
    let fs = FileManager.default
    let home = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
    try fs.createDirectory(at: home, withIntermediateDirectories: false)
    let chrome = home.appendingPathComponent("Library/Caches/Google/Chrome/Default/Cache/Cache_Data")
    let firefox = home.appendingPathComponent("Library/Caches/Firefox/Profiles/test.default/cache2/doomed")
    let logs = home.appendingPathComponent("Library/Logs/DiagnosticReports")
    let outside = home.appendingPathComponent("untouched")
    for folder in [chrome, firefox, logs, outside] {
      try fs.createDirectory(at: folder, withIntermediateDirectories: true)
    }
    let now = Date()
    @discardableResult func fixture(_ folder: URL, _ name: String, _ age: Int = 15) throws -> URL {
      let url = folder.appendingPathComponent(name)
      try Data("synthetic".utf8).write(to: url)
      try fs.setAttributes([.modificationDate: now.addingTimeInterval(-Double(age * 86400))],
        ofItemAtPath: url.path)
      return url
    }
    let kept = try fixture(chrome, "abcdef1234567890_0")
    _ = try fixture(chrome, "abcdef1234567890_1", 3)
    _ = try fixture(chrome, "index")
    _ = try fixture(chrome, "Login Data")
    _ = try fixture(chrome, "Cookies")
    _ = try fixture(chrome, "Dossier.docx")
    _ = try fixture(firefox, String(repeating: "A", count: 40))
    let report = try fixture(logs, "가상 기록.ips")
    _ = try fixture(logs, "Notes.ips.zip")
    _ = try fixture(logs, "not-a-report\u{202e}.ips")
    _ = try fixture(logs, "최근 기록.crash", 2)
    let target = try fixture(outside, "private.crash")
    try fs.createSymbolicLink(at: logs.appendingPathComponent("link.crash"), withDestinationURL: target)
    try fs.createSymbolicLink(at: logs.appendingPathComponent("Retired"), withDestinationURL: outside)
    try fs.linkItem(at: target, to: logs.appendingPathComponent("hardlink.crash"))
    let job = StorageCleanup(home: home, days: 1, now: now)
    let off: (String) -> Bool = { _ in false }
    let scan = job.scan(isRunning: off, cancelled: { false })
    precondition(scan.items.count == 3 && scan.items.allSatisfy { $0.bytes == 9 })
    precondition(scan.items.contains { $0.url.path == report.path })
    precondition(!scan.limited && !scan.stopped && scan.unreadable >= 1)
    let limited = StorageCleanup(home: home, days: 7, now: now, maxItems: 1)
    let partial = limited.scan(isRunning: off, cancelled: { false })
    precondition(partial.items.count == 1 && partial.limited)
    precondition(StorageCleanup(home: home, days: 30, now: now)
      .scan(isRunning: off, cancelled: { false }).items.isEmpty)
    precondition(job.scan(isRunning: off, cancelled: { true }).stopped)
    let running = job.scan(isRunning: { $0 == "com.google.Chrome" }, cancelled: { false })
    precondition(running.items.count == 2 && running.running.contains("Chrome"))
    var invoked = [URL]()
    func trash(_ url: URL) throws { invoked.append(url) }
    let cache = scan.items.first { $0.url.path == kept.path }!
    let log = scan.items.first { $0.url.path == report.path }!
    precondition(job.moveIfCurrent(cache, isRunning: off, trash: trash) == .trashed)
    precondition(job.moveIfCurrent(cache, isRunning: { _ in true }, trash: trash) == .running)
    precondition(job.moveIfCurrent(cache, isRunning: off,
      trash: { _ in throw CocoaError(.fileWriteNoPermission) }) == .failed)
    // Same length, same name and old modification time but replaced inode.
    try fs.moveItem(at: report, to: outside.appendingPathComponent("saved"))
    try fixture(logs, "가상 기록.ips")
    precondition(job.moveIfCurrent(log, isRunning: off, trash: trash) == .changed)
    try fs.moveItem(at: chrome, to: outside.appendingPathComponent("moved"))
    try fs.createSymbolicLink(at: chrome, withDestinationURL: outside.appendingPathComponent("moved"))
    precondition(job.moveIfCurrent(cache, isRunning: off, trash: trash) != .trashed)
    precondition(invoked.map(\.path) == [kept.path])
    // Simulate real directory shapes without reading an installed application.
    let fresh = home.appendingPathComponent("fixtures", isDirectory: true)
    func tree(_ suffix: String) throws -> URL {
      let url = fresh.appendingPathComponent(suffix, isDirectory: true)
      try fs.createDirectory(at: url, withIntermediateDirectories: true)
      return url
    }
    let cacheID = UUID().uuidString
    let entry = "a1b2c3d4e5f60789_0"
    let scratch = try tree("T")
    let temp = try fixture(scratch, cacheID + ".tmp")
    try fixture(scratch, "project.tmp")
    try fixture(scratch, UUID().uuidString + ".tmp", 2)
    try fixture(scratch, cacheID + ".zip")
    try fixture(tree("Library/Caches/com.apple.AppStore/fsCachedData"), cacheID)
    try fixture(tree("Library/Caches/com.apple.AppStore"), "Cache.db")
    try fixture(tree("Library/Caches/com.apple.AppStore/fsCachedData"), "Cookies")
    try fixture(tree("Library/Logs/DiagnosticReports"), "Old.spin")
    for profile in ["Default", "Profile 1", "Profile 2", "Profile +3", "Guest", "Profile -4"] {
      try fixture(tree("Library/Caches/Vivaldi/\(profile)/Cache/Cache_Data"), entry)
    }
    try fixture(tree("Library/Application Support/Google/Chrome/Profile 8/Code Cache/wasm"), entry)
    try fixture(tree("Library/Application Support/Google/Chrome/Profile 8/Local Storage"), entry)
    try fixture(tree("Library/Application Support/Code/Code Cache/js"), entry)
    try fixture(tree("Library/Application Support/Code/Service Worker/CacheStorage"), entry)
    try fixture(tree("Library/Application Support/Slack/Cache/Cache_Data"), entry)
    try fixture(tree("Library/Application Support/Unknown/Cache/Cache_Data"), entry)
    let module = try tree("Library/Developer/Xcode/DerivedData/ModuleCache.noindex/ABC123456")
    try fixture(module, "Darwin-8JA12TEST.pcm")
    try fixture(module, "source.swift")
    try fixture(module, "user.pcm")
    let expanded = StorageCleanup(home: fresh, days: 7, now: now, temporary: scratch)
    let all = expanded.scan(isRunning: off, cancelled: { false })
    precondition(all.items.count == 10)
    precondition(all.detected.isSuperset(of: ["Vivaldi", "Chrome", "VS Code", "Slack", "Xcode", "App Store"]))
    precondition(all.items.filter { $0.source.label == "Vivaldi" }.count == 3)
    let appRunning = expanded.scan(isRunning: { $0 == "com.microsoft.VSCode" }, cancelled: { false })
    precondition(appRunning.items.count == 9 && appRunning.running == ["VS Code"])
    for (group, expected) in [(StorageCleanup.Group.system, 3), (.developer, 2), (.browser, 4), (.desktop, 1)] {
      let scoped = StorageCleanup(home: fresh, days: 7, now: now, temporary: scratch, group: group)
      let scopedResult = scoped.scan(isRunning: off, cancelled: { false })
      precondition(scopedResult.items.count == expected && scopedResult.items.allSatisfy { $0.source.group == group })
    }
    precondition(StorageCleanup.targets.count == 53 && StorageCleanup.targets.contains("Xcode"))
    let oneApp = StorageCleanup(home: fresh, days: 7, now: now, temporary: scratch, target: "Vivaldi")
    let oneResult = oneApp.scan(isRunning: { id in
      precondition(id == "com.vivaldi.Vivaldi")
      return false
    }, cancelled: { false })
    precondition(oneResult.items.count == 3 && oneResult.detected == ["Vivaldi"])
    let temporaryItem = all.items.first { $0.url.path == temp.path }!
    precondition(expanded.moveIfCurrent(temporaryItem, isRunning: off, trash: trash) == .trashed)
    precondition(job.moveIfCurrent(temporaryItem, isRunning: off, trash: trash) == .changed)
    let code = all.items.first { $0.source.label == "VS Code" }!
    precondition(expanded.moveIfCurrent(code, isRunning: { $0 == "com.microsoft.VSCode" }, trash: trash) == .running)
    precondition(invoked.map(\.path) == [kept.path, temp.path])

    // Additional installed apps are strictly opt-in. Local app URLs and
    // metadata here all belong to the synthetic home, never Launch Services.
    for id in ["com.apple.App", "COM.Apple.App", "group.com.app", "iCloud.dev.app",
      "kr.fileply.desktop", "com.example.-bad", "com.example.app/", "dev.foo.문서",
      "com..app", "com.google.Chrome", "dev.bad_tag.app", "com.example.a\u{202e}b"] {
      precondition(!StorageCleanup.candidateID(id))
    }
    let id = "org.example.Fake-Reader"
    let package = try tree("Applications/Example.app")
    let contents = try tree("Applications/Example.app/Contents")
    let binary = try fixture(tree("Applications/Example.app/Contents/MacOS"), "Example")
    try fs.setAttributes([.posixPermissions: 0o755], ofItemAtPath: binary.path)
    func metadata(_ bundle: String) throws {
      let data = try PropertyListSerialization.data(fromPropertyList: [
        "CFBundleIdentifier": bundle, "CFBundlePackageType": "APPL", "CFBundleExecutable": "Example"
      ], format: .xml, options: 0)
      try data.write(to: contents.appendingPathComponent("Info.plist"), options: .atomic)
    }
    try metadata(id)
    let installedCache = try tree("Library/Caches/\(id)/fsCachedData")
    let oldest = try fixture(installedCache, UUID().uuidString, 45)
    try fixture(installedCache, UUID().uuidString, 29)
    try fixture(installedCache, "notes.pdf", 60)
    try fixture(tree("Library/Caches/\(id)/fsCachedData/nested"), UUID().uuidString, 45)
    try fixture(tree("Library/Caches/\(id)/Cookies"), UUID().uuidString, 45)
    try fixture(tree("Library/Caches/com.apple.Fake-Reader/fsCachedData"), UUID().uuidString, 45)
    try fixture(tree("Library/Caches/org.example.Mismatch/fsCachedData"), UUID().uuidString, 45)
    try fixture(tree("Library/Caches/org.example.Missing/fsCachedData"), UUID().uuidString, 45)
    try fs.createSymbolicLink(at: installedCache.appendingPathComponent(UUID().uuidString),
      withDestinationURL: target)
    try fs.linkItem(at: target, to: installedCache.appendingPathComponent(UUID().uuidString))
    let lookup: StorageCleanup.Lookup = { requested in
      precondition([id, "org.example.Mismatch", "org.example.Missing"].contains(requested))
      return requested == "org.example.Missing" ? nil : package
    }
    let regular = StorageCleanup(home: fresh, days: 7, now: now, temporary: scratch,
      lookup: { _ in fatalError("Default scan attempted an installed-app lookup") })
    precondition(regular.scan(isRunning: off, cancelled: { false }).items.count == 10)
    let discovered = StorageCleanup(home: fresh, days: 7, now: now, group: .installed, lookup: lookup)
    let found = discovered.scan(isRunning: off, cancelled: { false })
    precondition(found.items.count == 1 && found.detected == [id] && found.items[0].url.path == oldest.path)
    let row = found.items[0]
    precondition(discovered.scan(isRunning: { _ in true }, cancelled: { false }).running == [id])
    precondition(StorageCleanup(home: fresh, days: 90, now: now, group: .installed, lookup: lookup)
      .scan(isRunning: off, cancelled: { false }).items.isEmpty)
    precondition(regular.moveIfCurrent(row, isRunning: off, trash: trash) == .changed)
    precondition(StorageCleanup(home: fresh, days: 7, now: now, group: .installed)
      .moveIfCurrent(row, isRunning: off, trash: trash) == .changed)
    var runChecks = 0
    precondition(discovered.moveIfCurrent(row, isRunning: { _ in runChecks += 1; return runChecks == 2 },
      trash: trash) == .running)
    precondition(discovered.moveIfCurrent(row, isRunning: off, trash: trash) == .trashed)
    for _ in 0..<104 { try fixture(installedCache, UUID().uuidString, 45) }
    let bounded = discovered.scan(isRunning: off, cancelled: { false })
    precondition(bounded.items.count == 100 && bounded.limited)
    try metadata("org.example.Other")
    precondition(discovered.moveIfCurrent(row, isRunning: off, trash: trash) == .changed)
    try metadata(id)
    precondition(discovered.moveIfCurrent(row, isRunning: off, trash: trash) == .changed)
    let alias = fresh.appendingPathComponent("Applications/Alias.app")
    try fs.createSymbolicLink(at: alias, withDestinationURL: package)
    precondition(StorageCleanup(home: fresh, days: 7, group: .installed, lookup: { _ in alias })
      .scan(isRunning: off, cancelled: { false }).items.isEmpty)
    precondition(invoked.map(\.path) == [kept.path, temp.path, oldest.path])

    // Inject volume statistics. No host volume discovery, disk inventory,
    // system settings or Trash operations are permitted in these checks.
    let drive = try tree("Mac")
    let fakeHome = try tree("Mac/Users/test")
    let documents = try tree("Mac/Users/test/Documents")
    let first = try fixture(documents, "first")
    let second = try fixture(tree("Mac/Applications"), "second")
    try fs.linkItem(at: first, to: documents.appendingPathComponent("duplicate"))
    try fs.createSymbolicLink(at: documents.appendingPathComponent("alias"), withDestinationURL: outside)
    try fixture(tree("Mac/Users/test/Library/CloudStorage"), "offline")
    try fixture(tree("Mac/Users/test/Library/Keychains"), "ignored")
    try fixture(tree("Mac/System/Volumes/Data"), "firmlink duplicate")
    try fixture(tree("Mac/Volumes/External"), "not-internal")
    let extra = try tree("Other")
    try fixture(tree("Other/Projects"), "third")
    let disk = DiskOverview.Volume(root: drive, total: 10_000_000, available: 4_000_000)
    let other = DiskOverview.Volume(root: extra, total: 4_000_000, available: 3_000_000)
    let simulated = DiskOverview(volumes: [disk, other], home: fakeHome)
    let stats = simulated.scan(cancelled: { false })
    precondition(stats.volumes.map(\.available) == [4_000_000, 3_000_000])
    precondition(stats.folders.reduce(0) { $0 + $1.files } == 3)
    precondition(stats.folders.first { $0.url.path == documents.path }?.files == 1)
    precondition(stats.folders.first { $0.url.path == extra.path + "/Projects" }?.files == 1)
    precondition(stats.duplicates == 1 && stats.excluded >= 5 && !stats.limited && !stats.stopped)
    precondition(stats.folders.allSatisfy { $0.bytes >= 0 })
    var noPermission = DiskOverview(volumes: [
      DiskOverview.Volume(root: documents.appendingPathComponent("alias"), total: 1, available: 1)
    ], home: fakeHome)
    precondition(noPermission.scan(cancelled: { false }).unreadable == 1)
    noPermission = simulated
    noPermission.maxDepth = 1
    precondition(noPermission.scan(cancelled: { false }).limited)
    var limitedDisk = simulated
    limitedDisk.maxEntries = 2
    let partialDisk = limitedDisk.scan(cancelled: { false })
    precondition(partialDisk.limited && partialDisk.inspected == 2)
    var ticks = 0
    let cancelled = simulated.scan(cancelled: { ticks += 1; return ticks > 6 })
    precondition(cancelled.stopped && cancelled.inspected < stats.inspected)
    let preserved = try Data(contentsOf: second)
    precondition(preserved == Data("synthetic".utf8))
    // Two simulated volumes, fixed application caches and carefully scoped
    // incomplete downloads. Advance the test clock, never change host time.
    let library = "Mac/Users/test/Library/"
    try fixture(tree(library + "Caches/Microsoft Edge Beta/Profile 12/Cache/Cache_Data"), entry)
    try fixture(tree(library + "Caches/com.apple.weather/fsCachedData"), cacheID)
    try fixture(tree(library + "Application Support/Mattermost/Code Cache/js"), entry)
    try fixture(tree(library + "Application Support/VSCodium/Cache/Cache_Data"), entry)
    try fixture(tree(library + "Logs/DiagnosticReports"), "Mac.ips")
    try fixture(tree(library + "Application Support/Mattermost/Local Storage"), entry)
    let downloads = try tree("Mac/Users/test/Downloads")
    let oldVideo = try fixture(downloads, "movie.mp4.part")
    let partialInstaller = try fixture(downloads, "installer.dmg.crdownload")
    let partialTemp = try fixture(downloads, UUID().uuidString + ".tmp")
    let extraDownloads = try tree("Other/Downloads")
    let extraInstaller = try fixture(extraDownloads, "Unconfirmed 126099.crdownload")
    for name in ["private.mp4.part", "mywork.tmp", "data.part", "other.zip.part", "backup.mp4.part",
      "old.mp4", "project.docx.crdownload", "..iso.part", "spoof\u{202e}.iso.part", "notes.pdf.part"] {
      try fixture(downloads, name)
    }
    for path in ["Mac/System/Downloads", "Mac/Users/another/Downloads", "Mac/Users/test/Documents",
      "Mac/Users/test/Downloads/Project", "Mac/Users/test/Downloads/backup", "Other/Backups",
      "Other/Users/other/Downloads", "Other/Projects", "Mac/Users/test/Library/CloudStorage/Downloads"] {
      try fixture(tree(path), "do-not-touch.mp4.part")
    }
    try fs.createSymbolicLink(at: downloads.appendingPathComponent("link.mp4.part"), withDestinationURL: second)
    try fs.linkItem(at: second, to: downloads.appendingPathComponent("link.iso.part"))
    let later = now.addingTimeInterval(120 * 86400)
    let whole = StorageCleanup(home: fakeHome, days: 7, now: later, wholeMac: true)
    let unchanged = StorageCleanup(home: fakeHome, days: 7, now: now, wholeMac: true)
    precondition(simulated.scan(cleaner: unchanged, isRunning: off, cancelled: { false }).candidates.isEmpty)
    let combined = simulated.scan(cleaner: whole, isRunning: off, cancelled: { false })
    let fragments = combined.candidates.filter(\.fragment)
    let userCaches = combined.candidates.filter { !$0.fragment }
    precondition(Set(userCaches.map { $0.source.label }) == ["Edge Beta", "날씨", "Mattermost", "VSCodium", "macOS 진단"])
    precondition(userCaches.count == 5 && userCaches.allSatisfy { $0.source.volume?.root == drive })
    precondition(Set(userCaches.filter(\.generatedCache).map { $0.source.label }) ==
      ["Edge Beta", "날씨", "Mattermost", "VSCodium"])
    precondition(!fragments.contains(where: \.generatedCache))
    precondition(!all.items.contains(where: \.generatedCache))
    precondition(Set(fragments.map(\.url.path)) ==
      Set([oldVideo, partialInstaller, partialTemp, extraInstaller].map(\.path)))
    precondition(fragments.filter { $0.source.volume?.root == extra }.count == 1)
    precondition(simulated.scan(cleaner: whole, isRunning: { $0 == "com.google.Chrome" },
      cancelled: { false }).candidates.allSatisfy { !$0.fragment })
    let midAge = StorageCleanup(home: fakeHome, days: 7, now: now.addingTimeInterval(45 * 86400), wholeMac: true)
    let mid = simulated.scan(cleaner: midAge, isRunning: off, cancelled: { false })
    precondition(mid.candidates.filter(\.fragment).count == 3)
    var moves = [URL]()
    func pretend(_ url: URL) throws { moves.append(url) }
    let installer = fragments.first { $0.url.path == extraInstaller.path }!
    let part = fragments.first { $0.url.path == oldVideo.path }!
    let dev = userCaches.first { $0.source.label == "VSCodium" }!
    precondition(regular.moveIfCurrent(part, isRunning: off, trash: pretend) == .changed)
    precondition(whole.moveIfCurrent(part, isRunning: { $0 == "org.mozilla.firefox" }, trash: pretend) == .running)
    precondition(whole.moveIfCurrent(dev, isRunning: { $0 == "com.vscodium" }, trash: pretend) == .running)
    precondition(whole.moveIfCurrent(installer, isRunning: off, trash: pretend) == .trashed)
    precondition(whole.moveIfCurrent(dev, isRunning: off, trash: pretend) == .trashed)
    precondition(whole.moveIfCurrent(part, isRunning: off, trash: pretend) == .trashed)
    // A project marker or replacement of the original file invalidates a review.
    try fixture(tree("Other/Downloads/.git"), "HEAD")
    precondition(whole.moveIfCurrent(installer, isRunning: off, trash: pretend) == .changed)
    try fs.moveItem(at: oldVideo, to: documents.appendingPathComponent("saved-video"))
    try fs.createSymbolicLink(at: oldVideo, withDestinationURL: second)
    precondition(whole.moveIfCurrent(part, isRunning: off, trash: pretend) == .changed)
    try fixture(dev.source.folder, ".git")
    precondition(whole.moveIfCurrent(dev, isRunning: off, trash: pretend) == .changed)
    let meeting = userCaches.first { $0.source.label == "Mattermost" }!
    try fs.setAttributes([.posixPermissions: 0o775], ofItemAtPath: meeting.source.folder.path)
    precondition(whole.moveIfCurrent(meeting, isRunning: off, trash: pretend) != .trashed)
    let protected = simulated.scan(cleaner: whole, isRunning: off, cancelled: { false })
    precondition(!protected.candidates.contains { ["VSCodium", "Mattermost"].contains($0.source.label) })
    precondition(moves.map(\.path) == [extraInstaller.path, dev.url.path, oldVideo.path])
    precondition(simulated.scan(cleaner: whole, isRunning: off, cancelled: { true }).stopped)
    #if FILEPLY_CLEANUP_UI_TESTS
    let chromeDev = try tree(library + "Caches/Google/Chrome Dev/Default/Cache/Cache_Data")
    for n in 1...55 {
      let file = chromeDev.appendingPathComponent(String(format: "%016x_0", n))
      try Data(repeating: 1, count: n).write(to: file)
    }
    let uiReport = simulated.scan(cleaner: whole, isRunning: off, cancelled: { false })
    CleanupWindow.checkCacheReview(uiReport, job: whole)
    #endif
    print("Mac checks passed with fixture app profiles, mock Trash and two simulated volumes.")
  }
}
