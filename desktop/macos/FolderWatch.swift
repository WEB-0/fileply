import Foundation
import UniformTypeIdentifiers

// A user-initiated watch is independent of the WebKit page. No folder
// bookmarks or filenames are persisted across launches.
actor FolderWatch {
  struct Stamp: Equatable {
    let bytes: Int
    let modified: Date
    let number: UInt64
  }
  private let input: URL
  private let output: URL
  private let action: Action
  private var observed: [URL: Stamp] = [:]
  private var processed: [URL: Stamp] = [:]
  private(set) var failures = 0
  private(set) var saved = 0

  init(_ src: URL, _ dst: URL, _ action: Action) throws {
    let input = src.resolvingSymlinksInPath().standardizedFileURL
    let output = dst.resolvingSymlinksInPath().standardizedFileURL
    func contains(_ a: URL, _ b: URL) throws -> Bool {
      var rel: FileManager.URLRelationship = .other
      try FileManager.default.getRelationship(&rel, ofDirectoryAt: a, toItemAt: b)
      return rel != .other
    }
    guard action != .merge, try !contains(input, output), try !contains(output, input) else {
      throw FileplyError.invalid(
        tr(
          "서로 포함되지 않는 별도 폴더를 골라 주세요.", "Select two separate folders that do not contain each other."
        ))
    }
    self.input = input
    self.output = output
    self.action = action
  }

  private func stamp(_ u: URL) throws -> Stamp? {
    let attrs = try FileManager.default.attributesOfItem(atPath: u.path)
    guard attrs[.type] as? FileAttributeType == .typeRegular,
      let size = attrs[.size] as? Int, size > 0,
      let time = attrs[.modificationDate] as? Date,
      let number = attrs[.systemFileNumber] as? NSNumber
    else { return nil }
    return Stamp(bytes: size, modified: time, number: number.uint64Value)
  }

  func scan() async throws -> (Int, Int) {
    let fm = FileManager.default
    guard input.resolvingSymlinksInPath().standardizedFileURL.path == input.path,
      output.resolvingSymlinksInPath().standardizedFileURL.path == output.path
    else {
      throw FileplyError.invalid(tr("폴더 위치가 바뀌었어요.", "A folder moved."))
    }
    let files = try fm.contentsOfDirectory(
      at: input, includingPropertiesForKeys: nil, options: .skipsHiddenFiles)
    guard files.count <= 10000 else {
      throw FileplyError.invalid(
        tr("폴더 안의 항목을 1만 개 이하로 줄여 주세요.", "Choose a folder with up to 10,000 entries."))
    }
    var next: [URL: Stamp] = [:]
    for url in files {
      try Task.checkCancellation()
      guard let type = UTType(filenameExtension: url.pathExtension),
        type.conforms(to: action.input[0])
      else { continue }
      do {
        guard let key = try stamp(url) else { continue }
        next[url] = key
        // Wait for matching observations, then check again before publishing.
        guard observed[url] == key, processed[url] != key else { continue }
        let name =
          String(url.deletingPathExtension().lastPathComponent.prefix(40))
          + "-" + UUID().uuidString.prefix(10) + "."
          + (action.output.preferredFilenameExtension ?? "out")
        let dest = output.appendingPathComponent(name)
        let dir = try fm.url(
          for: .itemReplacementDirectory, in: .userDomainMask, appropriateFor: dest, create: true)
        defer { try? fm.removeItem(at: dir) }
        let tmp = dir.appendingPathComponent(name)
        try await action.convert([url], to: tmp)
        try Task.checkCancellation()
        guard try stamp(url) == key else { continue }
        try fm.moveItem(at: tmp, to: dest)
        processed[url] = key
        saved += 1
      } catch {
        try Task.checkCancellation()
        failures += 1
        processed[url] = next[url]
      }
    }
    observed = next
    processed = processed.filter { next[$0.key] != nil }
    return (saved, failures)
  }
}
