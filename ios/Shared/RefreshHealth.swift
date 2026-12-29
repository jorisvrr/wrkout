import AppIntents

/// The time on the Steps and Condition widgets is also a button: it asks Google for new measurements right away, without opening WRKOUT.
struct RefreshHealth: AppIntent {
  static let title: LocalizedStringResource = "Refresh measurements"
  static let description = IntentDescription("Fetches the latest Fitbit measurements for WRKOUT.")
  static let openAppWhenRun = false

  func perform() async throws -> some IntentResult {
    let shown = Board.current()
    // Without a connection the widget keeps what it has and says since when; that is not an error to interrupt anyone with.
    try? await Sync.shared.refresh(now: true)
    Sync.reload(changedSince: shown)
    return .result()
  }
}
