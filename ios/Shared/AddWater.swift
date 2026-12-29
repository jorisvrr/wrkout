import AppIntents

/// The buttons on the Water widget. Runs in the widget itself, so WRKOUT stays closed. Also usable in Shortcuts and with Siri.
struct AddWater: AppIntent {
  static let title: LocalizedStringResource = "Add water"
  static let description = IntentDescription("Adds water to today in WRKOUT.")
  static let openAppWhenRun = false

  @Parameter(title: "Amount in millilitres", inclusiveRange: (1, 5000)) var amountMl: Int
  init() {}
  init(amountMl: Int) { self.amountMl = amountMl }
  static var parameterSummary: some ParameterSummary { Summary("Add \(\.$amountMl) ml of water") }

  func perform() async throws -> some IntentResult {
    // Returning is what makes iOS redraw the widget, so the network does not get to hold it up.
    _ = try Sync.log(amountMl, source: "widget")
    Sync.deliverAfterTap()
    return .result()
  }
}
