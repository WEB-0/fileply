import CryptoKit
import Foundation
import Security

// An application release uses a separate, pinned key. A workspace signature,
// a URL supplied by the website, or an arbitrary download cannot authorize it.
struct NativeRelease: Sendable {
  enum Failure: Error { case invalid, unavailable, notInstalled, replacement, recovery, turnedOff }
  static let limit = 64 * 1024 * 1024
  static let build = Int64(Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "") ?? 0
  let revision: Int64
  let length: Int
  let digest: String

  init(_ data: Data) throws {
    guard data.count <= 1024, let text = String(data: data, encoding: .ascii) else { throw Failure.invalid }
    let lines = text.split(separator: "\n", omittingEmptySubsequences: false)
    guard lines.count == 7, lines[0] == "Fileply-App-v1", lines[1] == "mac", lines[6].isEmpty,
      let revision = UpdateManifest.number(lines[2], limit: Int64(Int32.max)), revision >= 220,
      let count = UpdateManifest.number(lines[3], limit: Int64(Self.limit)),
      lines[4].utf8.count == 64, lines[4].utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) }),
      lines[5].utf8.count == 512, let signature = Data(base64Encoded: String(lines[5])),
      signature.count == 384, signature.base64EncodedString() == lines[5],
      let keyFile = Bundle.main.url(forResource: "native", withExtension: "der")
    else { throw Failure.invalid }
    let attributes: [CFString: Any] = [
      kSecAttrKeyType: kSecAttrKeyTypeRSA, kSecAttrKeyClass: kSecAttrKeyClassPublic,
      kSecAttrKeySizeInBits: 3072,
    ]
    let message = data.prefix(data.count - lines[5].utf8.count - 1)
    let encoded = try Data(contentsOf: keyFile)
    guard let key = SecKeyCreateWithData(encoded as CFData, attributes as CFDictionary, nil),
      SecKeyGetBlockSize(key) == 384,
      SecKeyVerifySignature(key, .rsaSignatureMessagePKCS1v15SHA256, message as CFData,
        signature as CFData, nil)
    else { throw Failure.invalid }
    self.revision = revision
    length = Int(count)
    digest = String(lines[4])
  }

  static func shouldDownload(_ revision: Int64, after available: Int64, automatic: Bool) throws -> Bool {
    guard available >= 220, revision >= available else { throw Failure.invalid }
    if revision == available { return false }
    guard automatic else { throw Failure.turnedOff }
    return true
  }

  func verify(_ bytes: Data) throws {
    guard bytes.count == length, Self.hash(bytes) == digest else { throw Failure.invalid }
  }

  static func hash(_ bytes: Data) -> String {
    SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined()
  }
}

struct NativePackage: Sendable {
  let release: NativeRelease
  let image: Data

  init(_ release: NativeRelease, _ image: Data) throws {
    try release.verify(image)
    self.release = release
    self.image = image
  }
}

@MainActor final class NativeUpdates {
  private(set) var pending: NativePackage?
  private var request: Task<Void, Never>?
  private var timer: Timer?
  var changed: ((String, Bool, Bool) -> Void)?
  private var defaults: UserDefaults { .standard }
  var automatic: Bool { !defaults.bool(forKey: "disableAppUpdates") }

  private func show(_ text: String) {
    changed?(text, request != nil, automatic)
  }

  func start() {
    if automatic { check() } else { show("앱 자동 업데이트 꺼짐") }
    timer = Timer.scheduledTimer(withTimeInterval: 6 * 3600, repeats: true) { [weak self] _ in
      MainActor.assumeIsolated {
        if self?.automatic == true { self?.check() }
      }
    }
    timer?.tolerance = 60
  }

  func toggle() {
    if automatic {
      defaults.set(true, forKey: "disableAppUpdates")
      request?.cancel()
      request = nil
      pending = nil
      show("앱 자동 업데이트 꺼짐")
    } else {
      defaults.set(false, forKey: "disableAppUpdates")
      check()
    }
  }

  func check(manual: Bool = false) {
    guard request == nil else { return }
    request = Task {
      do {
        let failed = manual ? 0 : defaults.integer(forKey: "appUpdateFailedBuild")
        let next = try await UpdateTransport().native(
          after: pending?.release.revision ?? NativeRelease.build, skipping: Int64(failed), automatic: automatic)
        guard !Task.isCancelled else { return }
        if let next { pending = next }
        request = nil
        show(pending != nil ? "앱을 종료하면 업데이트됩니다" : "Fileply 앱 최신 상태")
      } catch {
        guard !Task.isCancelled else { return }
        request = nil
        if let failure = error as? NativeRelease.Failure, failure == .notInstalled {
          show("응용 프로그램에 Fileply를 옮겨 주세요")
        } else if let failure = error as? NativeRelease.Failure, failure == .turnedOff {
          show("새 앱이 있어요 · 앱 자동 업데이트를 켜세요")
        } else if let failure = error as? NativeRelease.Failure, failure == .replacement {
          show("앱 설치 실패 · 업데이트를 다시 확인하세요")
        } else {
          show(pending == nil ? "앱 업데이트 확인 실패" : "종료 시 확인한 업데이트 적용")
        }
      }
    }
    show("앱 업데이트 확인 중…")
  }

  func stop() {
    timer?.invalidate()
    request?.cancel()
    request = nil
  }
}
