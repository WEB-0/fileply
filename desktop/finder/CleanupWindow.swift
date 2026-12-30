import AppKit

@MainActor final class CleanupWindow: NSObject, NSTableViewDataSource, NSTableViewDelegate, NSWindowDelegate {
  private let window = NSWindow(
    contentRect: NSRect(x: 0, y: 0, width: 920, height: 580),
    styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
  private let table = NSTableView()
  private let mode = NSSegmentedControl(labels: ["시스템·앱 정리", "이 Mac 전체"],
    trackingMode: .selectOne, target: nil, action: nil)
  private let review = NSSegmentedControl(labels: ["사용량", "캐시·진단", "다운로드 잔여"],
    trackingMode: .selectOne, target: nil, action: nil)
  private let settings = NSButton(title: "저장 공간 설정…", target: nil, action: nil)
  private let hint = NSTextField(wrappingLabelWithString: "")
  private let category = NSPopUpButton()
  private let filter = NSPopUpButton()
  private let cacheTools = NSStackView()
  private let cacheApp = NSPopUpButton()
  private let batch = NSButton(title: "큰 캐시 선택", target: nil, action: nil)
  private let preview = NSTextField(labelWithString: "")
  private var cacheRows = IndexSet()
  private let age = NSPopUpButton()
  private let scan = NSButton(title: "검사 시작", target: nil, action: nil)
  private let selectAll = NSButton(checkboxWithTitle: "전체 선택", target: nil, action: nil)
  private let trash = NSButton(title: "휴지통으로 이동…", target: nil, action: nil)
  private let stop = NSButton(title: "중지", target: nil, action: nil)
  private let spin = NSProgressIndicator()
  private let count = NSTextField(labelWithString: "")
  private let status = NSTextField(wrappingLabelWithString: "")
  private let detail = NSTextField(wrappingLabelWithString: "")
  private var task: Task<Void, Never>?
  private var allItems = [StorageCleanup.Item]()
  private var items = [StorageCleanup.Item]()
  private var apps = [String]()
  private var overview: DiskOverview.Report?
  private var folders = [DiskOverview.Folder]()
  private var wholeMac: Bool { mode.selectedSegment == 1 }
  private var diskMode: Bool { wholeMac && review.selectedSegment == 0 }
  private var downloads: Bool { wholeMac && review.selectedSegment == 2 }
  private var reviewingCaches: Bool { wholeMac && review.selectedSegment == 1 && overview != nil }
  private var cacheLabel: String? { cacheApp.selectedItem?.representedObject as? String }
  private var selectionLimit: Int { downloads ? 1 : (wholeMac ? 50 : 100) }
  private var app: String? {
    let index = filter.indexOfSelectedItem - 1
    return !wholeMac && apps.indices.contains(index) ? apps[index] : nil
  }
  private var volume: DiskOverview.Volume? {
    let index = filter.indexOfSelectedItem - 1
    guard wholeMac, let list = overview?.volumes, list.indices.contains(index) else { return nil }
    return list[index]
  }
  private var selected = IndexSet()
  private var notices = [URL: String]()
  private var cleaner: StorageCleanup?
  private let days = [7, 30, 90]
  private let date = DateFormatter()

  override init() {
    super.init()
    window.title = "Fileply · 저장 공간 정리 (베타)"
    window.delegate = self
    window.isReleasedWhenClosed = false
    window.contentMinSize = NSSize(width: 780, height: 490)
    date.dateFormat = "yyyy-MM-dd"
    let title = NSTextField(labelWithString: "저장 공간 정리 (베타)")
    title.font = .systemFont(ofSize: 22, weight: .semibold)
    mode.selectedSegment = 0
    mode.target = self
    mode.action = #selector(reset)
    review.selectedSegment = 0
    review.target = self
    review.action = #selector(filterRows)
    settings.target = self
    settings.action = #selector(openSettings)
    let header = NSStackView(views: [title, NSView(), mode, settings])
    hint.textColor = .secondaryLabelColor
    category.addItems(withTitles: ["모든 분류"] + StorageCleanup.Group.allCases.map(\.rawValue))
    category.menu?.addItem(.separator())
    category.addItems(withTitles: StorageCleanup.targets)
    category.widthAnchor.constraint(equalToConstant: 150).isActive = true
    category.target = self
    category.action = #selector(reset)
    category.setAccessibilityLabel("검사 분류 또는 앱")
    filter.target = self
    filter.action = #selector(filterRows)
    filter.setAccessibilityLabel("검사 결과 필터")
    filter.widthAnchor.constraint(equalToConstant: 228).isActive = true
    cacheApp.target = self
    cacheApp.action = #selector(filterRows)
    cacheApp.setAccessibilityLabel("현재 볼륨의 앱별 정리 후보")
    cacheApp.widthAnchor.constraint(equalToConstant: 274).isActive = true
    batch.target = self
    batch.action = #selector(toggleCacheBatch)
    preview.font = .monospacedDigitSystemFont(ofSize: 12, weight: .medium)
    preview.textColor = .secondaryLabelColor
    for view in [cacheApp, batch, preview, NSView()] { cacheTools.addArrangedSubview(view) }
    status.maximumNumberOfLines = 2
    status.lineBreakMode = .byTruncatingTail
    age.addItems(withTitles: days.map { "\($0)일 이상 지난 파일" })
    age.selectItem(at: 0)
    age.autoenablesItems = false
    selectAll.allowsMixedState = true
    age.target = self
    age.action = #selector(reset)
    for (button, selector) in [(scan, #selector(start)), (stop, #selector(cancel)),
      (selectAll, #selector(toggleAll)), (trash, #selector(confirm))]
    {
      button.target = self
      button.action = selector
    }
    spin.style = .spinning
    spin.controlSize = .small
    spin.isDisplayedWhenStopped = false
    let toolbar = NSStackView(views: [category, age, review, scan, spin, stop, NSView(), filter])
    for (id, label, width) in [
      ("pick", "선택", 42), ("type", "항목", 186), ("file", "파일 · 경로", 402),
      ("date", "수정일", 102), ("bytes", "크기", 102)
    ] {
      let column = NSTableColumn(identifier: NSUserInterfaceItemIdentifier(id))
      column.title = label
      column.width = CGFloat(width)
      column.minWidth = id == "file" ? 175 : CGFloat(width)
      column.resizingMask = id == "file" ? [.autoresizingMask, .userResizingMask] : []
      table.addTableColumn(column)
    }
    table.columnAutoresizingStyle = .uniformColumnAutoresizingStyle
    table.rowHeight = 44
    table.usesAlternatingRowBackgroundColors = true
    table.allowsColumnReordering = false
    table.dataSource = self
    table.delegate = self
    let scroll = NSScrollView()
    scroll.borderType = .bezelBorder
    scroll.hasVerticalScroller = true
    scroll.hasHorizontalScroller = true
    scroll.documentView = table
    detail.isSelectable = true
    detail.maximumNumberOfLines = 2
    detail.lineBreakMode = .byTruncatingMiddle
    detail.textColor = .secondaryLabelColor
    detail.font = .systemFont(ofSize: 12)
    count.font = .monospacedDigitSystemFont(ofSize: 13, weight: .medium)
    let footer = NSStackView(views: [selectAll, count, NSView(), trash])
    let content = NSStackView(views: [header, hint, toolbar, status, cacheTools, scroll, detail, footer])
    content.orientation = .vertical
    content.alignment = .leading
    content.spacing = 12
    content.edgeInsets = NSEdgeInsets(top: 20, left: 22, bottom: 18, right: 22)
    scroll.heightAnchor.constraint(greaterThanOrEqualToConstant: 170).isActive = true
    detail.heightAnchor.constraint(equalToConstant: 32).isActive = true
    for view in [header, hint, toolbar, status, cacheTools, scroll, detail, footer] {
      view.widthAnchor.constraint(equalTo: content.widthAnchor, constant: -44).isActive = true
    }
    window.contentView = content
    window.center()
    reset()
  }

  func present() {
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
  }

  func windowWillClose(_ notification: Notification) {
    cancel()
    reset()
  }

  private func bytes(_ size: Int64) -> String {
    ByteCountFormatter.string(fromByteCount: size, countStyle: .file)
  }

  @objc private func openSettings() {
    let url = URL(string: "x-apple.systempreferences:com.apple.settings.Storage")!
    if !NSWorkspace.shared.open(url) {
      status.stringValue = "시스템 설정 → 일반 → 저장 공간에서 Mac의 저장 공간을 확인할 수 있습니다."
    }
  }

  private func update() {
    let busy = task != nil
    cacheTools.isHidden = !reviewingCaches
    cacheApp.isEnabled = !busy && cacheApp.numberOfItems > 1
    refreshBatch()
    mode.isEnabled = !busy
    category.isEnabled = !busy
    category.isHidden = wholeMac
    age.isHidden = wholeMac
    review.isHidden = !wholeMac || overview == nil
    review.isEnabled = !busy
    age.isEnabled = !busy
    filter.isHidden = filter.numberOfItems < 2
    filter.isEnabled = !busy
    trash.isHidden = diskMode
    selectAll.isHidden = wholeMac
    status.toolTip = status.stringValue
    scan.isEnabled = !busy
    stop.isHidden = !busy
    stop.isEnabled = busy && task?.isCancelled == false
    if busy { spin.startAnimation(nil) } else { spin.stopAnimation(nil) }
    table.isEnabled = !busy
    if diskMode {
      trash.isEnabled = false
      selectAll.isEnabled = false
      if let drive = volume ?? overview?.volumes.first {
        let name = drive.root.path == "/" ? "시동 디스크" : drive.root.lastPathComponent
        count.stringValue = "\(name)    전체 \(bytes(drive.total))   ·   사용 \(bytes(drive.total - drive.available))   ·   여유 \(bytes(drive.available))"
      } else {
        count.stringValue = "분석 후 정리 후보를 검토하세요. 폴더는 휴지통으로 옮길 수 없습니다."
      }
      return
    }
    selectAll.isEnabled = !wholeMac && !busy && !items.isEmpty && items.count <= selectionLimit
    let allChecked = !selected.isEmpty && selected.count == items.count
    selectAll.state = selected.isEmpty ? .off : (allChecked ? .on : .mixed)
    selectAll.toolTip = items.count > selectionLimit ? "한 번에 최대 \(selectionLimit)개까지 직접 선택하세요."
      : (allChecked ? "목록 전체 선택 해제" : "목록 전체 선택")
    trash.isEnabled = !busy && !selected.isEmpty && selected.count <= selectionLimit
    count.stringValue = "\(selected.count)개 선택 · " + bytes(selected.reduce(0) { $0 + items[$1].bytes })
      + "   (한 번에 최대 \(selectionLimit)개)"
  }

  private func appSelectionReset() {
    selected.removeAll()
    table.deselectAll(nil)
    detail.toolTip = nil
    detail.stringValue = diskMode ? "폴더를 누르면 전체 경로와 제외된 항목 수를 확인할 수 있습니다."
      : "행을 눌러 정리 이유와 전체 경로를 확인하세요. 결과 필터를 바꾸면 선택이 해제됩니다."
  }

  private func clearRows() {
    appSelectionReset()
    allItems.removeAll()
    items.removeAll()
    apps.removeAll()
    folders.removeAll()
    overview = nil
    filter.removeAllItems()
    cacheApp.removeAllItems()
    cacheRows.removeAll()
    notices.removeAll()
    table.reloadData()
  }

  @objc private func reset() {
    review.selectedSegment = 0
    clearRows()
    cleaner = nil
    let installed = category.titleOfSelectedItem == StorageCleanup.Group.installed.rawValue
    age.item(at: 0)?.isEnabled = !installed
    if installed && age.indexOfSelectedItem == 0 { age.selectItem(at: 1) }
    hint.stringValue = diskMode
      ? "내장 볼륨의 사용량과 30일 이상 지난 정리 후보를 확인합니다. 분석만으로는 파일이 이동하지 않습니다."
      : "종료한 앱의 캐시와 내 계정의 오래된 임시 파일, 진단 기록을 찾습니다. 이동할 파일은 직접 선택하세요."
    status.stringValue = diskMode ? "브라우저와 대상 앱을 종료하고 ‘분석 시작’을 누르세요. 분석 후 파일을 개별 선택할 수 있습니다."
      : "분류 또는 앱을 고르고 해당 앱을 종료한 뒤 검사하세요. 파일 내용은 열지 않습니다."
    if installed && !diskMode {
      hint.stringValue = "설치된 앱의 식별 정보를 확인하고, 종료된 앱의 30일 이상 지난 네트워크 응답 캐시만 찾습니다."
      status.stringValue = "‘모든 분류’에 포함되지 않는 별도 검사입니다. 결과에는 앱의 번들 ID가 표시됩니다."
    }
    scan.title = diskMode ? "분석 시작" : "검사 시작"
    configureColumns()
    update()
  }

  private func configureColumns() {
    table.tableColumns[0].isHidden = diskMode
    table.tableColumns[1].title = diskMode ? "내장 볼륨" : (downloads ? "볼륨 · 항목" : "앱 · 항목")
    table.tableColumns[2].title = diskMode ? "폴더 · 경로" : "파일 · 경로"
    table.tableColumns[3].title = diskMode ? "파일 수" : "수정일"
    table.tableColumns[4].title = diskMode ? "할당 크기" : "크기"
  }

  @objc private func cancel() {
    guard let task else { return }
    task.cancel()
    status.stringValue = "진행 중인 파일을 마친 뒤 중지합니다."
    update()
  }

  private nonisolated static func isRunning(_ id: String) -> Bool {
    !NSRunningApplication.runningApplications(withBundleIdentifier: id).isEmpty
  }

  @objc private func start() {
    guard task == nil else { return }
    reset()
    if diskMode {
      let job = StorageCleanup(days: 30, wholeMac: true)
      cleaner = job
      status.stringValue = "내장 볼륨의 폴더와 파일 크기를 확인하고 있습니다…"
      task = Task.detached(priority: .userInitiated) { [weak self] in
        let report = DiskOverview.local().scan(cleaner: job, isRunning: Self.isRunning,
          cancelled: { Task.isCancelled }) { [weak self] n in
          Task { @MainActor [weak self] in
            guard let self, self.task?.isCancelled == false, self.diskMode else { return }
            self.status.stringValue = "내장 디스크 분석 중  ·  \(n.formatted())개 항목 확인"
          }
        }
        await self?.finishDisk(report)
      }
      update()
      return
    }
    let index = category.indexOfSelectedItem - 1
    let groups = StorageCleanup.Group.allCases
    let target = index > groups.count ? category.titleOfSelectedItem : nil
    let job = StorageCleanup(days: days[age.indexOfSelectedItem],
      group: groups.indices.contains(index) ? groups[index] : nil, target: target,
      lookup: { NSWorkspace.shared.urlForApplication(withBundleIdentifier: $0) })
    cleaner = job
    status.stringValue = "파일의 경로, 크기와 수정일을 확인하고 있습니다…"
    task = Task.detached(priority: .userInitiated) { [weak self] in
      let report = job.scan(isRunning: Self.isRunning, cancelled: { Task.isCancelled })
      await self?.finish(report)
    }
    update()
  }

  private func finish(_ report: StorageCleanup.Report) {
    let cancelled = task?.isCancelled == true || report.stopped
    task = nil
    if cancelled || !window.isVisible {
      status.stringValue = "검사를 중지했습니다. 이동한 파일이 없습니다."
    } else {
      allItems = report.items
      apps = report.detected.sorted()
      buildFilters()
      filterRows()
      var summary = ["후보 \(items.count)개 · " + bytes(items.reduce(0) { $0 + $1.bytes })]
      if report.limited {
        summary.append(category.titleOfSelectedItem == StorageCleanup.Group.installed.rawValue
          ? "추가 앱 검사 한도에 도달해 일부 결과만 표시합니다." : "한도에 도달했습니다. 분류나 앱을 좁혀 다시 검사하세요.")
      }
      if !apps.isEmpty { summary.append("발견한 캐시·기록 위치 \(apps.count)종") }
      if report.unreadable > 0 { summary.append("읽지 못한 폴더 \(report.unreadable)개") }
      if !report.running.isEmpty {
        summary.append("실행 중이라 제외한 앱 " + report.running.sorted().joined(separator: ", "))
      }
      status.stringValue = summary.joined(separator: "  ·  ")
    }
    update()
  }

  private func finishDisk(_ report: DiskOverview.Report) {
    let cancelled = task?.isCancelled == true || report.stopped
    task = nil
    guard !cancelled, window.isVisible else {
      status.stringValue = "분석을 중지했습니다."
      update()
      return
    }
    overview = report
    allItems = report.candidates
    overview?.candidates.removeAll()
    scan.title = "다시 분석"
    if report.volumes.count > 1 {
      filter.addItem(withTitle: "모든 내장 볼륨")
      for drive in report.volumes {
        filter.addItem(withTitle: drive.root.path == "/" ? "시동 디스크" : drive.root.path)
      }
    }
    filterRows()
  }

  private func showDiskResults() {
    guard let report = overview else { return }
    let root = volume?.root
    folders = report.folders.filter { root == nil || $0.volume.root == root }
    let candidates = allItems.filter { root == nil || $0.source.volume?.root == root }
    let downloadsList = candidates.filter(\.fragment)
    let caches = candidates.filter { !$0.fragment }
    cacheRows.removeAll()
    items = diskMode ? [] : (downloads ? downloadsList : caches)
    func describe(_ label: String, _ list: [StorageCleanup.Item]) -> String {
      "\(label) \(list.count)개 · \(bytes(list.reduce(0) { $0 + $1.bytes }))"
    }
    if diskMode {
      hint.stringValue = "사용량은 분석 시점의 추정치입니다. 위쪽의 캐시·진단 또는 다운로드 잔여를 눌러 파일을 검토하세요."
    } else if downloads {
      hint.stringValue = "중단된 다운로드를 재개할 예정이면 보관하세요. 경로를 확인하고 한 번에 한 파일만 선택할 수 있습니다."
    } else {
      hint.stringValue = "앱을 고르면 큰 캐시부터 최대 50개까지 선택할 수 있습니다. 임시 파일과 진단 기록은 직접 체크하세요."
      let previous = cacheLabel
      cacheApp.removeAllItems()
      cacheApp.addItem(withTitle: describe("전체 앱·기록", caches))
      let grouped = Dictionary(grouping: caches) { $0.source.label }
      for name in grouped.keys.sorted() {
        cacheApp.addItem(withTitle: describe(name, grouped[name] ?? []))
        cacheApp.lastItem?.representedObject = name
      }
      if let previous, let rows = grouped[previous] {
        cacheApp.selectItem(at: cacheApp.indexOfItem(withRepresentedObject: previous))
        items = rows
        // Candidates are already sorted by size. Keep failures for explicit
        // review, and never include diagnostics, temporary files or downloads.
        cacheRows = IndexSet(items.indices.lazy.filter { [self] i in
          items[i].generatedCache && notices[items[i].url] == nil
        }.prefix(50))
      }
    }
    let summary = [describe("캐시·진단", caches), describe("다운로드 잔여", downloadsList)]
    var coverage = ["\(report.inspected.formatted())개 확인", "제외 \(report.excluded.formatted())개",
      "읽기 실패 \(report.unreadable.formatted())개", "중복 \(report.duplicates.formatted())개"]
    if !report.skippedApps.isEmpty { coverage.append("실행 중인 앱 \(report.skippedApps.count)개 제외") }
    if report.downloadsPaused { coverage.insert("브라우저 실행 중 · 다운로드 검사 생략", at: 0) }
    if report.limited { coverage.insert("한도 도달 · 일부 결과", at: 0) }
    status.stringValue = report.volumes.isEmpty
      ? "확인할 수 있는 내장 볼륨이 없습니다. 저장 공간 설정을 확인해 주세요."
      : summary.joined(separator: "    |    ") + "\n전체 분석  ·  " + coverage.joined(separator: "  ·  ")
  }

  private func buildFilters() {
    let index = max(0, filter.indexOfSelectedItem)
    filter.removeAllItems()
    let groups = Dictionary(grouping: allItems) { $0.source.label }
    func append(_ name: String, _ rows: [StorageCleanup.Item]) {
      filter.addItem(withTitle: "\(name) · \(rows.count)개 · \(bytes(rows.reduce(0) { $0 + $1.bytes }))")
    }
    append("전체", allItems)
    for label in apps { append(label, groups[label] ?? []) }
    filter.selectItem(at: index)
  }

  @objc private func filterRows() {
    appSelectionReset()
    if wholeMac {
      configureColumns()
      showDiskResults()
    } else if let app {
      items = allItems.filter { $0.source.label == app }
    } else { items = allItems }
    table.reloadData()
    if numberOfRows(in: table) > 0 { table.scrollRowToVisible(0) }
    update()
  }

  private func nextBatch() -> (rows: IndexSet, removing: Bool) {
    guard reviewingCaches, cacheLabel != nil else { return (IndexSet(), false) }
    let capacity = max(0, selectionLimit - selected.count)
    let available = IndexSet(cacheRows.subtracting(selected).prefix(capacity))
    if !available.isEmpty { return (available, false) }
    return (cacheRows.intersection(selected), true)
  }

  private func refreshBatch() {
    let proposed = nextBatch()
    batch.isHidden = proposed.rows.isEmpty
    batch.isEnabled = task == nil && !proposed.rows.isEmpty
    preview.isHidden = proposed.rows.isEmpty
    guard !proposed.rows.isEmpty else { return }
    batch.title = proposed.removing ? "큰 캐시 선택 해제" : "큰 캐시 선택"
    let total = proposed.rows.reduce(Int64(0)) { $0 + items[$1].bytes }
    preview.stringValue = "\(proposed.removing ? "해제" : "선택") 예정  \(proposed.rows.count)개 · \(bytes(total))"
  }

  @objc private func toggleCacheBatch() {
    guard task == nil, let label = cacheLabel else { return }
    let proposed = nextBatch()
    guard !proposed.rows.isEmpty, proposed.rows.allSatisfy({ index in
      items.indices.contains(index) && items[index].generatedCache &&
        items[index].source.label == label && notices[items[index].url] == nil
    }) else { return }
    if proposed.removing { selected.subtract(proposed.rows) }
    else if selected.count + proposed.rows.count <= selectionLimit { selected.formUnion(proposed.rows) }
    table.reloadData()
    update()
  }

  @objc private func toggleAll() {
    guard !wholeMac, task == nil, items.count <= selectionLimit else { return }
    // AppKit may cycle through .mixed before delivering the action. Always
    // use the previous row selection, so a mixed click checks every item.
    selected = selected.count == items.count ? IndexSet() : IndexSet(integersIn: items.indices)
    table.reloadData()
    update()
  }

  @objc private func toggle(_ sender: NSButton) {
    let row = table.row(for: sender)
    guard task == nil, items.indices.contains(row) else { return }
    if sender.state == .on && selected.count >= selectionLimit {
      sender.state = .off
      detail.stringValue = "한 번에 최대 \(selectionLimit)개까지 선택할 수 있습니다. 기존 선택을 먼저 해제하세요."
      detail.toolTip = nil
      return
    }
    if sender.state == .on { selected.insert(row) } else { selected.remove(row) }
    table.selectRowIndexes(IndexSet(integer: row), byExtendingSelection: false)
    update()
  }

  @objc private func confirm() {
    guard !diskMode, task == nil, !selected.isEmpty, let job = cleaner else { return }
    guard selected.count <= selectionLimit, job.wholeMac == wholeMac else { return }
    let list = selected.map { items[$0] }
    guard list.allSatisfy({ $0.fragment == downloads }) else { return }
    let alert = NSAlert()
    alert.alertStyle = .warning
    alert.messageText = "선택한 \(list.count)개 파일을 휴지통으로 옮길까요?"
    alert.informativeText =
      "선택한 크기 \(bytes(list.reduce(0) { $0 + $1.bytes }))\n" +
      "캐시는 다음 사용 때 다시 만들어질 수 있습니다. 진단 보고서는 문제 분석에 필요할 수 있습니다. " +
      "휴지통을 비우기 전에는 Finder에서 복구할 수 있습니다."
    if downloads, let item = list.first {
      alert.messageText = "이 다운로드 잔여 파일을 휴지통으로 옮길까요?"
      alert.informativeText = "\(item.url.path)\n\(bytes(item.bytes))\n\n" +
        "재개 가능한 다운로드나 필요한 임시 파일일 수 있습니다. 옮기면 이어받기가 중단될 수 있습니다."
    }
    alert.addButton(withTitle: "취소")
    alert.addButton(withTitle: "휴지통으로 이동").hasDestructiveAction = true
    alert.beginSheetModal(for: window) { [weak self] choice in
      guard let self, self.window.isVisible, choice == .alertSecondButtonReturn else { return }
      self.move(list, job: job)
    }
  }

  private func move(_ list: [StorageCleanup.Item], job: StorageCleanup) {
    status.stringValue = "선택한 파일의 변경 여부를 확인하고 휴지통으로 옮기는 중입니다…"
    task = Task.detached(priority: .userInitiated) { [weak self] in
      var outcomes = [StorageCleanup.Outcome]()
      for item in list {
        if Task.isCancelled { break }
        outcomes.append(autoreleasepool { job.move(item, isRunning: Self.isRunning) })
      }
      await self?.finishMove(outcomes, reviewed: list)
    }
    update()
    table.reloadData()
  }

  private func finishMove(_ results: [StorageCleanup.Outcome], reviewed: [StorageCleanup.Item]) {
    task = nil
    // Closing the window clears the scan. Do not put paths back after cancellation.
    guard cleaner != nil else { update(); return }
    var moved = Set<URL>()
    for (index, item) in reviewed.enumerated() {
      if index >= results.count {
        notices[item.url] = "중지로 미처리"
        continue
      }
      switch results[index] {
      case .trashed:
        moved.insert(item.url)
        notices[item.url] = nil
      case .changed: notices[item.url] = item.source.group == .installed
        ? "앱 설치 상태 또는 파일 변경 · 다시 검사 필요" : "파일 변경 · 다시 검사 필요"
      case .running: notices[item.url] = "앱 실행 중"
      case .failed: notices[item.url] = "이동 실패 · 위치와 권한 확인"
      }
    }
    table.deselectAll(nil)
    selected.removeAll()
    allItems.removeAll { moved.contains($0.url) }
    // Drop successes from the underlying list as well as the filtered view.
    allItems = allItems.filter { notices[$0.url] != nil } + allItems.filter { notices[$0.url] == nil }
    if !wholeMac { buildFilters() }
    filterRows()
    let total = reviewed.count
    var summary = ["휴지통 이동 \(results.filter { $0 == .trashed }.count)개"]
    let skipped = results.filter { $0 == .changed || $0 == .running }.count
    if skipped > 0 { summary.append("변경 또는 앱 실행으로 제외 \(skipped)개") }
    let failures = results.filter { $0 == .failed }.count
    if failures > 0 { summary.append("실패 \(failures)개") }
    if total > results.count { summary.append("중지 후 미처리 \(total - results.count)개") }
    if wholeMac {
      summary.append("현재 목록에 남은 파일 \(items.count)개 · \(bytes(items.reduce(0) { $0 + $1.bytes }))")
    }
    status.stringValue = summary.joined(separator: "  ·  ")
    detail.toolTip = nil
    if let first = items.first, notices[first.url] != nil {
      table.selectRowIndexes(IndexSet(integer: 0), byExtendingSelection: false)
      table.scrollRowToVisible(0)
      status.stringValue += "  ·  행을 눌러 경로와 사유를 확인하세요."
    } else {
      detail.stringValue = "이동한 파일은 휴지통을 비우기 전까지 Finder에서 복구할 수 있습니다."
    }
    update()
  }

  func numberOfRows(in tableView: NSTableView) -> Int { diskMode ? folders.count : items.count }

  func tableViewSelectionDidChange(_ notification: Notification) {
    if diskMode {
      guard folders.indices.contains(table.selectedRow) else { return }
      let folder = folders[table.selectedRow]
      detail.stringValue = "읽기 전용 · 제외 \(folder.excluded.formatted())개 · \(folder.url.path)"
      detail.toolTip = folder.url.path
      return
    }
    guard items.indices.contains(table.selectedRow) else { return }
    let item = items[table.selectedRow]
    let reason = notices[item.url] ?? item.source.kind.reason
    detail.stringValue = "\(reason) · \(item.url.path)"
    detail.toolTip = item.url.path
  }

  func tableView(_ tableView: NSTableView, viewFor column: NSTableColumn?, row: Int) -> NSView? {
    guard let column else { return nil }
    if diskMode {
      guard folders.indices.contains(row) else { return nil }
      let folder = folders[row]
      let label: String
      switch column.identifier.rawValue {
      case "type": label = folder.volume.root.path == "/" ? "시동 디스크" : folder.volume.root.lastPathComponent
      case "date": label = folder.files.formatted()
      case "bytes": label = bytes(folder.bytes)
      case "file": label = folder.url.path
      default: return nil
      }
      let field = NSTextField(labelWithString: label)
      field.lineBreakMode = .byTruncatingMiddle
      field.toolTip = label
      return field
    }
    guard items.indices.contains(row) else { return nil }
    let item = items[row]
    if column.identifier.rawValue == "pick" {
      let button = NSButton(checkboxWithTitle: "", target: self, action: #selector(toggle))
      button.setAccessibilityLabel("선택 · " + item.name)
      button.isEnabled = task == nil
      button.state = selected.contains(row) ? .on : .off
      return button
    }
    let text: String
    switch column.identifier.rawValue {
    case "type": text = item.source.label + " · " + item.source.kind.rawValue
    case "date": text = date.string(from: item.modified)
    case "bytes": text = bytes(item.bytes)
    default:
      let name = NSTextField(labelWithString: item.name)
      name.lineBreakMode = .byTruncatingMiddle
      let notice = notices[item.url]
      let parent = NSTextField(labelWithString: notice ?? item.source.folder.path)
      parent.lineBreakMode = .byTruncatingMiddle
      parent.font = .systemFont(ofSize: 11)
      parent.textColor = notice == nil ? .secondaryLabelColor : .systemOrange
      let stack = NSStackView(views: [name, parent])
      stack.orientation = .vertical
      stack.alignment = .leading
      stack.spacing = 2
      stack.toolTip = item.url.path
      return stack
    }
    let field = NSTextField(labelWithString: text)
    field.lineBreakMode = .byTruncatingMiddle
    field.toolTip = text
    return field
  }
}

#if FILEPLY_CLEANUP_UI_TESTS
// This test host is only compiled by the optional local AppKit checks.
// It never opens a window or invokes a live scanner or the Trash API.
extension CleanupWindow {
  static func checkCacheReview(_ report: DiskOverview.Report, job: StorageCleanup) {
    _ = NSApplication.shared
    let ui = CleanupWindow()
    ui.mode.selectedSegment = 1
    ui.reset()
    ui.cleaner = job
    ui.overview = report
    ui.allItems = report.candidates
    ui.filter.addItems(withTitles: ["전체", "가상 디스크 A", "가상 디스크 B"])
    ui.filter.selectItem(at: 1)
    ui.review.selectedSegment = 1
    ui.filterRows()
    precondition(ui.batch.isHidden && ui.selected.isEmpty && !ui.window.isVisible)
    for app in ["macOS 진단", "Chrome Dev"] {
      ui.cacheApp.selectItem(at: ui.cacheApp.indexOfItem(withRepresentedObject: app))
      ui.filterRows()
      precondition(ui.filter.indexOfSelectedItem == 1 && ui.cacheLabel == app)
      precondition(ui.batch.isHidden == (app == "macOS 진단"))
    }
    for size in [NSSize(width: 920, height: 580), ui.window.contentMinSize] {
      ui.window.setContentSize(size)
      ui.window.contentView!.layoutSubtreeIfNeeded()
      precondition(ui.cacheApp.frame.maxX < ui.batch.frame.minX && ui.batch.frame.maxX < ui.preview.frame.minX)
      precondition(ui.preview.frame.maxX < ui.cacheTools.bounds.width)
    }
    precondition(ui.items.count == 55 && ui.preview.stringValue.contains("50개"))
    ui.batch.performClick(nil)
    precondition(ui.selected == IndexSet(integersIn: 0..<50))
    precondition(ui.selected.reduce(0) { $0 + ui.items[$1].bytes } == 1525)
    ui.batch.performClick(nil)
    precondition(ui.selected.isEmpty && !ui.trash.isEnabled)
    ui.selected.insert(54)
    ui.update()
    ui.batch.performClick(nil)
    precondition(ui.selected.count == 50 && ui.selected.contains(54) && !ui.selected.contains(49))
    ui.batch.performClick(nil)
    precondition(ui.selected == [54])
    ui.selected.removeAll()
    ui.update()
    ui.batch.performClick(nil)
    let rows = ui.selected.map { ui.items[$0] }
    ui.finishMove([.failed] + Array(repeating: .trashed, count: 49), reviewed: rows)
    ui.batch.performClick(nil)
    precondition(ui.items.count == 6 && ui.selected.count == 5 && !ui.selected.contains(0))
    ui.review.selectedSegment = 2
    ui.filterRows()
    precondition(ui.cacheTools.isHidden && ui.batch.isHidden && ui.selected.isEmpty)
    ui.review.selectedSegment = 1
    ui.filter.selectItem(at: 2)
    ui.filterRows()
    precondition(ui.items.isEmpty && ui.batch.isHidden && !ui.trash.isEnabled && !ui.window.isVisible)
    print("AppKit volume, app filter, selection preview and 50-file batch checks passed.")
  }
}
#endif
