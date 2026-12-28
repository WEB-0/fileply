import Foundation

// The launch path for installation is always Bundle.main. No path from a
// manifest, website or command line may select the application to overwrite.
enum NativeInstaller {
  typealias Failure = NativeRelease.Failure
  private static let fs = FileManager.default

  static func checkLocation() throws {
    let app = Bundle.main.bundleURL
    let parent = app.deletingLastPathComponent()
    let home = fs.homeDirectoryForCurrentUser.appendingPathComponent("Applications")
    guard app.lastPathComponent == "Fileply.app",
      parent.path == "/Applications" || parent.path == home.path,
      app.resolvingSymlinksInPath().path == app.path,
      fs.isWritableFile(atPath: parent.path), fs.isWritableFile(atPath: app.path),
      geteuid() != 0, try identity(app).st_uid == geteuid()
    else { throw Failure.notInstalled }
  }

  static func install(_ package: NativePackage) throws {
    try checkLocation()
    guard package.release.revision > NativeRelease.build, NativeRelease.build >= 220 else {
      throw Failure.invalid
    }
    let target = Bundle.main.bundleURL
    try withCandidate(package, parent: target.deletingLastPathComponent()) { candidate, fingerprint in
      try checkLocation()
      try exchange(candidate, target, fingerprint: fingerprint,
        old: NativeRelease.build, new: package.release.revision)
    }
  }

  private static func identity(_ item: URL) throws -> stat {
    var info = stat()
    guard lstat(item.path, &info) == 0, info.st_mode & S_IFMT == S_IFDIR else {
      throw Failure.invalid
    }
    return info
  }

  private static func run(_ path: String, _ args: [String], timeout: Int = 25) throws {
    let task = Process()
    task.executableURL = URL(fileURLWithPath: path)
    task.arguments = args
    task.standardInput = FileHandle.nullDevice
    task.standardOutput = FileHandle.nullDevice
    task.standardError = FileHandle.nullDevice
    task.environment = ["PATH": "/usr/bin:/bin:/usr/sbin:/sbin", "HOME": NSHomeDirectory()]
    let done = DispatchSemaphore(value: 0)
    task.terminationHandler = { _ in done.signal() }
    try task.run()
    guard done.wait(timeout: .now() + .seconds(timeout)) == .success else {
      if task.isRunning { task.terminate() }
      throw Failure.unavailable
    }
    guard task.terminationReason == .exit, task.terminationStatus == 0 else {
      throw Failure.invalid
    }
  }

  private static func appIdentity(_ app: URL, build: Int64) throws {
    _ = try identity(app)
    let plist = try WebCache.read(app.appendingPathComponent("Contents/Info.plist"), limit: 131072)
    guard let info = try PropertyListSerialization.propertyList(from: plist, format: nil) as? [String: Any],
      info["CFBundleIdentifier"] as? String == "kr.fileply.desktop",
      info["CFBundleExecutable"] as? String == "Fileply",
      info["CFBundlePackageType"] as? String == "APPL",
      info["CFBundleVersion"] as? String == String(build),
      let key = Bundle.main.url(forResource: "native", withExtension: "der"),
      try WebCache.read(app.appendingPathComponent("Contents/Resources/native.der"), limit: 4096)
        == WebCache.read(key, limit: 4096)
    else { throw Failure.invalid }
    try run("/usr/bin/codesign", ["--verify", "--strict", "--deep", "--all-architectures", app.path])
  }

  // Bind the writable copy to the authenticated read-only image. A valid ad-hoc
  // signature alone is not proof of who published a bundle.
  private static func fingerprint(_ app: URL) throws -> [String: String] {
    _ = try identity(app)
    var files = [String: String]()
    var total = 0
    func scan(_ directory: URL, depth: Int) throws {
      guard depth <= 20 else { throw Failure.invalid }
      for item in try fs.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil) {
        let name = String(item.path.dropFirst(app.path.count + 1))
        var info = stat()
        guard files.count < 8192, lstat(item.path, &info) == 0,
          (info.st_mode & 0o6002) == 0 else { throw Failure.invalid }
        switch info.st_mode & S_IFMT {
        case S_IFDIR:
          files[name] = "directory"
          try scan(item, depth: depth + 1)
        case S_IFREG:
          guard info.st_nlink == 1, info.st_size >= 0, info.st_size <= NativeRelease.limit else {
            throw Failure.invalid
          }
          total += Int(info.st_size)
          guard total <= 256 * 1024 * 1024 else { throw Failure.invalid }
          let data = try WebCache.read(item, limit: NativeRelease.limit)
          files[name] = String(info.st_mode & 0o111) + ":" + NativeRelease.hash(data)
        default: throw Failure.invalid
        }
      }
    }
    try scan(app, depth: 0)
    return files
  }

  private static func verifyCopy(_ app: URL, _ expected: [String: String], build: Int64) throws {
    guard try fingerprint(app) == expected else { throw Failure.invalid }
    try appIdentity(app, build: build)
    try run(app.appendingPathComponent("Contents/MacOS/Fileply").path, ["--self-test"], timeout: 12)
  }

  private static func scratch(_ parent: URL) throws -> URL {
    let folder = parent.appendingPathComponent(".fileply-update-" + UUID().uuidString, isDirectory: true)
    try fs.createDirectory(at: folder, withIntermediateDirectories: false,
      attributes: [.posixPermissions: 0o700])
    return folder
  }

  private static func withCandidate(_ package: NativePackage, parent: URL,
    body: (URL, [String: String]) throws -> Void) throws
  {
    try package.release.verify(package.image)
    let stage = try scratch(parent)
    var preserve = false
    defer { if !preserve { try? fs.removeItem(at: stage) } }
    let image = stage.appendingPathComponent("Fileply.dmg")
    try package.image.write(to: image, options: .withoutOverwriting)
    try package.release.verify(WebCache.read(image, limit: NativeRelease.limit))
    let mount = stage.appendingPathComponent("volume", isDirectory: true)
    try fs.createDirectory(at: mount, withIntermediateDirectories: false)
    let source = mount.appendingPathComponent("Fileply.app", isDirectory: true)
    let copy = stage.appendingPathComponent("Fileply.app", isDirectory: true)
    let expected: [String: String]
    do {
      // Never alter quarantine flags, request elevation, or suppress a platform check.
      try run("/usr/bin/hdiutil",
        ["attach", "-readonly", "-nobrowse", "-noautoopen", "-mountpoint", mount.path, image.path])
      do {
        let volume = try mount.resourceValues(forKeys: [.volumeIsReadOnlyKey])
        guard volume.volumeIsReadOnly == true else { throw Failure.invalid }
        expected = try fingerprint(source)
        try appIdentity(source, build: package.release.revision)
        try fs.copyItem(at: source, to: copy)
      } catch {
        try? run("/usr/bin/hdiutil", ["detach", mount.path])
        throw error
      }
      try run("/usr/bin/hdiutil", ["detach", mount.path])
      try verifyCopy(copy, expected, build: package.release.revision)
      try body(copy, expected)
    } catch {
      // Do not remove a backup if even a rollback failed. Never recursively
      // clean a directory with a volume still mounted below it.
      if let failure = error as? Failure, failure == .recovery { preserve = true }
      if let volume = try? identity(mount), volume.st_dev != (try? identity(stage).st_dev) {
        preserve = true
      }
      throw error
    }
  }

  private static func exchange(_ candidate: URL, _ target: URL, fingerprint expected: [String: String],
    old: Int64, new: Int64, simulateFailure: Bool = false) throws
  {
    let lock = open(target.path, O_DIRECTORY | O_RDONLY | O_NOFOLLOW | O_CLOEXEC)
    guard lock >= 0 else { throw Failure.unavailable }
    defer { close(lock) }
    var before = stat()
    guard flock(lock, LOCK_EX | LOCK_NB) == 0, fstat(lock, &before) == 0,
      try identity(candidate).st_dev == before.st_dev
    else { throw Failure.unavailable }
    try appIdentity(target, build: old)
    guard try fingerprint(candidate) == expected,
      try identity(target).st_ino == before.st_ino
    else { throw Failure.invalid }
    let replacement = try identity(candidate)
    // Atomic exchange leaves a complete bootable bundle at the original path,
    // even if the process is interrupted. No delete-and-copy fallback.
    guard renamex_np(candidate.path, target.path, UInt32(RENAME_SWAP)) == 0 else {
      throw Failure.replacement
    }
    do {
      if simulateFailure { throw Failure.replacement }
      try verifyCopy(target, expected, build: new)
    } catch {
      guard (try? identity(candidate).st_ino) == before.st_ino,
        (try? identity(target).st_ino) == replacement.st_ino,
        renamex_np(candidate.path, target.path, UInt32(RENAME_SWAP)) == 0
      else { throw Failure.recovery }
      throw Failure.replacement
    }
  }

  // The only CLI mode is an isolated test. Its two arguments are read-only
  // inputs. Neither can specify a destination, executable or update URL.
  static func test(_ manifest: URL, _ image: URL) throws {
    let raw = try WebCache.read(manifest, limit: 1024)
    let release = try NativeRelease(raw)
    guard release.revision == NativeRelease.build, NativeRelease.build >= 220 else {
      throw Failure.invalid
    }
    var forged = raw
    forged[forged.count - 8] ^= 1
    guard (try? NativeRelease(forged)) == nil else { throw Failure.invalid }
    let data = try WebCache.read(image, limit: NativeRelease.limit)
    let package = try NativePackage(release, data)
    var corrupt = data
    corrupt[corrupt.count - 1] ^= 1
    guard (try? NativePackage(release, corrupt)) == nil else { throw Failure.invalid }
    let root = try scratch(fs.temporaryDirectory)
    defer { try? fs.removeItem(at: root) }
    try withCandidate(package, parent: root) { candidate, expected in
      let target = root.appendingPathComponent("Fileply.app", isDirectory: true)
      try fs.copyItem(at: candidate, to: target)
      let original = try identity(target).st_ino
      let replacement = try identity(candidate).st_ino
      let build = release.revision
      do {
        try exchange(candidate, target, fingerprint: expected, old: build, new: build, simulateFailure: true)
        throw Failure.invalid
      } catch Failure.replacement {
        guard try identity(target).st_ino == original else { throw Failure.invalid }
      }
      try exchange(candidate, target, fingerprint: expected, old: build, new: build)
      guard try identity(target).st_ino == replacement, try identity(candidate).st_ino == original else {
        throw Failure.invalid
      }
    }
    print("Verified signed Mac DMG build \(release.revision), atomic swap, rollback and tamper protection")
  }
}
