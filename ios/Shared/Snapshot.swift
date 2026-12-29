import Foundation

/// The contract of `GET /api/v1/widgets/snapshot`. The server only ever adds fields, so unknown ones are ignored.
struct Snapshot: Codable, Equatable {
  struct Steps: Codable, Equatable { var value: Int?; var hourly: [Int?]? }
  struct Glass: Codable, Equatable { var id: UUID; var amountMl: Int }
  /// `entries` are today's glasses with their IDs. That is what keeps the total right: a glass that is both here and in the
  /// queue on this phone is the same glass.
  struct Water: Codable, Equatable { var totalMl: Int; var quickAdd: [Int]; var entries: [Glass]? }
  struct Score: Codable, Equatable { var value: Int?; var reason: String? }
  struct Scores: Codable, Equatable { var strain: Score; var recovery: Score; var sleep: Score }
  struct Day: Codable, Equatable { var date: String; var categoryIds: [String] }
  struct Month: Codable, Equatable { var from: String; var to: String; var sessions: Int; var days: [Day] }
  struct Category: Codable, Equatable { var id: String; var name: String; var color: String }
  /// One segment in the calendar: a completed workout, or a plan that is still open.
  struct Mark: Codable, Equatable { var id: String; var planId: String?; var date: String; var categoryId: String; var title: String; var planned: Bool }
  /// `until` is the last day on which `current` holds without another workout.
  struct Streak: Codable, Equatable { var current: Int; var until: String }
  /// Straight from Fitbit, unlike the scores.
  struct Measured: Codable, Equatable { var sleepMinutes: Int?; var restingHeartRate: Double?; var hrvMs: Double? }

  var schema: Int
  var generatedAt: String
  var date: String
  var timezone: String
  var lastHealthSyncAt: String?
  var steps: Steps
  var water: Water
  var scores: Scores
  var month: Month
  var categories: [Category]
  /// True when the server runs on development fixtures. Always shown, so made-up numbers can't pass for real ones.
  var fixtures: Bool?
  var marks: [Mark]?
  var streak: Streak?
  var measured: Measured?
}

/// Calendar days as the server writes them, in the time zone from Settings (not the one the phone happens to be in).
enum Day {
  static func string(_ date: Date, zone: String) -> String {
    var c = Calendar(identifier: .gregorian)
    c.timeZone = TimeZone(identifier: zone) ?? .current
    let p = c.dateComponents([.year, .month, .day], from: date)
    return String(format: "%04d-%02d-%02d", p.year!, p.month!, p.day!)
  }
  private static let utc: Calendar = { var c = Calendar(identifier: .iso8601); c.timeZone = .gmt; return c }()
  private static func parse(_ day: String) -> Date { let p = day.split(separator: "-").compactMap { Int($0) }; return p.count == 3 ? utc.date(from: DateComponents(year: p[0], month: p[1], day: p[2]))! : .distantPast }
  static func add(_ n: Int, to day: String) -> String { string(utc.date(byAdding: .day, value: n, to: parse(day))!, zone: "GMT") }
  /// 0 is Monday.
  static func weekday(_ day: String) -> Int { (utc.component(.weekday, from: parse(day)) + 5) % 7 }
  static func monday(_ day: String) -> String { add(-weekday(day), to: day) }
  /// Every day of the month that `day` is in.
  static func month(of day: String) -> [String] {
    let first = parse(day.prefix(7) + "-01")
    return utc.range(of: .day, in: .month, for: first)!.map { String(format: "%@-%02d", String(day.prefix(7)), $0) }
  }
  static func name(_ day: String, _ style: Date.FormatStyle) -> String { var s = style; s.timeZone = .gmt; return parse(day).formatted(s) }
  static func nextMidnight(after date: Date, zone: String) -> Date {
    var c = Calendar(identifier: .gregorian)
    c.timeZone = TimeZone(identifier: zone) ?? .current
    return c.startOfDay(for: c.date(byAdding: .day, value: 1, to: date)!)
  }
}
