import CryptoKit
import Foundation
import Security

// Fileply-Web-v1. All untrusted input has a hard byte limit, even before
// authentication. Only the public key in the native app may authorize a site.
struct UpdateManifest: Sendable {
  static let magic = "Fileply-Web-v1"
  static let floor: Int64 = 1_798_427_405
  static let maxSize = 1024
  static let maxPayload = 32 * 1024 * 1024
  enum Failure: Error { case invalid, rollback, storage }

  let wire: Data
  let revision: Int64
  let size: Int
  let digest: String

  static func number(_ raw: Substring, limit: Int64) -> Int64? {
    guard let n = Int64(raw), n > 0, n <= limit, String(n) == raw else { return nil }
    return n
  }

  init(_ bytes: Data) throws {
    guard bytes.count <= Self.maxSize, let text = String(data: bytes, encoding: .ascii)
    else { throw Failure.invalid }
    let lines = text.split(separator: "\n", omittingEmptySubsequences: false)
    guard lines.count == 6, lines.last == "", lines[0] == Self.magic,
      let revision = Self.number(lines[1], limit: Int64.max), revision >= Self.floor,
      let length = Self.number(lines[2], limit: Int64(Self.maxPayload)),
      lines[3].utf8.count == 64,
      lines[3].utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) }),
      let signature = Data(base64Encoded: String(lines[4])), signature.count == 384,
      signature.base64EncodedString() == lines[4],
      let keyURL = Bundle.main.url(forResource: "public", withExtension: "der")
    else { throw Failure.invalid }
    let attributes: [CFString: Any] = [
      kSecAttrKeyType: kSecAttrKeyTypeRSA, kSecAttrKeyClass: kSecAttrKeyClassPublic,
      kSecAttrKeySizeInBits: 3072,
    ]
    let encoded = try Data(contentsOf: keyURL)
    let signed = bytes.prefix(bytes.count - lines[4].utf8.count - 1)
    guard let key = SecKeyCreateWithData(encoded as CFData, attributes as CFDictionary, nil),
      SecKeyGetBlockSize(key) == 384,
      SecKeyVerifySignature(key, .rsaSignatureMessagePKCS1v15SHA256, signed as CFData,
        signature as CFData, nil)
    else { throw Failure.invalid }
    wire = bytes
    self.revision = revision
    size = Int(length)
    digest = String(lines[3])
  }
}

struct WebSnapshot: Sendable {
  let manifest: UpdateManifest
  // No files from a mutable directory. After a check, old WKWebViews retain
  // their original bytes and only newly opened windows use the new dictionary.
  let files: [String: Data]

  private static let top: Set<String> = [
    "index.html", "manifest.webmanifest", "sw.js", "favicon.svg",
  ]
  private static let folders: Set<String> = ["js", "css", "assets", "vendor", "about", "stamp"]
  private static let allowed: Set<String> = [
    "js", "css", "png", "webp", "svg", "woff2", "wasm", "html", "txt", "json", "mjs", "woff", "ttf",
  ]
  private static let required: Set<String> = [
    "index.html", "js/app.js", "css/app.css", "js/launch-files.js",
  ]
  private static let reserved: Set<String> = Set(
    ["CON", "PRN", "AUX", "NUL"] + (1...9).flatMap { ["COM\($0)", "LPT\($0)"] })

  static func allowedPath(_ path: String) -> Bool {
    if top.contains(path) { return true }
    let parts = path.split(separator: "/", omittingEmptySubsequences: false)
    guard path.utf8.count <= 180, parts.count >= 2, folders.contains(String(parts[0])),
      let leaf = parts.last, let dot = leaf.lastIndex(of: "."),
      allowed.contains(String(leaf[leaf.index(after: dot)...]))
    else { return false }
    for part in parts {
      guard part.first != "." && part.first != "-" && !part.isEmpty && part.last != ".",
        part.utf8.allSatisfy({ byte in
          (48...57).contains(byte) || (65...90).contains(byte) || (97...122).contains(byte)
            || byte == 95 || byte == 45 || byte == 46
        }),
        !reserved.contains(part.prefix(while: { $0 != "." }).uppercased())
      else { return false }
    }
    return true
  }

  init(_ manifest: UpdateManifest, _ payload: Data) throws {
    guard payload.count == manifest.size,
      SHA256.hash(data: payload).map({ String(format: "%02x", $0) }).joined() == manifest.digest
    else { throw UpdateManifest.Failure.invalid }
    let prefix = Data((UpdateManifest.magic + "\n").utf8)
    guard payload.starts(with: prefix) else { throw UpdateManifest.Failure.invalid }
    var index = payload.startIndex + prefix.count
    var names = Set<String>()
    var files = [String: Data]()
    while index < payload.endIndex {
      guard files.count < 2048,
        let newline = payload[index...].prefix(190).firstIndex(of: 10),
        let line = String(data: payload[index..<newline], encoding: .ascii),
        let space = line.firstIndex(of: " "),
        let length = UpdateManifest.number(line[line.index(after: space)...], limit: 16_777_216),
        Int(length) <= payload.endIndex - newline - 1
      else { throw UpdateManifest.Failure.invalid }
      let path = String(line[..<space])
      guard Self.allowedPath(path), names.insert(path.lowercased()).inserted
      else { throw UpdateManifest.Failure.invalid }
      index = newline + 1 + Int(length)
      files[path] = payload.subdata(in: (newline + 1)..<index)
    }
    guard Self.required.isSubset(of: files.keys) else { throw UpdateManifest.Failure.invalid }
    self.manifest = manifest
    self.files = files
  }
}

struct WebCache: Sendable {
  let folder: URL
  private var receipt: URL { folder.appendingPathComponent("highest.txt") }
  private var archive: URL { folder.appendingPathComponent("current.bin") }

  // A signed manifest is kept separately, too. If the large snapshot becomes
  // corrupt, do not go below the last accepted revision, even after restarting.
  private var watermark: UpdateManifest? {
    try? UpdateManifest(Self.read(receipt, limit: UpdateManifest.maxSize))
  }

  static func read(_ file: URL, limit: Int) throws -> Data {
    let fd = open(file.path, O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK)
    guard fd >= 0 else { throw UpdateManifest.Failure.storage }
    let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
    defer { try? handle.close() }
    var status = stat()
    guard fstat(fd, &status) == 0, (status.st_mode & S_IFMT) == S_IFREG,
      status.st_size > 0, status.st_size <= limit,
      let bytes = try handle.read(upToCount: limit + 1), bytes.count == status.st_size
    else { throw UpdateManifest.Failure.storage }
    return bytes
  }

  static func fixture(_ path: URL) throws -> WebSnapshot {
    let header = try read(path.appendingPathComponent("manifest.txt"), limit: UpdateManifest.maxSize)
    let manifest = try UpdateManifest(header)
    return try WebSnapshot(manifest, read(path.appendingPathComponent("site.bin"), limit: manifest.size))
  }

  func current() throws -> WebSnapshot {
    let bytes = try Self.read(archive, limit: UpdateManifest.maxSize + UpdateManifest.maxPayload)
    let lines = bytes.prefix(UpdateManifest.maxSize).indices.lazy.filter { bytes[$0] == 10 }.prefix(5)
    guard let lf = lines.last else { throw UpdateManifest.Failure.invalid }
    let header = try UpdateManifest(bytes.prefix(lf + 1))
    if let last = watermark {
      guard header.revision > last.revision || header.wire == last.wire
      else { throw UpdateManifest.Failure.rollback }
    }
    return try WebSnapshot(header, bytes.dropFirst(lf + 1))
  }

  func shouldFetch(_ header: UpdateManifest, active: WebSnapshot?) throws -> Bool {
    if let last = watermark {
      guard header.revision > last.revision || header.wire == last.wire
      else { throw UpdateManifest.Failure.rollback }
    }
    if let active {
      if header.wire == active.manifest.wire { return false }
      guard header.revision > active.manifest.revision else { throw UpdateManifest.Failure.rollback }
    }
    return true
  }

  @discardableResult
  func install(_ header: UpdateManifest, payload: Data) throws -> WebSnapshot {
    let snapshot = try WebSnapshot(header, payload)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true,
      attributes: [.posixPermissions: 0o700])
    // Two running copies must not overwrite a newer release with a slower download.
    let fd = open(folder.path, O_RDONLY | O_DIRECTORY | O_CLOEXEC | O_NOFOLLOW)
    guard fd >= 0 else { throw UpdateManifest.Failure.storage }
    defer { close(fd) }
    guard flock(fd, LOCK_EX) == 0 else { throw UpdateManifest.Failure.storage }
    let previous = try? current()
    if try !shouldFetch(header, active: previous), let previous { return previous }
    try (header.wire + payload).write(to: archive, options: .atomic)
    try header.wire.write(to: receipt, options: .atomic)
    return snapshot
  }
}
