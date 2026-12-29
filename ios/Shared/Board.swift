import Foundation

/// Everything the widgets show, for one moment. All of them are drawn from this, so two widgets can't disagree.
struct Board: Equatable, Sendable {
  struct Water: Equatable { var totalMl: Int; var amounts: [Int]; var unsent: Int }
  /// Steps and scores come from Fitbit through the server. Nil means not known, which is not the same as zero.
  struct Steps: Equatable { var value: Int?; var hourly: [Int?]? }
  struct Score: Equatable { var value: Int?; var reason: String? }
  struct Health: Equatable { var steps: Steps; var strain: Score; var recovery: Score; var sleep: Score; var measured: Snapshot.Measured; var syncedAt: Date?; var outdated: Bool }
  struct Segment: Equatable, Identifiable { var id: String; var categoryId: String; var title: String; var planned: Bool; var planId: String? }
  struct Cell: Equatable, Identifiable { var id: String; var number: Int; var segments: [Segment]; var isToday: Bool; var isFuture: Bool }
  struct Month: Equatable {
    var first: String; var offset: Int; var cells: [Cell]; var sessions: Int; var streak: Int; var unsent: Int
    /// Today's plans, also after they were completed.
    var plans: [Segment] { cells.first(where: \.isToday)?.segments.filter { $0.planId != nil } ?? [] }
  }
  var day: String
  var water: Water
  var health: Health
  /// Nil when the phone has not heard from a server that knows about plans yet.
  var month: Month?
  var categories: [String: Snapshot.Category]
  var fixtures: Bool

  /// Older than this, the numbers may no longer say much about today.
  static let outdatedAfter: TimeInterval = 3 * 3600
}

extension Board {
  static func current(_ store: Store = .shared, at date: Date = .now) -> Board? {
    let marks = store.marks() // before the cache, so a workout that is delivered in between is in at least one of them
    guard let water = store.water(at: date), let c = store.cached else { return nil }
    let s = c.snapshot, day = Day.string(date, zone: s.timezone), sameDay = day == s.date
    let synced = s.lastHealthSyncAt.flatMap { try? Date($0, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)) }
    let score = { (x: Snapshot.Score) in sameDay ? Score(value: x.value, reason: x.value == nil ? x.reason ?? "Not available" : nil) : Score(value: nil, reason: "Waiting for today’s data") }
    return Board(
      day: day,
      water: Water(totalMl: water, amounts: s.water.quickAdd, unsent: store.unsent),
      health: Health(steps: sameDay ? Steps(value: s.steps.value, hourly: s.steps.hourly) : Steps(), strain: score(s.scores.strain), recovery: score(s.scores.recovery), sleep: score(s.scores.sleep),
                     measured: sameDay ? s.measured ?? .init() : .init(), syncedAt: synced, outdated: synced.map { date.timeIntervalSince($0) > outdatedAfter } ?? false),
      month: marks.map { month(day, $0, s.streak, s.date, unsent: store.unsentDone) },
      categories: Dictionary(s.categories.map { ($0.id, $0) }) { a, _ in a },
      fixtures: s.fixtures ?? false)
  }

  static func month(_ day: String, _ marks: [Snapshot.Mark], _ streak: Snapshot.Streak?, _ asOf: String, unsent: Int = 0) -> Month {
    let days = Day.month(of: day), byDay = Dictionary(grouping: marks, by: \.date)
    let cells = days.enumerated().map { i, d in
      // A plan and the workout that completes it share an ID, so the segment stays the same view and only fills in.
      Cell(id: d, number: i + 1, segments: (byDay[d] ?? []).map { Segment(id: $0.planId ?? $0.id, categoryId: $0.categoryId, title: $0.title, planned: $0.planned, planId: $0.planId) }, isToday: d == day, isFuture: d > day)
    }
    return Month(first: days[0], offset: Day.weekday(days[0]), cells: cells, sessions: cells.reduce(0) { $0 + $1.segments.count { !$0.planned } }, streak: weeks(day, marks, streak), unsent: unsent)
  }

  /// The server's streak, carried on with what was completed on this phone and up to the week of `day`.
  static func weeks(_ day: String, _ marks: [Snapshot.Mark], _ streak: Snapshot.Streak?) -> Int {
    var count = streak?.current ?? 0
    // `until` ends the week after the last one with a workout.
    var last = count > 0 ? streak.map { Day.add(-7, to: Day.monday($0.until)) } : nil
    for week in Set(marks.filter { !$0.planned }.map { Day.monday($0.date) }).sorted() where week > last ?? "" {
      count = last.map { Day.add(7, to: $0) } == week ? count + 1 : 1
      last = week
    }
    guard let last, Day.monday(day) <= Day.add(7, to: last) else { return 0 }
    return count
  }
}
