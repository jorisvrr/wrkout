import AppIntents

/// The button for a planned workout on the Calendar widget. Runs in the widget itself, so WRKOUT stays closed.
struct CompletePlan: AppIntent {
  static let title: LocalizedStringResource = "Complete a planned workout"
  static let description = IntentDescription("Marks a workout you planned in WRKOUT as completed.")
  static let openAppWhenRun = false
  /// It only makes sense for a plan that is on the widget.
  static let isDiscoverable = false

  @Parameter(title: "Planned workout") var plan: String
  init() {}
  init(plan: String) { self.plan = plan }

  func perform() async throws -> some IntentResult {
    // Only a plan that is still open; tapping a completed one again changes nothing.
    guard let id = UUID(uuidString: plan), Store.shared.marks()?.contains(where: { $0.planned && $0.id == plan }) == true else { return .result() }
    try Sync.complete(plan: id)
    Sync.deliverAfterTap()
    return .result()
  }
}
