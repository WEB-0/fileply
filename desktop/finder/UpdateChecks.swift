import Foundation

// No access to live preferences, updater state, network, or Finder. All inputs
// are explicit fixtures and the cache is unique to this process.
enum UpdateChecks {
  enum Issue: Error { case unexpectedAcceptance, state, usage }

  private static func rejects<T>(_ block: () throws -> T) throws {
    do { _ = try block() }
    catch UpdateManifest.Failure.invalid { return }
    catch UpdateManifest.Failure.rollback { return }
    throw Issue.unexpectedAcceptance
  }

  static func verify(_ args: [String]) throws -> WebSnapshot {
    guard args.count >= 3 else { throw Issue.usage }
    let dir = URL(fileURLWithPath: args[2], isDirectory: true)
    let fixture = try WebCache.fixture(dir)
    let header = fixture.manifest
    let body = try WebCache.read(dir.appendingPathComponent("site.bin"), limit: header.size)
    let cache = WebCache(folder: FileManager.default.temporaryDirectory
        .appendingPathComponent("Fileply-Update-Check-" + UUID().uuidString, isDirectory: true))
    defer { try? FileManager.default.removeItem(at: cache.folder) }

    var forged = header.wire
    let index = forged.count - 5
    forged[index] = forged[index] == 65 ? 66 : 65
    try rejects { try UpdateManifest(forged) }
    try rejects { try UpdateManifest(header.wire.dropLast()) }
    var damaged = body
    damaged[damaged.count - 1] ^= 1
    try rejects { try cache.install(header, payload: damaged) }
    try cache.install(header, payload: body)
    let restored = try cache.current()
    guard restored.manifest.wire == header.wire, restored.files == fixture.files,
      try !cache.shouldFetch(header, active: restored)
    else { throw Issue.state }
    try rejects { try cache.install(header, payload: damaged) }
    guard try cache.current().manifest.wire == header.wire else { throw Issue.state }

    for invalid in [
      "js/../bad.js", "js//file.js", "js/.git/web.js", "js/NuL.txt", "js/CoM1.txt", "assets/a.",
      "js/hack.exe", "css/test.ps1", "/index.html", "assets/ol\\d.js", "scripts/desktop-site.py",
    ] {
      guard !WebSnapshot.allowedPath(invalid) else { throw Issue.unexpectedAcceptance }
    }
    if args[1] == "--verify-update-rollback" {
      guard args.count == 4 else { throw Issue.usage }
      let old = try WebCache.fixture(URL(fileURLWithPath: args[3], isDirectory: true))
      guard old.manifest.revision < header.revision else { throw Issue.usage }
      try rejects { try cache.shouldFetch(old.manifest, active: restored) }
      try damaged.write(to: cache.folder.appendingPathComponent("current.bin"))
      try rejects { try cache.current() }
      try rejects { try cache.shouldFetch(old.manifest, active: nil) }
      guard try cache.shouldFetch(header, active: nil) else { throw Issue.state }
      print("Rollback rejected before and after snapshot corruption")
    }
    print("Verified snapshot r\(header.revision), \(restored.files.count) files, signed cache and tamper checks")
    return restored
  }
}
