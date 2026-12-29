import XCTest
@testable import WRKOUT

final class BoardTests: XCTestCase {
  private var store: Store!
  override func setUpWithError() throws {
    let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    store = Store(folder: folder)
  }
  static let gym = "aaaaaaaa-0000-4000-8000-000000000001", tennis = "aaaaaaaa-0000-4000-8000-000000000002"
  static func mark(_ date: String, planned: Bool = false, id: UUID = UUID(), category: String = gym) -> Snapshot.Mark {
    .init(id: id.uuidString.lowercased(), planId: planned ? id.uuidString.lowercased() : nil, date: date, categoryId: category, title: "Workout", planned: planned)
  }
  static func snapshot(_ day: String = "2026-12-29", marks: [Snapshot.Mark]?, streak: Snapshot.Streak? = .init(current: 6, until: "2027-01-10"), asOf: String = "2026-12-29T12:00:00.000000Z", fixtures: Bool = false) -> Snapshot {
    let s = Snapshot.Score(value: 71, reason: nil)
    return Snapshot(schema: 1, generatedAt: asOf, date: day, timezone: "Europe/Amsterdam", lastHealthSyncAt: "2026-12-29T11:55:00.000Z", steps: .init(value: 8235, hourly: Array(repeating: 100, count: 24)),
                    water: .init(totalMl: 0, quickAdd: [250, 500], entries: []), scores: .init(strain: s, recovery: .init(value: nil, reason: "Calibrating, 3 of 7 nights"), sleep: s),
                    month: .init(from: "2026-12-01", to: "2026-12-31", sessions: 0, days: []), categories: [.init(id: gym, name: "Gym", color: "#4C8DFF"), .init(id: tennis, name: "Tennis", color: "#EB7A35")], fixtures: fixtures, marks: marks, streak: streak, measured: .init(sleepMinutes: 440, restingHeartRate: 60, hrvMs: 55))
  }
  private func at(_ s: String) -> Date { ISO8601DateFormatter().date(from: s)! }
  private let noon = ISO8601DateFormatter().date(from: "2026-12-29T12:01:00Z")!

  func testDays() {
    XCTAssertEqual(Day.add(1, to: "2026-12-31"), "2027-01-01"); XCTAssertEqual(Day.add(-1, to: "2028-03-01"), "2028-02-29")
    XCTAssertEqual(Day.weekday("2026-12-28"), 0); XCTAssertEqual(Day.weekday("2027-01-03"), 6); XCTAssertEqual(Day.monday("2027-01-03"), "2026-12-28")
  }
  func testMonthsLineUpWithTheirWeekdays() {
    // First weekday (0 is Monday) and length, including a February that fills exactly four rows and a leap year.
    for (day, offset, count) in [("2026-12-29", 1, 31), ("2027-01-01", 4, 31), ("2027-02-14", 0, 28), ("2028-02-29", 1, 29), ("2026-08-31", 5, 31), ("2027-03-28", 0, 31)] {
      let m = Board.month(day, [], nil, day)
      XCTAssertEqual(m.offset, offset, day); XCTAssertEqual(m.cells.count, count, day); XCTAssertEqual(m.cells.map(\.number), Array(1...count))
      XCTAssertEqual(m.cells.filter(\.isToday).map(\.id), [day]); XCTAssertEqual(m.cells.count(where: \.isFuture), count - Int(day.suffix(2))!)
    }
  }
  func testPlansNeverCountAndSeveralActivitiesShareADay() {
    let marks = [Self.mark("2026-12-29"), Self.mark("2026-12-29", category: Self.tennis), Self.mark("2026-12-29", planned: true), Self.mark("2026-12-30", planned: true)]
    let m = Board.month("2026-12-29", marks, .init(current: 1, until: "2027-01-10"), "2026-12-29")
    XCTAssertEqual(m.sessions, 2); XCTAssertEqual(m.streak, 1)
    XCTAssertEqual(m.cells[28].segments.map(\.planned), [false, false, true]); XCTAssertEqual(Set(m.cells[28].segments.map(\.categoryId)), [Self.gym, Self.tennis])
    XCTAssertEqual(m.plans.count, 1)
  }
  func testCompletingAPlanCountsAtOnceAndOnlyOnce() throws {
    let plan = UUID()
    store.save(Self.snapshot(marks: [Self.mark("2026-12-29", planned: true, id: plan)], streak: .init(current: 0, until: "2027-01-03")))
    XCTAssertEqual(Board.current(store, at: noon)?.month?.sessions, 0)
    try Sync.complete(plan: plan, in: store, at: noon); try Sync.complete(plan: plan, in: store, at: noon)
    XCTAssertEqual(store.pendingDone.count, 1)
    let m = try XCTUnwrap(Board.current(store, at: noon)?.month)
    XCTAssertEqual([m.sessions, m.streak], [1, 1]); XCTAssertEqual(m.plans.map(\.planned), [false])
    XCTAssertEqual(m.plans[0].id, plan.uuidString.lowercased(), "the same segment, so it fades instead of being replaced")
  }
  func testAnOlderAnswerDoesNotUndoACompletedPlan() throws {
    let plan = UUID(), marks = [Self.mark("2026-12-29", planned: true, id: plan)]
    store.save(Self.snapshot(marks: marks))
    try Sync.complete(plan: plan, in: store, at: noon)
    let done = store.pendingDone[0]
    store.save(done, asOf: "2026-12-29T12:01:01.000000Z"); store.delivered(done)
    XCTAssertEqual(Board.current(store, at: noon)?.month?.sessions, 1)
    store.save(Self.snapshot(marks: marks, asOf: "2026-12-29T12:01:00.500000Z"))
    XCTAssertEqual(Board.current(store, at: noon)?.month?.sessions, 1, "asked before the workout was stored, answered after")
    store.save(Self.snapshot(marks: marks, asOf: "2026-12-29T12:05:00.000000Z"))
    XCTAssertEqual(Board.current(store, at: noon)?.month?.sessions, 0, "undone in the app later on")
  }
  func testStreakCarriesOnAndEnds() {
    // Trained last week but not yet this week (Mon 28 Dec): it holds through Sunday 3 January.
    let last = Snapshot.Streak(current: 6, until: "2027-01-03")
    XCTAssertEqual(Board.weeks("2027-01-03", [], last), 6); XCTAssertEqual(Board.weeks("2027-01-04", [], last), 0)
    XCTAssertEqual(Board.weeks("2026-12-29", [Self.mark("2026-12-29")], last), 7)
    XCTAssertEqual(Board.weeks("2027-01-10", [Self.mark("2026-12-29")], last), 7); XCTAssertEqual(Board.weeks("2027-01-11", [Self.mark("2026-12-29")], last), 0)
    // Trained this week already: a second workout adds nothing.
    XCTAssertEqual(Board.weeks("2026-12-29", [Self.mark("2026-12-28"), Self.mark("2026-12-29")], .init(current: 6, until: "2027-01-10")), 6)
    XCTAssertEqual(Board.weeks("2026-12-29", [Self.mark("2026-12-01"), Self.mark("2026-12-29")], .init(current: 0, until: "2027-01-03")), 1)
    XCTAssertEqual(Board.weeks("2026-12-29", [Self.mark("2026-12-29", planned: true)], .init(current: 0, until: "2027-01-03")), 0)
  }
  func testANewDayAndANewMonthWithoutAConnection() throws {
    store.save(Self.snapshot("2026-12-31", marks: [Self.mark("2026-12-31"), Self.mark("2027-01-05", planned: true, category: Self.tennis)], asOf: "2026-12-31T12:00:00.000000Z"))
    let before = try XCTUnwrap(Board.current(store, at: at("2026-12-31T22:59:00Z"))), after = try XCTUnwrap(Board.current(store, at: at("2026-12-31T23:00:00Z")))
    XCTAssertEqual(before.month?.first, "2026-12-01"); XCTAssertEqual(before.month?.sessions, 1); XCTAssertEqual(before.health.steps.value, 8235); XCTAssertEqual(before.health.strain.value, 71)
    XCTAssertEqual(after.month?.first, "2027-01-01"); XCTAssertEqual(after.month?.offset, 4); XCTAssertEqual(after.month?.sessions, 0)
    XCTAssertEqual(after.month?.cells[4].segments.map(\.planned), [true], "January’s plans are known already")
    XCTAssertNil(after.health.steps.value, "unknown, not zero"); XCTAssertNil(after.health.strain.value); XCTAssertNotNil(after.health.strain.reason); XCTAssertNil(after.health.measured.sleepMinutes)
  }
  func testMissingAndOutdatedMeasurements() throws {
    store.save(Self.snapshot(marks: nil))
    let now = try XCTUnwrap(Board.current(store, at: noon)), later = try XCTUnwrap(Board.current(store, at: noon + 4 * 3600))
    XCTAssertNil(now.month, "a server that knows nothing about plans gives no calendar, not an empty one")
    XCTAssertNil(now.health.recovery.value); XCTAssertEqual(now.health.recovery.reason, "Calibrating, 3 of 7 nights")
    XCTAssertFalse(now.health.outdated); XCTAssertTrue(later.health.outdated)
  }
}
