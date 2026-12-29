import Foundation
import WidgetKit

/// The names iOS knows the widgets by. Changing one makes placed widgets disappear.
enum Kind: String { case water = "Water", steps = "Steps", condition = "Condition", calendar = "Calendar" }

/// Delivers what the server has not heard yet, one entry at a time and in order. Taps that come in meanwhile join the round
/// that is running, and widgets that refresh at the same moment share one request and so one answer.
actor Sync {
  static let shared = Sync()
  private let store: Store
  private let client: @Sendable () -> Client?
  private var round: Task<Void, any Error>?
  private var fetch: Task<Void, any Error>?
  init(store: Store = .shared, client: @escaping @Sendable () -> Client? = { .current }) { self.store = store; self.client = client }

  /// Stored on the phone first: from here on the glass counts, whatever happens to the app or the connection.
  static func log(_ amountMl: Int, source: String, in store: Store = .shared, at date: Date = .now) throws -> PendingWater {
    let known = store.cached?.snapshot
    let entry = PendingWater(id: UUID(), amountMl: amountMl, localDate: Day.string(date, zone: known?.timezone ?? TimeZone.current.identifier), loggedAt: date, source: source, fixtures: known?.fixtures)
    try store.enqueue(entry)
    return entry
  }
  static func complete(plan id: UUID, in store: Store = .shared, at date: Date = .now) throws {
    let known = store.cached?.snapshot
    try store.enqueue(PendingDone(id: id, localDate: Day.string(date, zone: known?.timezone ?? TimeZone.current.identifier), doneAt: date, fixtures: known?.fixtures))
  }

  func deliver() async throws {
    while !store.nothingPending {
      if let round { try await round.value; continue }
      let task = Task { try await send() }
      round = task
      defer { round = nil }
      try await task.value
      if store.pending.allSatisfy({ held.contains($0.id) }), store.pendingDone.allSatisfy({ held.contains($0.id) }) { return }
    }
  }
  /// Stays on the phone for now: refused by the server, or it belongs to another one.
  private var held: Set<UUID> = []
  private func send() async throws {
    held = []; refused = false
    guard let client = client() else { throw ClientError.signedOut }
    do {
      for entry in store.pending where belongs(entry.id, entry.fixtures, drop: { store.delivered(entry) }) {
        do { store.save(try await client.deliver(entry)); store.delivered(entry) } catch { if try settle(error, entry.id) { store.delivered(entry) } }
      }
      for done in store.pendingDone where belongs(done.id, done.fixtures, drop: { store.delivered(done) }) {
        do { store.save(done, asOf: try await client.deliver(done)); store.delivered(done) } catch { if try settle(error, done.id) { store.delivered(done) } }
      }
      store.setFailed(refused ? .now : nil)
    } catch { store.setFailed(.now); throw error }
  }
  private var refused = false
  /// Fixture entries are dropped once the phone is on real data. Real entries wait until it is again.
  private func belongs(_ id: UUID, _ fixtures: Bool?, drop: () -> Void) -> Bool {
    guard let here = store.cached?.snapshot.fixtures, let fixtures, here != fixtures else { return true }
    if fixtures { drop() } else { held.insert(id) }
    return false
  }
  /// True when the entry has no purpose any more: it was taken back before it was ever sent.
  private func settle(_ error: any Error, _ id: UUID) throws -> Bool {
    switch error as? ClientError {
    case .notFound: return true
    case .message: held.insert(id); refused = true; return false // for example a phone clock that runs ahead; tried again later
    default: throw error
    }
  }

  /// `now` is for someone who asked: the server then also fetches when its last import is only a minute old.
  func refresh(now: Bool = false) async throws {
    if let fetch { return try await fetch.value }
    let task = Task {
      // After connecting, first find out what kind of data this server has.
      if store.cached == nil { try await load() }
      try await deliver()
      try await load(now: now)
    }
    fetch = task
    defer { fetch = nil }
    try await task.value
  }
  private func load(now: Bool = false) async throws {
    guard let client = client() else { throw ClientError.signedOut }
    do { store.save(try await client.snapshot(now: now)) } catch { if !store.nothingPending { store.setFailed(.now) }; throw error }
  }

  /// Lets the button return at once and sends right after. iOS keeps the process awake for this; if it still ends early,
  /// the entry is in the queue and goes along with the next refresh.
  nonisolated static func deliverAfterTap() {
    ProcessInfo.processInfo.performExpiringActivity(withReason: "Send to WRKOUT") { expired in
      guard !expired else { return }
      let done = DispatchSemaphore(value: 0)
      Task {
        let shown = Board.current()
        try? await shared.deliver()
        // Usually the widgets already show the right thing, and drawing them again would be for nothing.
        reload(changedSince: shown)
        done.signal()
      }
      _ = done.wait(timeout: .now() + 20)
    }
  }

  /// Redraws only the widgets whose contents are different now.
  nonisolated static func reload(changedSince old: Board?, except kind: Kind? = nil) {
    let new = Board.current()
    let changed: [(Kind, Bool)] = [(.water, old?.water != new?.water), (.steps, old?.health != new?.health), (.condition, old?.health != new?.health), (.calendar, old?.month != new?.month || old?.categories != new?.categories)]
    for (k, different) in changed where different && k != kind { WidgetCenter.shared.reloadTimelines(ofKind: k.rawValue) }
  }
}
