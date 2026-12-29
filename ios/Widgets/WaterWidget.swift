import AppIntents
import SwiftUI
import WidgetKit

struct WaterWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: Kind.water.rawValue, provider: Provider(kind: .water)) { WaterView(entry: $0) }
      .configurationDisplayName("Water").description("Your water today, with buttons to add a glass.").supportedFamilies([.systemSmall, .systemMedium])
  }
}

struct WaterView: View {
  let entry: WidgetEntry
  @Environment(\.widgetFamily) private var family

  var body: some View {
    let small = family == .systemSmall
    Frame(entry: entry, title: "Water", icon: "drop.fill", note: small ? nil : entry.status(unsent: entry.board?.water.unsent ?? 0)) { b in
      Spacer(minLength: 4)
      HStack(alignment: .firstTextBaseline, spacing: 4) {
        Rolling(text: litres(b.water.totalMl), value: Double(b.water.totalMl))
        Text("L").font(.headline).foregroundStyle(.secondary)
      }
      .accessibilityElement(children: .ignore)
      .accessibilityLabel("\(litres(b.water.totalMl)) litres of water today")
      if small { StatusLine(text: entry.status(unsent: b.water.unsent)) }
      Spacer(minLength: 6)
      HStack(spacing: 8) {
        ForEach(Array(b.water.amounts.prefix(small ? 2 : 4)), id: \.self) { ml in
          // Keep `.plain` with a drawn shape, on every widget. With `.bordered` the new total was ready in time, but iOS 27.3
          // only showed it at the next touch (seen in the simulator, not checked on a device).
          Button(intent: AddWater(amountMl: ml)) {
            Text(small ? "+\(ml)" : "+\(ml) ml").font(.subheadline.weight(.semibold)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.7)
              .frame(maxWidth: .infinity, minHeight: 40)
              .foregroundStyle(Color.lime).background(Color.lime.opacity(0.16), in: .capsule).widgetAccentable()
          }
          .buttonStyle(.plain)
          .accessibilityLabel("Add \(ml) millilitres of water")
        }
      }
    }
  }
}
