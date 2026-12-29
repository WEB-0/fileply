import Foundation
import Darwin

// Folder totals are strictly informational. A separate list contains only
// the individual files that StorageCleanup independently validated.
struct DiskOverview: Sendable {
  struct Volume: Sendable {
    let root: URL
    let total, available: Int64
    var dataDevice: dev_t? = nil
    fileprivate var device: dev_t? = nil
    fileprivate var inode: ino_t? = nil

    // Older Swift compilers restrict the synthesized initializer to this file
    // because the device and inode snapshots are fileprivate.
    init(root: URL, total: Int64, available: Int64, dataDevice: dev_t? = nil) {
      self.root = root
      self.total = total
      self.available = available
      self.dataDevice = dataDevice
    }

    func contains(_ folder: URL, device: dev_t) -> Bool {
      let prefix = root.path == "/" ? "/" : root.path + "/"
      return self.device != nil && (self.device == device || dataDevice == device)
        && folder.path.hasPrefix(prefix)
    }

    func unchanged() -> Bool {
      var info = stat()
      return lstat(root.path, &info) == 0 && info.st_mode & S_IFMT == S_IFDIR
        && info.st_dev == device && info.st_ino == inode
    }
  }

  struct Folder: Sendable {
    let url: URL
    let volume: Volume
    var bytes: Int64 = 0
    var files = 0
    var excluded = 0
  }

  struct Report: Sendable {
    var volumes = [Volume]()
    var candidates = [StorageCleanup.Item]()
    var skippedApps = Set<String>()
    var downloadsPaused = false
    var folders = [Folder]()
    var inspected = 0
    var excluded = 0
    var unreadable = 0
    var duplicates = 0
    var limited = false
    var stopped = false
  }

  private struct Identity: Hashable {
    let device: dev_t
    let inode: ino_t
    init(_ info: stat) { device = info.st_dev; inode = info.st_ino }
  }

  private struct Pending {
    let url: URL
    let volume: Volume
    let device: dev_t
    let id: Identity
    let depth: Int
    let group: URL
  }

  let volumes: [Volume]
  let home: URL
  var maxEntries = 750_000
  var maxFolders = 85_000
  var maxDepth = 56
  var maxSeconds: TimeInterval = 90

  // Only called by the background worker after the user starts a disk scan.
  // Keep the boot volume and its firmlinked Data namespace together. Do not
  // sum capacities across volumes, which can share the same APFS container.
  static func local() -> DiskOverview {
    var mounts: UnsafeMutablePointer<statfs>?
    let count = getmntinfo_r_np(&mounts, MNT_NOWAIT)
    defer { free(mounts) }
    var volumes = [Volume]()
    if count > 0, let mounts {
      for index in 0..<Int(count) {
        var mount = mounts[index]
        guard mount.f_flags & UInt32(MNT_LOCAL) != 0,
          mount.f_flags & UInt32(MNT_DONTBROWSE | MNT_REMOVABLE) == 0 else { continue }
        let path = withUnsafeBytes(of: &mount.f_mntonname) {
          String(decoding: $0.prefix(while: { $0 != 0 }), as: UTF8.self)
        }
        let url = URL(fileURLWithPath: path, isDirectory: true)
        guard path == "/" || (path.hasPrefix("/Volumes/") && url.pathComponents.count == 3),
          (try? url.resourceValues(forKeys: [.volumeIsInternalKey]))?.volumeIsInternal == true
        else { continue }
        var data = stat()
        let hasData = path == "/" && lstat("/System/Volumes/Data", &data) == 0
          && data.st_mode & S_IFMT == S_IFDIR
        var capacity = statfs()
        guard statfs(hasData ? "/System/Volumes/Data" : path, &capacity) == 0 else { continue }
        let block = Int64(capacity.f_bsize)
        guard block > 0, capacity.f_blocks <= UInt64(Int64.max / block) else { continue }
        volumes.append(Volume(root: url, total: Int64(capacity.f_blocks) * block,
          available: Int64(min(capacity.f_bavail, capacity.f_blocks)) * block,
          dataDevice: hasData ? data.st_dev : nil))
      }
    }
    volumes.sort { $0.root.path < $1.root.path }
    return DiskOverview(volumes: volumes, home: FileManager.default.homeDirectoryForCurrentUser)
  }

  private static let excludedNames: Set<String> = [
    ".Spotlight-V100", ".DocumentRevisions-V100", ".fseventsd", ".TimeMachine",
    ".MobileBackups", ".Trashes", ".Trash", "Backups.backupdb",
    ".ssh", ".gnupg", ".aws", ".kube", ".config", ".git", ".svn", ".hg", ".dropbox",
    "Keychains", "Mobile Documents", "CloudStorage", "Mail", "Messages", "MobileSync", "Backups"
  ]

  private func skip(_ name: String, in parent: Pending, info: stat) -> Bool {
    if Self.excludedNames.contains(name) || name.hasPrefix("OneDrive") || name == "Dropbox" ||
      name.unicodeScalars.contains(where: {
        CharacterSet.controlCharacters.contains($0) || $0.properties.isBidiControl
      }) { return true }
    if parent.depth == 0 && ["Volumes", "net", "dev", "Network", "cores", "home"].contains(name) {
      return true
    }
    if parent.depth == 1 {
      if parent.url.lastPathComponent == "System" && name == "Volumes" { return true }
      if parent.url.lastPathComponent == "Users" && info.st_uid != geteuid() && name != "Shared" {
        return true
      }
    }
    if parent.url.path == "/private/var" && ["db", "vm", "root", "run", "protected"].contains(name) {
      return true
    }
    return false
  }

  func scan(cleaner: StorageCleanup? = nil, isRunning: (String) -> Bool = { _ in true },
    cancelled: () -> Bool, progress: (Int) -> Void = { _ in }) -> Report {
    var report = Report()
    var fragments = 0
    let checks = cleaner?.wholeMac == true ? cleaner : nil
    var pending = [Pending]()
    var visited = Set<Identity>()
    var groups = [URL: Folder]()
    let start = ProcessInfo.processInfo.systemUptime
    var next = 0
    for var volume in volumes {
      if cancelled() { report.stopped = true; return report }
      var root = stat()
      guard lstat(volume.root.path, &root) == 0, root.st_mode & S_IFMT == S_IFDIR else {
        report.unreadable += 1
        continue
      }
      guard visited.insert(Identity(root)).inserted else { report.duplicates += 1; continue }
      volume.device = root.st_dev
      volume.inode = root.st_ino
      report.volumes.append(volume)
      pending.append(Pending(url: volume.root, volume: volume, device: root.st_dev,
        id: Identity(root), depth: 0, group: volume.root))
    }
    if let checks {
      let userReport = checks.scan(isRunning: isRunning, cancelled: cancelled, volumes: report.volumes)
      if userReport.stopped { report.stopped = true; return report }
      report.candidates = userReport.items
      report.unreadable += userReport.unreadable
      report.skippedApps = userReport.running
      report.downloadsPaused = StorageCleanup.browserBusy(isRunning: isRunning)
      report.limited = userReport.limited
    }
    func reachedLimit() -> Bool {
      if cancelled() { report.stopped = true; return true }
      if report.inspected >= maxEntries || ProcessInfo.processInfo.systemUptime - start > maxSeconds {
        report.limited = true
        return true
      }
      return false
    }
    // Enumerate breadth first to sample all top-level folders even when a
    // large subtree would exhaust the budget. Never open a regular file.
    func read(_ parent: Pending) {
      let fd = open(parent.url.path, O_DIRECTORY | O_NOFOLLOW_ANY | O_RDONLY | O_CLOEXEC | O_NONBLOCK)
      var actual = stat()
      var fs = statfs()
      guard fd >= 0, fstat(fd, &actual) == 0, Identity(actual) == parent.id,
        fstatfs(fd, &fs) == 0, fs.f_flags & UInt32(MNT_LOCAL) != 0, let stream = fdopendir(fd)
      else {
        if fd >= 0 { close(fd) }
        groups[parent.group]?.excluded += 1
        report.unreadable += 1
        return
      }
      defer { closedir(stream) }
      let downloads = !report.downloadsPaused && checks?.allowsDownloads(parent.url, on: parent.volume) == true
        && fs.f_flags & UInt32(MNT_IGNORE_OWNERSHIP | MNT_REMOVABLE | MNT_RDONLY) == 0
      while !reachedLimit() {
        errno = 0
        guard let entry = readdir(stream) else {
          if errno != 0 { report.unreadable += 1 }
          return
        }
        let name = withUnsafeBytes(of: &entry.pointee.d_name) {
          String(bytes: $0.prefix(Int(entry.pointee.d_namlen)), encoding: .utf8)
        }
        guard name != ".", name != ".." else { continue }
        report.inspected += 1
        if report.inspected.isMultiple(of: 10_000) { progress(report.inspected) }
        var info = stat()
        guard let name, fstatat(fd, name, &info, AT_SYMLINK_NOFOLLOW) == 0 else {
          report.unreadable += 1
          groups[parent.group]?.excluded += 1
          continue
        }
        let folder = info.st_mode & S_IFMT == S_IFDIR
        guard (folder || info.st_mode & S_IFMT == S_IFREG),
          info.st_dev == parent.device || info.st_dev == parent.volume.dataDevice,
          info.st_flags & UInt32(SF_DATALESS) == 0,
          !folder || !skip(name, in: parent, info: info)
        else {
          report.excluded += 1
          groups[parent.group]?.excluded += 1
          continue
        }
        if (folder || info.st_nlink > 1) && !visited.insert(Identity(info)).inserted {
          report.duplicates += 1
          continue
        }
        if folder {
          guard pending.count < maxFolders, parent.depth < maxDepth else {
            report.limited = true
            report.excluded += 1
            groups[parent.group]?.excluded += 1
            continue
          }
          let child = parent.url.appendingPathComponent(name, isDirectory: true)
          let group = parent.depth == 0 || parent.url.path == home.path ? child : parent.group
          if groups[group] == nil { groups[group] = Folder(url: group, volume: parent.volume) }
          pending.append(Pending(url: child, volume: parent.volume, device: parent.device,
            id: Identity(info), depth: parent.depth + 1, group: group))
        } else {
          if groups[parent.group] == nil {
            groups[parent.group] = Folder(url: parent.group, volume: parent.volume)
          }
          // Allocated blocks exclude sparse holes. APFS clones may still
          // share blocks, so this is a usage estimate, never a savings claim.
          groups[parent.group]?.bytes += max(0, info.st_blocks) * 512
          groups[parent.group]?.files += 1
          if downloads, let checks, info.st_nlink == 1,
            StorageCleanup.Kind.fragment.accepts(name) {
            if fragments >= 200 { report.limited = true; continue }
            if let item = checks.download(name, folder: parent.url, fd: fd, parent: actual,
              volume: parent.volume, isRunning: isRunning) {
              fragments += 1
              report.candidates.append(item)
            }
          }
        }
      }
    }
    while next < pending.count && !reachedLimit() {
      autoreleasepool { read(pending[next]) }
      next += 1
    }
    report.candidates.sort { $0.bytes > $1.bytes }
    report.folders = groups.values.sorted {
      $0.bytes == $1.bytes ? $0.url.path < $1.url.path : $0.bytes > $1.bytes
    }
    return report
  }
}
