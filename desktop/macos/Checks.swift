import AVFoundation
import AppKit
import PDFKit

@main struct Checks {
  static func main() async throws {
    let fm = FileManager.default
    let dir = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try fm.createDirectory(at: dir, withIntermediateDirectories: true)
    defer { try? fm.removeItem(at: dir) }
    func file(_ name: String) -> URL { dir.appendingPathComponent(name) }
    let logo = URL(fileURLWithPath: CommandLine.arguments[1])
    try await Action.jpeg.convert([logo], to: file("test.jpg"))
    try await Action.png.convert([file("test.jpg")], to: file("test.png"))
    guard let image = NSImage(contentsOf: file("test.png")), let page = PDFPage(image: image) else {
      fatalError()
    }
    let doc = PDFDocument()
    doc.insert(page, at: 0)
    precondition(doc.write(to: file("src.pdf")))
    try await Action.merge.convert([file("src.pdf"), file("src.pdf")], to: file("double.pdf"))
    precondition(PDFDocument(url: file("double.pdf"))?.pageCount == 2)
    do {
      try await Action.png.convert([logo], to: file("test.jpg"))
      fatalError("overwrote result")
    } catch is FileplyError {}
    let src = file("input")
    let dst = file("output")
    for d in [src, dst, src.appendingPathComponent("child")] {
      try fm.createDirectory(at: d, withIntermediateDirectories: false)
    }
    for invalid in [src, src.appendingPathComponent("child")] {
      do {
        _ = try FolderWatch(src, invalid, .jpeg)
        fatalError("nested watch")
      } catch is FileplyError {}
    }
    let original = src.appendingPathComponent("source.png")
    try fm.copyItem(at: logo, to: original)
    try fm.createSymbolicLink(at: src.appendingPathComponent("other.png"), withDestinationURL: logo)
    try fm.copyItem(at: logo, to: src.appendingPathComponent("child/internal.png"))
    let watcher = try FolderWatch(src, dst, .jpeg)
    func expect(_ n: Int) async throws {
      let (done, failed) = try await watcher.scan()
      let files = try fm.contentsOfDirectory(atPath: dst.path)
      precondition(done == n && failed == 0 && files.count == n)
    }
    try await expect(0)
    try await expect(1)
    try await expect(1)
    try fm.setAttributes(
      [.modificationDate: Date(timeIntervalSinceNow: -5)], ofItemAtPath: original.path)
    try await expect(1)
    try await expect(2)
    print("Watch checks passed (stable, unchanged, changed, nested and linked files)")
    let writer = try AVAssetWriter(outputURL: file("movie.mov"), fileType: .mov)
    let input = AVAssetWriterInput(
      mediaType: .video,
      outputSettings: [
        AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: 320, AVVideoHeightKey: 240,
      ])
    let frames = AVAssetWriterInputPixelBufferAdaptor(
      assetWriterInput: input, sourcePixelBufferAttributes: nil)
    writer.add(input)
    precondition(writer.startWriting())
    writer.startSession(atSourceTime: .zero)
    for i in 0..<12 {
      var pixel: CVPixelBuffer?
      CVPixelBufferCreate(nil, 320, 240, kCVPixelFormatType_32BGRA, nil, &pixel)
      let px = pixel!
      CVPixelBufferLockBaseAddress(px, [])
      memset(CVPixelBufferGetBaseAddress(px), Int32(16 * i), CVPixelBufferGetBytesPerRow(px) * 240)
      CVPixelBufferUnlockBaseAddress(px, [])
      while !input.isReadyForMoreMediaData && writer.status == .writing {
        try await Task.sleep(for: .milliseconds(10))
      }
      precondition(frames.append(px, withPresentationTime: CMTime(value: Int64(i), timescale: 12)))
    }
    input.markAsFinished()
    await writer.finishWriting()
    try await Action.mp4.convert([file("movie.mov")], to: file("test.mp4"))
    let movie = AVURLAsset(url: file("test.mp4"))
    let duration = try await movie.load(.duration)
    precondition(duration.seconds > 0.8)
    print("Native checks passed (JPEG, PNG, PDF, MP4 and overwrite protection)")
  }
}
