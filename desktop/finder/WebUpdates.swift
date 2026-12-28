import Foundation

// Requests are fixed in native code. Web content cannot choose
// a destination, request an update, or read the updater's private storage.
final class UpdateTransport: NSObject, URLSessionTaskDelegate {
  private let session: URLSession
  private static let base = "https://fileply.kr/"

  override init() {
    let config = URLSessionConfiguration.ephemeral
    config.requestCachePolicy = .reloadIgnoringLocalCacheData
    config.urlCache = nil
    config.urlCredentialStorage = nil
    config.httpCookieStorage = nil
    config.httpShouldSetCookies = false
    config.timeoutIntervalForRequest = 15
    config.timeoutIntervalForResource = 90
    session = URLSession(configuration: config)
    super.init()
  }
  deinit { session.invalidateAndCancel() }

  func urlSession(_ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
    completionHandler: @escaping @Sendable (URLRequest?) -> Void)
  {
    completionHandler(nil)
  }
  func urlSession(_ session: URLSession, task: URLSessionTask,
    didReceive challenge: URLAuthenticationChallenge,
    completionHandler: @escaping @Sendable (URLSession.AuthChallengeDisposition, URLCredential?) -> Void)
  {
    // Never supply credentials and never bypass the platform's TLS validation.
    completionHandler(challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust
      ? .performDefaultHandling : .cancelAuthenticationChallenge, nil)
  }

  private func get(_ name: String, limit: Int) async throws -> Data {
    let url = URL(string: Self.base + name)!
    var request = URLRequest(url: url)
    request.setValue("no-cache", forHTTPHeaderField: "Cache-Control")
    request.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
    let (bytes, response) = try await session.bytes(for: request, delegate: self)
    guard let http = response as? HTTPURLResponse, http.url == url, http.statusCode == 200,
      http.expectedContentLength <= limit
    else {
      bytes.task.cancel()
      throw URLError(.badServerResponse)
    }
    var data = [UInt8]()
    data.reserveCapacity(limit)
    for try await byte in bytes {
      guard data.count < limit else {
        bytes.task.cancel()
        throw URLError(.dataLengthExceedsMaximum)
      }
      data.append(byte)
    }
    return Data(data)
  }

  func native(after available: Int64, skipping failed: Int64, automatic: Bool) async throws -> NativePackage? {
    let next = try NativeRelease(try await get("app-updates/v1/mac.txt", limit: 1024))
    guard try NativeRelease.shouldDownload(next.revision, after: available, automatic: automatic)
    else { return nil }
    guard next.revision != failed else { throw NativeRelease.Failure.replacement }
    try NativeInstaller.checkLocation()
    try Task.checkCancellation()
    let data = try await get("downloads/Fileply.dmg?v=\(next.revision)", limit: next.length)
    return try NativePackage(next, data)
  }

  func fetch(_ cache: WebCache, active: WebSnapshot?) async throws -> WebSnapshot? {
    let header = try UpdateManifest(try await get("desktop-updates/v1/manifest.txt", limit: UpdateManifest.maxSize))
    guard try cache.shouldFetch(header, active: active) else { return nil }
    let body = try await get("desktop-updates/v1/site.bin?v=\(header.revision)", limit: header.size)
    return try cache.install(header, payload: body)
  }
}

@MainActor final class WebUpdates {
  private let cache: WebCache
  private(set) var current: WebSnapshot?
  private var checking = false
  private var timer: Timer?
  var changed: ((String, Bool) -> Void)?

  init() {
    let support = URL.applicationSupportDirectory
      .appendingPathComponent("kr.fileply.desktop/Web-v1", isDirectory: true)
    cache = WebCache(folder: support)
    current = try? cache.current()
  }

  func start() {
    check()
    timer = Timer.scheduledTimer(withTimeInterval: 1800, repeats: true) { [weak self] _ in
      MainActor.assumeIsolated { self?.check() }
    }
    timer?.tolerance = 60
  }

  private func status(_ text: String) {
    let version = current.map { "r\($0.manifest.revision)" } ?? "앱 내장 버전"
    changed?("\(version) · \(text)", checking)
  }

  func check() {
    guard !checking else { return }
    checking = true
    status("업데이트 확인 중")
    Task {
      do {
        // The transport awaits and verifies on a background executor.
        let next = try await UpdateTransport().fetch(cache, active: current)
        checking = false
        if let next {
          current = next
          status("새 작업창부터 적용")
        } else {
          status("최신 버전")
        }
      } catch {
        checking = false
        status("확인 실패, 현재 버전 유지")
      }
    }
  }
}
