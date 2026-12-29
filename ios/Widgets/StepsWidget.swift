import SwiftUI
import WidgetKit

struct StepsWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: Kind.steps.rawValue, provider: Provider(kind: .steps)) { StepsView(entry: $0) }
      .configurationDisplayName("Steps").description("Your steps today and when you moved.").supportedFamilies([.systemSmall, .systemMedium])
  }
}

struct StepsView: View {
  let entry: WidgetEntry
  @Environment(\.widgetFamily) private var family

  var body: some View {
    Frame(entry: entry, title: "Steps", icon: "figure.walk", note: family == .systemMedium ? entry.healthStatus : nil, refreshes: true) { b in
      let steps = b.health.steps
      if family == .systemSmall {
        Spacer(minLength: 2)
        number(steps)
        RefreshButton(text: entry.healthStatus, warn: b.health.outdated)
        Spacer(minLength: 6)
        HourBars(hourly: steps.hourly).frame(maxHeight: 44)
      } else {
        HStack(alignment: .bottom, spacing: 18) {
          VStack(alignment: .leading, spacing: 2) {
            Spacer(minLength: 0)
            number(steps, size: 40)
            StatusLine(text: steps.value == nil ? "No steps recorded yet" : busiest(steps.hourly))
          }
          .frame(width: 118, alignment: .leading)
          VStack(spacing: 3) {
            HourBars(hourly: steps.hourly)
            HStack(spacing: 0) { ForEach([0, 6, 12, 18], id: \.self) { Text(String(format: "%02d", $0)).frame(maxWidth: .infinity, alignment: .leading) } }
              .font(.system(size: 10)).foregroundStyle(.secondary).monospacedDigit()
          }
          .padding(.top, 10)
        }
      }
    }
  }
  @ViewBuilder private func number(_ s: Board.Steps, size: CGFloat = 34) -> some View {
    // No measurement is a dash, not a zero.
    Rolling(text: s.value?.formatted() ?? "–", value: s.value.map(Double.init), size: size)
      .accessibilityLabel(s.value.map { "\($0.formatted()) steps today" } ?? "No steps recorded yet today")
  }
  private func busiest(_ hourly: [Int?]?) -> String {
    guard let h = hourly?.map({ $0 ?? 0 }), let top = h.max(), top > 0 else { return "" }
    return String(format: "Busiest at %02d:00", h.firstIndex(of: top)!)
  }
}

/// One bar per hour. Hours above your average today are bright, as in the app; hours without steps keep a small stub.
struct HourBars: View {
  let hourly: [Int?]?
  var body: some View {
    let hours = (0..<24).map { i in hourly.flatMap { i < $0.count ? $0[i] : nil } ?? 0 }
    let top = max(hours.max() ?? 0, 1), active = hours.filter { $0 > 0 }, average = Double(active.reduce(0, +)) / Double(max(1, active.count))
    GeometryReader { g in
      HStack(alignment: .bottom, spacing: 2) {
        ForEach(0..<24, id: \.self) { i in
          Capsule().fill(Color.lime.opacity(hours[i] == 0 ? 0.16 : Double(hours[i]) > average ? 1 : 0.45))
            .frame(height: hours[i] == 0 ? 3 : max(4, g.size.height * CGFloat(hours[i]) / CGFloat(top)))
        }
      }
      .frame(maxHeight: .infinity, alignment: .bottom)
      .widgetAccentable()
      .animation(.smooth(duration: 0.5), value: hours)
    }
    .accessibilityHidden(true)
  }
}
