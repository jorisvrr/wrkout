import XCTest
@testable import WRKOUT

/// The real server's rules in memory: an ID counts once, and a removed ID stays removed.
private actor FakeServer {
  var glasses: [String: Int] = [:], removed: Set<String> = [], posts = 0, tick = 0
  var completed: [String: [String]] = [:]
  var reachable = true, loseAnswers = 0
  func set(reachable: Bool) { self.reachable = reachable }
  func lose(_ n: Int) { loseAnswers = n }
  func handle(_ r: URLRequest) throws -> (Data, URLResponse) {
    guard reachable else { throw URLError(.cannotConnectToHost) }
    var status = 200
    if r.url!.path().hasSuffix("/complete") {
      let b = try JSONSerialization.jsonObject(with: r.httpBody!) as! [String: Any]
      completed[r.url!.pathComponents.dropLast().last!, default: []].append(b["workoutId"] as! String)
    } else if r.httpMethod == "POST" {
      let b = try JSONSerialization.jsonObject(with: r.httpBody!) as! [String: Any]
      posts += 1
      // The server refuses anything but a complete ISO time.
      guard (b["loggedAt"] as? String)?.wholeMatch(of: /\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/) != nil else {
        return (Data(#"{"error":{"code":"invalid","message":"loggedAt"}}"#.utf8), HTTPURLResponse(url: r.url!, statusCode: 400, httpVersion: nil, headerFields: nil)!)
      }
      if !removed.contains(b["id"] as! String) { glasses[b["id"] as! String] = b["amountMl"] as? Int }
    } else if r.httpMethod == "DELETE" {
      let id = r.url!.lastPathComponent
      if glasses.removeValue(forKey: id) == nil { status = 404 } else { removed.insert(id) }
    }
    if loseAnswers > 0 { loseAnswers -= 1; throw URLError(.networkConnectionLost) }
    tick += 1
    let asOf = String(format: "2026-12-29T18:00:%02d.%06dZ", tick / 1000, tick % 1000)
    let entries = glasses.map { ["id": $0.key, "amountMl": $0.value] as [String: Any] }
    let body: [String: Any] = status == 404 ? ["error": ["code": "not_found", "message": "Water entry not found"]] : ["day": SyncTests.day, "asOf": asOf, "totalMl": 0, "entries": entries]
    return (try JSONSerialization.data(withJSONObject: body), HTTPURLResponse(url: r.url!, statusCode: status, httpVersion: nil, headerFields: nil)!)
  }
}

final class SyncTests: XCTestCase {
  static let amsterdam = "Europe/Amsterdam", day = Day.string(.now, zone: amsterdam)
  private var store: Store!, server: FakeServer!, sync: Sync!
  override func setUpWithError() throws {
    let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let s = FakeServer()
    server = s; store = Store(folder: folder)
    sync = Sync(store: store) { Client(server: URL(string: "http://test")!, token: "t", transport: { try await s.handle($0) }) }
    let none = Snapshot.Score(value: nil, reason: nil)
    store.save(Snapshot(schema: 1, generatedAt: "2026-12-29T00:00:00.000000Z", date: Self.day, timezone: Self.amsterdam, steps: .init(), water: .init(totalMl: 0, quickAdd: [250, 500], entries: []),
                        scores: .init(strain: none, recovery: none, sleep: none), month: .init(from: "", to: "", sessions: 0, days: []), categories: []))
  }
  private var shown: Int { store.water(at: .now)! }

  func testManyQuickTapsEachCountOnce() async throws {
    let sync = sync!, store = store!
    try await withThrowingTaskGroup(of: Void.self) { g in
      for i in 0..<40 { g.addTask { _ = try Sync.log(i % 2 == 0 ? 250 : 500, source: "widget", in: store); try await sync.deliver() } }
      try await g.waitForAll()
    }
    let total = await server.glasses.values.reduce(0, +), count = await server.glasses.count, posts = await server.posts
    XCTAssertEqual(count, 40); XCTAssertEqual(total, 15_000); XCTAssertEqual(posts, 40, "nothing is sent twice while the connection works")
    XCTAssertEqual(shown, 15_000); XCTAssertTrue(store.pending.isEmpty); XCTAssertEqual(store.unsent, 0)
  }
  func testTheTotalNeverDropsWhileTapsAreBeingDelivered() async throws {
    let sync = sync!; var last = 0
    for _ in 0..<60 {
      _ = try Sync.log(250, source: "widget", in: store)
      XCTAssertEqual(shown, last + 250); last = shown
      let round = Task { try? await sync.deliver() }
      for _ in 0..<20 { XCTAssertEqual(shown, last); await Task.yield() }
      await round.value
      XCTAssertEqual(shown, last)
    }
  }
  func testOfflineThenBack() async throws {
    await server.set(reachable: false)
    for _ in 0..<3 { _ = try Sync.log(500, source: "widget", in: store); try? await sync.deliver() }
    XCTAssertEqual(shown, 1500); XCTAssertEqual(store.unsent, 3)
    await server.set(reachable: true)
    try await sync.deliver()
    let total = await server.glasses.values.reduce(0, +)
    XCTAssertEqual(total, 1500); XCTAssertEqual(shown, 1500); XCTAssertEqual(store.unsent, 0)
  }
  func testAnswerLostAfterTheServerSavedIt() async throws {
    await server.lose(2)
    _ = try Sync.log(250, source: "widget", in: store)
    for _ in 0..<2 { try? await sync.deliver(); XCTAssertEqual(shown, 250); XCTAssertEqual(store.pending.count, 1) }
    try await sync.deliver()
    let count = await server.glasses.count
    XCTAssertEqual(count, 1); XCTAssertEqual(shown, 250); XCTAssertTrue(store.pending.isEmpty)
  }
  func testTestEntriesNeverReachRealData() async throws {
    store.save(BoardTests.snapshot(Self.day, marks: [], fixtures: true))
    await server.set(reachable: false)
    _ = try Sync.log(500, source: "widget", in: store); try Sync.complete(plan: UUID(), in: store); try? await sync.deliver()
    XCTAssertEqual(store.pending.count, 1)
    // Now connected to the real server.
    try FileManager.default.removeItem(at: store.folder.appending(path: "cache.json"))
    store.save(BoardTests.snapshot(Self.day, marks: [], fixtures: false)); await server.set(reachable: true)
    try await sync.deliver()
    let posts = await server.posts
    XCTAssertEqual(posts, 0); XCTAssertTrue(store.nothingPending); XCTAssertEqual(shown, 0)
    // The other way around nothing is lost: real water waits.
    _ = try Sync.log(250, source: "widget", in: store)
    try FileManager.default.removeItem(at: store.folder.appending(path: "cache.json"))
    store.save(BoardTests.snapshot(Self.day, marks: [], fixtures: true)); try await sync.deliver()
    let still = await server.posts
    XCTAssertEqual(still, 0); XCTAssertEqual(store.pending.count, 1)
  }
  func testAPlanCompletedOfflineIsDeliveredOnceWithTheSameWorkout() async throws {
    let plan = UUID()
    store.save(BoardTests.snapshot(Self.day, marks: [BoardTests.mark(Self.day, planned: true, id: plan)]))
    await server.set(reachable: false)
    try Sync.complete(plan: plan, in: store); try? await sync.deliver()
    XCTAssertEqual(store.unsentDone, 1); XCTAssertEqual(Board.current(store)?.month?.sessions, 1)
    let workout = store.pendingDone[0].workoutId.uuidString.lowercased()
    await server.set(reachable: true); await server.lose(1)
    try? await sync.deliver(); try await sync.deliver()
    let completed = await server.completed
    XCTAssertEqual(completed, [plan.uuidString.lowercased(): [workout, workout]], "sent again after a lost answer, with the same ID")
    XCTAssertTrue(store.nothingPending); XCTAssertEqual(store.unsentDone, 0); XCTAssertEqual(Board.current(store)?.month?.sessions, 1)
  }
  func testUndoBeforeAndAfterItWasSent() async throws {
    await server.lose(1)
    var a = try Sync.log(250, source: "ios", in: store); try? await sync.deliver() // saved on the server, but the phone does not know
    a.removed = true; try store.enqueue(a); XCTAssertEqual(shown, 0)
    try await sync.deliver()
    var b = try Sync.log(500, source: "ios", in: store); b.removed = true; try store.enqueue(b) // never sent at all
    try await sync.deliver()
    let left = await server.glasses.count
    XCTAssertEqual(left, 0); XCTAssertEqual(shown, 0); XCTAssertTrue(store.pending.isEmpty)
  }
}
