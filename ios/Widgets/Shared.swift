import SwiftUI
import WidgetKit

/// One moment of any WRKOUT widget. Every widget reads the same board, so they always agree with each other.
struct WidgetEntry: TimelineEntry {
  enum State { case ready, notConnected, signedOut, noData }
  var date: Date
  var state: State
  var board: Board?
  /// Set when the numbers could not be refreshed.
  var staleSince: Date?
}

/// The same for every widget: draw what is on the phone, fetch when that is old, and prepare the next day ahead of time.
struct Provider: TimelineProvider {
  let kind: Kind

  /// Only a shape: WidgetKit shows it redacted while loading.
  func placeholder(in context: Context) -> WidgetEntry { WidgetEntry(date: .now, state: .ready, board: .empty) }
  func getSnapshot(in context: Context, completion: @escaping @Sendable (WidgetEntry) -> Void) {
    // The widget gallery has no connection yet; it shows an empty day instead of invented numbers.
    completion(context.isPreview && Store.shared.cached == nil ? WidgetEntry(date: .now, state: .ready, board: .empty) : entry(at: .now, failure: nil))
  }

  func getTimeline(in context: Context, completion: @escaping @Sendable (Timeline<WidgetEntry>) -> Void) {
    Task {
      let store = Store.shared
      var failure: ClientError?
      if !fresh(store) {
        let shown = Board.current()
        do { try await Sync.shared.refresh() } catch { failure = error as? ClientError ?? .offline }
        // The others get the new answer along with this one, instead of half an hour later.
        Sync.reload(changedSince: shown, except: kind)
      }
      let now = Date.now, midnight = Day.nextMidnight(after: now, zone: store.cached?.snapshot.timezone ?? TimeZone.current.identifier)
      // The entry at midnight starts the new day, and on the first the new month, without needing a connection.
      var dates = [now, midnight]
      // Measurements that stop coming in are shown as old from the moment they are, also without a refresh.
      if kind != .water, kind != .calendar, let synced = Board.current()?.health.syncedAt { dates.append(synced + Board.outdatedAfter + 1) }
      let entries = dates.filter { $0 >= now && $0 <= midnight }.sorted().map { entry(at: $0, failure: failure) }
      completion(Timeline(entries: entries, policy: .after(min(midnight, now + (store.nothingPending ? 30 : 5) * 60))))
    }
  }

  /// After a tap the phone knows the result itself, so the widget redraws from what is stored and waits for nothing. The same
  /// when another widget has just fetched: all of them then show that one answer.
  private func fresh(_ store: Store) -> Bool {
    let recent = { (d: Date?) in d.map { abs($0.timeIntervalSinceNow) < 20 } ?? false }
    guard let c = store.cached else { return false }
    return recent(store.pending.last?.loggedAt) || recent(store.pendingDone.last?.doneAt) || recent(c.waterAt) || recent(c.marksAt) || recent(c.fetchedAt)
  }

  private func entry(at date: Date, failure: ClientError?) -> WidgetEntry {
    if Client.current == nil { return WidgetEntry(date: date, state: .notConnected) }
    if failure == .signedOut { return WidgetEntry(date: date, state: .signedOut) }
    guard let board = Board.current(at: date) else { return WidgetEntry(date: date, state: .noData) }
    return WidgetEntry(date: date, state: .ready, board: board, staleSince: failure == nil ? nil : Store.shared.cached?.fetchedAt)
  }
}

extension Board {
  /// An empty day, for the gallery and the redacted placeholder.
  static var empty: Board {
    let none = Score(), day = Day.string(.now, zone: TimeZone.current.identifier)
    return Board(day: day, water: .init(totalMl: 0, amounts: [250, 500], unsent: 0), health: .init(steps: .init(), strain: none, recovery: none, sleep: none, measured: .init(), outdated: false),
                 month: month(day, [], nil, day), categories: [:], fixtures: false)
  }
}

/// Title, state and background, the same on every widget.
struct Frame<Content: View>: View {
  let entry: WidgetEntry, title: LocalizedStringKey, icon: String
  var note: String?
  /// Makes the note a button that asks for new measurements.
  var refreshes = false
  @ViewBuilder var content: (Board) -> Content

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 6) {
        Image(systemName: icon).foregroundStyle(Color.lime).widgetAccentable()
        Text(title).foregroundStyle(.primary).lineLimit(1).minimumScaleFactor(0.8)
        Spacer(minLength: 0)
        if let note, entry.state == .ready { if refreshes { RefreshButton(text: note) } else { Text(note).font(.caption2).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.8) } }
        if entry.board?.fixtures == true { FixtureBadge() }
      }
      .font(.subheadline.weight(.semibold))
      if entry.state == .ready, let board = entry.board { content(board) } else {
        Spacer(minLength: 8)
        Text(message).font(.footnote).foregroundStyle(.secondary)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    // On the Home Screen iOS replaces this with its own glass when a clear or tinted look is chosen.
    .containerBackground(Color.graphite, for: .widget)
    .environment(\.colorScheme, .dark)
  }
  private var message: LocalizedStringKey {
    switch entry.state {
    case .notConnected: "Open WRKOUT to connect this iPhone"
    case .signedOut: "Signed out. Open WRKOUT to connect again"
    case .noData, .ready: "The server could not be reached yet"
    }
  }
}
/// Made-up numbers are marked on every widget, whatever else it has to say.
struct FixtureBadge: View {
  var body: some View {
    Text("Fixture").font(.system(size: 10, weight: .bold)).lineLimit(1).fixedSize().foregroundStyle(Color.graphite).padding(.horizontal, 5).padding(.vertical, 1.5)
      .background(Color.amber, in: .capsule).accessibilityLabel("Fixture data, not your own")
  }
}

extension WidgetEntry {
  private func time(_ d: Date) -> String {
    Calendar.current.isDate(d, inSameDayAs: date) ? d.formatted(date: .omitted, time: .shortened) : d.formatted(.dateTime.weekday(.abbreviated).hour().minute())
  }
  /// What there is to say about how current the numbers are. Empty when all is well.
  func status(unsent: Int = 0) -> String {
    if unsent > 0 { return "\(unsent) not sent yet" }
    return staleSince.map { "Updated \(time($0))" } ?? ""
  }
  /// For measurements: when Fitbit data last came in counts, not when this widget last asked.
  var healthStatus: String {
    guard let h = board?.health else { return "" }
    if let s = staleSince { return "Updated \(time(s))" }
    guard let synced = h.syncedAt else { return "Fitbit not connected" }
    return h.outdated ? "Last sync \(time(synced))" : "Synced \(time(synced))"
  }
}
/// Always takes its line, also when empty, so nothing moves when it appears.
struct StatusLine: View {
  let text: String
  var warn = false
  var body: some View { Text(text.isEmpty ? " " : text).font(.caption2).foregroundStyle(warn ? AnyShapeStyle(Color.amber) : AnyShapeStyle(.secondary)).lineLimit(1).minimumScaleFactor(0.8) }
}

/// How current the measurements are, and a tap to ask for newer ones. The finger gets more room than the text takes.
struct RefreshButton: View {
  let text: String
  var warn = false
  var body: some View {
    Button(intent: RefreshHealth()) {
      HStack(spacing: 3) { Text(text).lineLimit(1).minimumScaleFactor(0.8); Image(systemName: "arrow.clockwise").font(.system(size: 9, weight: .bold)) }
        .font(.caption2).foregroundStyle(warn ? AnyShapeStyle(Color.amber) : AnyShapeStyle(.secondary)).contentShape(.rect.inset(by: -12))
    }
    .buttonStyle(.plain).accessibilityLabel("\(text). Refresh")
  }
}

/// A number whose digits roll to their new value. Only what changes moves; the rest of the widget stays still.
struct Rolling: View {
  let text: String, value: Double?
  var size: CGFloat = 34
  var body: some View {
    Text(text).font(.system(size: size, weight: .bold, design: .rounded)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.6)
      .contentTransition(.numericText(value: value ?? 0)).animation(.snappy(duration: 0.35), value: value)
  }
}
