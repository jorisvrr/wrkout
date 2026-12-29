import SwiftUI
import WidgetKit

struct ConditionWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: Kind.condition.rawValue, provider: Provider(kind: .condition)) { ConditionView(entry: $0) }
      .configurationDisplayName("Condition").description("Strain, recovery and sleep, estimated by WRKOUT from your Fitbit data.").supportedFamilies([.systemMedium, .systemLarge])
  }
}

struct ConditionView: View {
  let entry: WidgetEntry
  @Environment(\.widgetFamily) private var family

  var body: some View {
    let large = family == .systemLarge
    Frame(entry: entry, title: "Condition", icon: "waveform.path.ecg", note: large ? nil : note, refreshes: true) { b in
      let h = b.health
      if large {
        Text("Estimates by WRKOUT, not Fitbit scores").font(.caption).foregroundStyle(.secondary).padding(.top, 2)
        Spacer(minLength: 10)
        rings(h, size: 88)
        Spacer(minLength: 12)
        HStack { Text("Measured by Fitbit"); Spacer(); RefreshButton(text: entry.healthStatus, warn: h.outdated).fontWeight(.regular) }
          .font(.caption.weight(.semibold)).padding(.bottom, 4)
        VStack(spacing: 0) {
          row("Time asleep", h.measured.sleepMinutes.map { "\($0 / 60) h \($0 % 60) min" })
          row("Resting heart rate", h.measured.restingHeartRate.map { "\(Int($0.rounded())) bpm" })
          row("Heart rate variability", h.measured.hrvMs.map { "\(Int($0.rounded())) ms" })
        }
      } else {
        Spacer(minLength: 6)
        // A little smaller when a score has to explain why it is missing.
        rings(h, size: [h.strain, h.recovery, h.sleep].contains { $0.reason != nil } ? 54 : 66)
      }
    }
  }
  /// Always says that these are estimates, and also when the measurements behind them are old.
  private var note: String {
    guard let h = entry.board?.health, h.outdated || entry.staleSince != nil else { return "WRKOUT estimates" }
    return "Estimates, \(entry.healthStatus.prefix(1).lowercased() + entry.healthStatus.dropFirst())"
  }
  private func rings(_ h: Board.Health, size: CGFloat) -> some View {
    HStack(alignment: .top, spacing: 8) {
      ScoreRing(name: "Strain", score: h.strain, color: .strain, size: size, outdated: h.outdated)
      ScoreRing(name: "Recovery", score: h.recovery, color: .recovery, size: size, outdated: h.outdated)
      ScoreRing(name: "Sleep", score: h.sleep, color: .sleep, size: size, outdated: h.outdated)
    }
  }
  private func row(_ name: LocalizedStringKey, _ value: String?) -> some View {
    HStack { Text(name).foregroundStyle(.secondary); Spacer(); Text(value ?? "No data").fontWeight(.semibold).monospacedDigit().foregroundStyle(value == nil ? .secondary : .primary) }
      .font(.footnote).frame(minHeight: 26).overlay(alignment: .top) { Rectangle().fill(.white.opacity(0.1)).frame(height: 0.5) }
      .accessibilityElement(children: .combine)
  }
}

/// The ring fills up to 100%; a very hard day can go past it, and then the number says so.
struct ScoreRing: View {
  let name: String, score: Board.Score, color: Color, size: CGFloat, outdated: Bool
  var body: some View {
    let width = size / 9, value = score.value
    VStack(spacing: 5) {
      ZStack {
        if value == nil { Circle().strokeBorder(.white.opacity(0.22), style: StrokeStyle(lineWidth: width * 0.45, dash: [3, 4])) }
        else { Circle().strokeBorder(color.opacity(0.2), lineWidth: width) }
        Circle().inset(by: width / 2).trim(from: 0, to: CGFloat(min(value ?? 0, 100)) / 100)
          .stroke(color, style: StrokeStyle(lineWidth: width, lineCap: .round)).rotationEffect(.degrees(-90))
          .opacity(value == nil ? 0 : outdated ? 0.45 : 1).widgetAccentable()
          .animation(.smooth(duration: 0.6), value: value)
        Rolling(text: value.map { "\($0)" } ?? "–", value: value.map(Double.init), size: size * 0.34).foregroundStyle(value == nil ? .secondary : .primary).padding(.horizontal, width * 1.6)
      }
      .frame(width: size, height: size)
      Text(name).font(.caption.weight(.semibold)).lineLimit(1)
      if let reason = score.reason { Text(reason).font(.system(size: 10)).foregroundStyle(.secondary).multilineTextAlignment(.center).lineLimit(2).minimumScaleFactor(0.85) }
    }
    .frame(maxWidth: .infinity)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("\(name), \(value.map { "\($0) percent, estimate" } ?? "not available. \(score.reason ?? "")")")
  }
}
