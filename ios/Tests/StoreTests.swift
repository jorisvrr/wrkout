import XCTest
@testable import WRKOUT

final class StoreTests: XCTestCase {
  private var store: Store!
  override func setUpWithError() throws {
    let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    store = Store(folder: folder)
  }
  private func date(_ s: String) -> Date { ISO8601DateFormatter().date(from: s)! }
  /// The shape the server really sends, including a day without measurements and a field this version does not know.
  private func snapshot(_ day: String = "2026-12-29", water: Int = 1250, asOf: String = "2026-12-29T17:22:12.128000Z") throws -> Snapshot {
    try JSONDecoder().decode(Snapshot.self, from: Data(#"""
    {"schema":1,"fixtures":false,"generatedAt":"\#(asOf)","date":"\#(day)","timezone":"Europe/Amsterdam","lastHealthSyncAt":null,"somethingNew":1,
     "steps":{"value":null,"hourly":[0,null,146]},"water":{"totalMl":\#(water),"quickAdd":[250,500],"entries":[{"id":"11111111-1111-4111-8111-111111111111","amountMl":\#(water),"loggedAt":"2026-12-29T09:00:00.000Z"}]},
     "scores":{"strain":{"value":89,"reason":null},"recovery":{"value":null,"reason":"no_sleep"},"sleep":{"value":null,"reason":"no_sleep"},"isEstimate":true},
     "month":{"from":"2026-12-01","to":"2026-12-31","sessions":15,"days":[{"date":"2026-12-03","categoryIds":["a"]}]},"categories":[{"id":"a","name":"Gym","color":"#4C8DFF"}]}
    """#.utf8))
  }

  func testMissingMeasurementsStayMissing() throws {
    let s = try snapshot()
    XCTAssertNil(s.steps.value); XCTAssertNil(s.scores.recovery.value); XCTAssertEqual(s.scores.strain.value, 89)
  }
  private let evening = ISO8601DateFormatter().date(from: "2026-12-29T18:00:00Z")!
  private func glass(_ ml: Int, day: String = "2026-12-29", at: Date? = nil) -> PendingWater { PendingWater(id: UUID(), amountMl: ml, localDate: day, loggedAt: at ?? evening) }

  func testUnsentWaterCountsAtOnceAndOnlyOnItsOwnDay() throws {
    store.save(try snapshot())
    XCTAssertEqual(store.water(at: evening), 1250)
    let entry = glass(500)
    try store.enqueue(entry); try store.enqueue(entry)
    XCTAssertEqual(store.pending.count, 1)
    XCTAssertEqual(store.water(at: evening), 1750)
    XCTAssertEqual(store.water(at: date("2026-12-29T22:59:00Z")), 1750)
    XCTAssertEqual(store.water(at: date("2026-12-29T23:01:00Z")), 0, "it is already the 30th in Amsterdam")
  }
  func testAGlassOnBothSidesCountsOnce() throws {
    store.save(try snapshot())
    let entry = glass(250); try store.enqueue(entry)
    store.save(.init(day: "2026-12-29", entries: [.init(id: entry.id, amountMl: 250)], asOf: "2026-12-29T18:00:01.000000Z"))
    XCTAssertEqual(store.water(at: evening), 250)
    store.delivered(entry)
    XCTAssertEqual(store.water(at: evening), 250)
  }
  func testAnOlderAnswerThatArrivesLateIsIgnored() throws {
    store.save(try snapshot(water: 2000, asOf: "2026-12-29T18:00:05.000000Z"))
    store.save(.init(day: "2026-12-29", entries: [], asOf: "2026-12-29T18:00:01.000000Z"))
    store.save(try snapshot(water: 100, asOf: "2026-12-29T18:00:02.000000Z"))
    XCTAssertEqual(store.water(at: evening), 2000)
  }
  func testLateDeliveryDoesNotTurnTheDayBack() throws {
    store.save(try snapshot("2026-12-30", water: 300, asOf: "2026-12-30T08:00:00.000000Z"))
    store.save(.init(day: "2026-12-29", entries: [.init(id: UUID(), amountMl: 2000)], asOf: "2026-12-30T08:00:09.000000Z"))
    XCTAssertEqual(store.water(at: date("2026-12-30T09:00:00Z")), 300)
  }
  func testNothingCachedIsNotZero() { XCTAssertNil(store.water(at: .now)) }
  func testAddresses() throws {
    XCTAssertEqual(try Model.serverURL(" wrkout.example.com/ ").absoluteString, "https://wrkout.example.com")
    XCTAssertEqual(try Model.serverURL("my-mac.local:3200").absoluteString, "http://my-mac.local:3200")
    XCTAssertEqual(try Model.serverURL("192.168.1.20:3200").absoluteString, "http://192.168.1.20:3200")
    XCTAssertThrowsError(try Model.serverURL("   "))
  }
}
