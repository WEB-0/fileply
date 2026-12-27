import AVFoundation
import AppKit
import ImageIO
import PDFKit
import UniformTypeIdentifiers

enum FileplyError: LocalizedError {
  case invalid(String)
  var errorDescription: String? {
    switch self {
    case .invalid(let description): description
    }
  }
}

func tr(_ ko: String, _ en: String) -> String {
  Locale.preferredLanguages.first?.hasPrefix("ko") == true ? ko : en
}

enum Action: Int, CaseIterable {
  case merge, png, jpeg, mp4

  var title: String {
    switch self {
    case .merge: tr("PDF 합치기", "Merge PDFs")
    case .png: tr("사진 → PNG", "Image → PNG")
    case .jpeg: tr("사진 → JPEG", "Image → JPEG")
    case .mp4: tr("동영상 → MP4 (용량 줄이기)", "Video → MP4 (medium quality)")
    }
  }
  var input: [UTType] {
    switch self {
    case .merge: [.pdf]
    case .png, .jpeg: [.image]
    case .mp4: [.movie]
    }
  }
  var output: UTType {
    switch self {
    case .merge: .pdf
    case .png: .png
    case .jpeg: .jpeg
    case .mp4: .mpeg4Movie
    }
  }

  // This entry point has no dependency on WebKit and never takes paths from a page.
  func convert(_ inputs: [URL], to dst: URL) async throws {
    guard let first = inputs.first, !FileManager.default.fileExists(atPath: dst.path) else {
      throw FileplyError.invalid(tr("새 저장 위치를 선택하세요.", "Choose a new destination."))
    }
    try Task.checkCancellation()
    switch self {
    case .merge:
      let result = PDFDocument()
      var sources: [PDFDocument] = []
      for file in inputs {
        guard let src = PDFDocument(url: file), !src.isLocked, src.allowsDocumentAssembly,
          src.pageCount > 0
        else {
          throw FileplyError.invalid(
            tr("합칠 수 없는 PDF입니다. ", "Cannot assemble PDF. ") + file.lastPathComponent)
        }
        sources.append(src)
        for i in 0..<src.pageCount {
          try Task.checkCancellation()
          guard let page = src.page(at: i)?.copy() as? PDFPage else {
            throw FileplyError.invalid(file.lastPathComponent)
          }
          result.insert(page, at: result.pageCount)
        }
      }
      guard result.write(to: dst), PDFDocument(url: dst)?.pageCount == result.pageCount else {
        throw FileplyError.invalid(tr("PDF 저장 실패", "PDF export failed"))
      }
    case .png, .jpeg:
      guard let src = CGImageSourceCreateWithURL(first as CFURL, nil),
        CGImageSourceGetCount(src) == 1,
        let info = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any],
        let w = info[kCGImagePropertyPixelWidth] as? Int,
        let h = info[kCGImagePropertyPixelHeight] as? Int, w > 0, h > 0, w <= 100_000_000 / h
      else {
        throw FileplyError.invalid(
          tr("1억 화소 이하의 단일 이미지를 선택하세요.", "Choose a single still image up to 100 MP."))
      }
      let options: [CFString: Any] = [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: max(w, h),
      ]
      guard let image = CGImageSourceCreateThumbnailAtIndex(src, 0, options as CFDictionary),
        let dest = CGImageDestinationCreateWithURL(
          dst as CFURL, output.identifier as CFString, 1, nil)
      else {
        throw FileplyError.invalid(first.lastPathComponent)
      }
      let attrs: [CFString: Any] = [
        kCGImageDestinationLossyCompressionQuality: 0.9,
        kCGImageDestinationBackgroundColor: CGColor(gray: 1, alpha: 1),
      ]
      CGImageDestinationAddImage(dest, image, attrs as CFDictionary)
      guard CGImageDestinationFinalize(dest) else {
        throw FileplyError.invalid(tr("이미지 저장 실패", "Image export failed"))
      }
    case .mp4:
      let asset = AVURLAsset(url: first)
      guard try await !asset.loadTracks(withMediaType: .video).isEmpty,
        let session = AVAssetExportSession(
          asset: asset, presetName: AVAssetExportPresetMediumQuality),
        session.supportedFileTypes.contains(.mp4)
      else {
        throw FileplyError.invalid(
          tr("MP4로 내보낼 수 없는 영상입니다.", "This video cannot be exported to MP4."))
      }
      session.shouldOptimizeForNetworkUse = true
      try await session.export(to: dst, as: .mp4)
    }
    try Task.checkCancellation()
  }
}
