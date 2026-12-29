import Foundation
import Security

/// Something the server has not confirmed yet: a glass of water, or taking one back.
/// It keeps the ID and time of the tap, so sending it twice counts once and a late delivery still lands on the right moment.
struct PendingWater: Codable, Equatable, Identifiable {
  var id: UUID
  var amountMl: Int
  var localDate: String
  var loggedAt: Date
  var source = "widget"
  var removed = false
  /// Logged while connected to development fixtures. Such an entry never reaches a server with real data, nor the other way around.
  var fixtures: Bool?
}

/// A planned workout that was marked as completed on this phone. The ID of the workout is made here, so sending it again changes nothing.
struct PendingDone: Codable, Equatable, Identifiable {
  /// The plan.
  var id: UUID
  var workoutId = UUID()
  var localDate: String
  var doneAt: Date
  var fixtures: Bool?
}

/// What the app and the widget share: the last known numbers, unsent entries and the connection.
/// They run as separate processes, so every unsent entry is a file of its own; nothing is ever read, changed and written back as a list.
struct Store: Sendable {
  struct Water: Codable, Equatable { var day: String; var entries: [Snapshot.Glass]; var asOf: String }
  /// `marksAsOf`: an answer from before this server time does not know the workout that was completed last, so its calendar is not used.
  struct Cached: Codable { var snapshot: Snapshot; var fetchedAt: Date; var water: Water; var waterAt: Date; var marksAsOf: String?; var marksAt: Date? }

  let folder: URL
  static let shared = Store(folder: FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)!)
  static let group = Bundle.main.object(forInfoDictionaryKey: "AppGroup") as? String ?? ""

  private var cacheFile: URL { folder.appending(path: "cache.json") }
  private var serverFile: URL { folder.appending(path: "server.txt") }
  private var failureFile: URL { folder.appending(path: "failed-at.json") }
  private var outbox: URL { folder.appending(path: "outbox", directoryHint: .isDirectory) }
  private var donebox: URL { folder.appending(path: "outbox-done", directoryHint: .isDirectory) }

  // MARK: What the server said

  var cached: Cached? { read(cacheFile) }

  func save(_ s: Snapshot, at date: Date = .now) {
    let water = Water(day: s.date, entries: s.water.entries ?? [], asOf: s.generatedAt)
    update { old in
      // Answers can overtake each other. Server time decides which one is the latest, separately for water.
      guard let old else { return Cached(snapshot: s, fetchedAt: date, water: water, waterAt: date) }
      if old.snapshot.generatedAt > s.generatedAt { return old }
      var new = Cached(snapshot: s, fetchedAt: date, water: water, waterAt: date, marksAsOf: old.marksAsOf, marksAt: old.marksAt)
      if old.water.asOf > water.asOf { new.water = old.water; new.waterAt = old.waterAt }
      if let asOf = old.marksAsOf, asOf > s.generatedAt { new.snapshot.marks = old.snapshot.marks; new.snapshot.streak = old.snapshot.streak }
      return new
    }
  }
  /// The server has the workout: write it into the calendar on this phone, so it stays completed until the next full answer.
  func save(_ done: PendingDone, asOf: String, at date: Date = .now) {
    update { old in
      guard var c = old else { return old }
      c.snapshot.marks = c.snapshot.marks.map { Self.complete($0, [done]) }
      c.marksAsOf = max(asOf, c.marksAsOf ?? ""); c.marksAt = date
      return c
    }
  }
  func save(_ water: Water, at date: Date = .now) {
    // A glass from yesterday that is delivered today must not turn the widget back a day.
    update { old in
      guard var c = old, water.day >= c.water.day, water.asOf >= c.water.asOf else { return old }
      c.water = water; c.waterAt = date
      return c
    }
  }
  /// Read, compare and write as one step, also when the app and the widget do it at the same time.
  private func update(_ change: (Cached?) -> Cached?) {
    NSFileCoordinator().coordinate(writingItemAt: cacheFile, error: nil) { url in
      guard let new = change(read(url)), let data = try? JSONEncoder().encode(new) else { return }
      try? data.write(to: url, options: .atomic)
    }
  }

  // MARK: Unsent

  var pending: [PendingWater] {
    let files = (try? FileManager.default.contentsOfDirectory(at: outbox, includingPropertiesForKeys: nil)) ?? []
    return files.filter { $0.pathExtension == "json" }.compactMap { read($0) }.sorted { $0.loggedAt < $1.loggedAt }
  }
  func enqueue(_ entry: PendingWater) throws { try write(entry, to: file(entry.id)) }
  var pendingDone: [PendingDone] {
    let files = (try? FileManager.default.contentsOfDirectory(at: donebox, includingPropertiesForKeys: nil)) ?? []
    return files.filter { $0.pathExtension == "json" }.compactMap { read($0) }.sorted { $0.doneAt < $1.doneAt }
  }
  /// One file per plan. A second tap finds the first and leaves it, so it can't become a second workout.
  func enqueue(_ done: PendingDone) throws {
    try FileManager.default.createDirectory(at: donebox, withIntermediateDirectories: true)
    do { try JSONEncoder().encode(done).write(to: doneFile(done.id), options: .withoutOverwriting) } catch CocoaError.fileWriteFileExists {}
  }
  func delivered(_ done: PendingDone) { try? FileManager.default.removeItem(at: doneFile(done.id)) }
  private func doneFile(_ id: UUID) -> URL { donebox.appending(path: "\(id.uuidString).json") }
  private func write(_ value: some Encodable, to url: URL) throws {
    try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
    try JSONEncoder().encode(value).write(to: url, options: .atomic)
  }
  var nothingPending: Bool { pending.isEmpty && pendingDone.isEmpty }
  /// Only what was delivered is dropped: taking a glass back while it is being sent leaves the newer instruction in place.
  func delivered(_ entry: PendingWater) { if let now: PendingWater = read(file(entry.id)), now == entry { try? FileManager.default.removeItem(at: file(entry.id)) } }
  private func file(_ id: UUID) -> URL { outbox.appending(path: "\(id.uuidString).json") }

  /// When delivery last failed. Until then a fresh tap is simply on its way, and saying "not sent" would only flicker.
  var failedAt: Date? { read(failureFile) }
  func setFailed(_ date: Date?) {
    if let date { try? JSONEncoder().encode(date).write(to: failureFile, options: .atomic) } else { try? FileManager.default.removeItem(at: failureFile) }
  }
  var unsent: Int { failedAt.map { failed in pending.count { $0.loggedAt <= failed } } ?? 0 }
  var unsentDone: Int { failedAt.map { failed in pendingDone.count { $0.doneAt <= failed } } ?? 0 }

  /// Water on the day of `date`: the glasses the server knows, combined by ID with what it has not heard about yet.
  func water(at date: Date) -> Int? {
    // The queue first: a glass that is delivered between these two reads is then in both, and counts once. The other way
    // around it could be in neither.
    let queue = pending
    guard let c = cached else { return nil }
    let day = Day.string(date, zone: c.snapshot.timezone)
    var glasses: [UUID: Int] = [:]
    if c.water.day == day { for e in c.water.entries { glasses[e.id] = e.amountMl } }
    for p in queue where p.localDate == day { glasses[p.id] = p.removed ? nil : p.amountMl }
    return glasses.values.reduce(0, +)
  }

  /// The calendar with what was completed on this phone and is still on its way.
  func marks() -> [Snapshot.Mark]? {
    let queue = pendingDone // first, for the same reason as with water
    return cached?.snapshot.marks.map { Self.complete($0, queue) }
  }
  private static func complete(_ marks: [Snapshot.Mark], _ done: [PendingDone]) -> [Snapshot.Mark] {
    marks.map { m in
      guard m.planned, let d = done.first(where: { $0.id.uuidString.lowercased() == m.id }) else { return m }
      var m = m
      m.id = d.workoutId.uuidString.lowercased(); m.planned = false
      if m.date > d.localDate { m.date = d.localDate }
      return m
    }
  }

  // MARK: Connection

  var server: URL? { (try? String(contentsOf: serverFile, encoding: .utf8)).flatMap { URL(string: $0) } }
  func connect(server: URL, token: String) throws {
    try Keychain.save(token)
    try server.absoluteString.write(to: serverFile, atomically: true, encoding: .utf8)
  }
  /// Unsent water stays, so signing in again still delivers it.
  func disconnect() {
    Keychain.delete()
    for f in [serverFile, cacheFile] { try? FileManager.default.removeItem(at: f) }
  }

  private func read<T: Decodable>(_ url: URL) -> T? { (try? Data(contentsOf: url)).flatMap { try? JSONDecoder().decode(T.self, from: $0) } }
}

/// The device token. The app group doubles as the keychain group, so the widget can read it, also on a locked phone.
enum Keychain {
  private static var query: [CFString: Any] {
    [kSecClass: kSecClassGenericPassword, kSecAttrService: "WRKOUT", kSecAttrAccount: "device-token", kSecAttrAccessGroup: Store.group]
  }
  static var token: String? {
    var out: CFTypeRef?
    let q = query.merging([kSecReturnData: true]) { $1 }
    guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
    return String(data: data, encoding: .utf8)
  }
  static func save(_ token: String) throws {
    delete()
    let q = query.merging([kSecValueData: Data(token.utf8), kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]) { $1 }
    let status = SecItemAdd(q as CFDictionary, nil)
    if status != errSecSuccess { throw ClientError.message("The iPhone could not store the sign-in (error \(status)).") }
  }
  static func delete() { SecItemDelete(query as CFDictionary) }
}
