import AppIntents
import SwiftUI
import WidgetKit

struct CalendarWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: Kind.calendar.rawValue, provider: Provider(kind: .calendar)) { CalendarView(entry: $0) }
      .configurationDisplayName("Calendar").description("This month’s workouts and plans. Complete today’s plan with a tap.").supportedFamilies([.systemMedium, .systemLarge])
  }
}

struct CalendarView: View {
  let entry: WidgetEntry
  @Environment(\.widgetFamily) private var family

  var body: some View {
    let large = family == .systemLarge, day = entry.board?.day ?? Day.string(entry.date, zone: TimeZone.current.identifier)
    let name = Day.name(day, .dateTime.month(.wide)), status = entry.status(unsent: entry.board?.month?.unsent ?? 0)
    Frame(entry: entry, title: "\(name)", icon: "calendar", note: status.isEmpty ? nil : status) { b in
      if let m = b.month {
        if large {
          HStack(alignment: .firstTextBaseline) { sessions(m); Spacer(); streak(m) }.padding(.top, 4)
          MonthGrid(month: m, categories: b.categories, large: true).padding(.top, 8)
          Group { if m.plans.isEmpty { legend(b) } else { HStack(spacing: 8) { ForEach(m.plans.prefix(2)) { PlanButton(plan: $0, category: b.categories[$0.categoryId]) } } } }
            .frame(height: 36).padding(.top, 8)
        } else {
          HStack(alignment: .top, spacing: 14) {
            VStack(alignment: .leading, spacing: 1) {
              sessions(m); streak(m)
              Spacer(minLength: 2)
              // The first that is still open; when all are done, the last one stays to show that it counted.
              if let plan = m.plans.first(where: \.planned) ?? m.plans.last { PlanButton(plan: plan, category: b.categories[plan.categoryId]) }
            }
            .frame(width: 108, alignment: .leading)
            MonthGrid(month: m, categories: b.categories, large: false)
          }
          .padding(.top, 5)
        }
      }
    }
  }
  private func sessions(_ m: Board.Month) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: 5) {
      Rolling(text: "\(m.sessions)", value: Double(m.sessions), size: 28)
      Text(m.sessions == 1 ? "workout" : "workouts").font(.footnote).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.8)
    }
    .accessibilityElement(children: .ignore).accessibilityLabel("\(m.sessions) \(m.sessions == 1 ? "workout" : "workouts") completed this month")
  }
  private func streak(_ m: Board.Month) -> some View {
    HStack(spacing: 4) {
      Image(systemName: "flame.fill").foregroundStyle(Color.lime).widgetAccentable()
      Text("\(m.streak) \(m.streak == 1 ? "week" : "weeks")").monospacedDigit().contentTransition(.numericText(value: Double(m.streak))).animation(.snappy(duration: 0.35), value: m.streak)
    }
    .font(.footnote.weight(.semibold)).lineLimit(1)
    .accessibilityElement(children: .ignore).accessibilityLabel("Streak of \(m.streak) \(m.streak == 1 ? "week" : "weeks")")
  }
  private func legend(_ b: Board) -> some View {
    let used = Set(b.month?.cells.flatMap { $0.segments.map(\.categoryId) } ?? [])
    return HStack(spacing: 14) {
      ForEach(b.categories.values.filter { used.contains($0.id) }.sorted { $0.name < $1.name }.prefix(4), id: \.id) { c in
        HStack(spacing: 5) { Circle().fill(Color(hex: c.color)).frame(width: 7, height: 7); Text(c.name).lineLimit(1) }
      }
      Spacer(minLength: 0)
    }
    .font(.caption).foregroundStyle(.secondary)
  }
}

/// The whole month, Monday first. Completed is the full colour of the activity and planned a quarter of it.
struct MonthGrid: View {
  let month: Board.Month, categories: [String: Snapshot.Category], large: Bool
  var body: some View {
    let slots = Array(repeating: Board.Cell?.none, count: month.offset) + month.cells.map(Optional.some)
    let rows = (slots.count + 6) / 7, gap: CGFloat = large ? 3 : 1.5
    VStack(spacing: gap) {
      HStack(spacing: gap) { ForEach(0..<7, id: \.self) { Text(["M", "T", "W", "T", "F", "S", "S"][$0]).frame(maxWidth: .infinity) } }
        .font(.system(size: large ? 10 : 8.5, weight: .semibold)).foregroundStyle(.white.opacity(0.45))
      ForEach(0..<rows, id: \.self) { r in
        HStack(spacing: gap) {
          ForEach(0..<7, id: \.self) { c in
            let i = r * 7 + c
            if i < slots.count, let cell = slots[i] { DayCell(cell: cell, categories: categories, large: large) } else { Color.clear }
          }
        }
        .frame(maxHeight: .infinity)
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(spoken)
  }
  private var spoken: String {
    let days = month.cells.filter { !$0.segments.isEmpty }.map { c in "\(c.number): " + c.segments.map { ($0.planned ? "planned " : "") + (categories[$0.categoryId]?.name ?? $0.title) }.joined(separator: ", ") }
    return days.isEmpty ? "No workouts or plans this month" : days.joined(separator: ". ")
  }
}

/// The date leads. A day with training gets a trace of its colour and one mark per activity; a rest day is only its date.
struct DayCell: View {
  let cell: Board.Cell, categories: [String: Snapshot.Category], large: Bool

  var body: some View {
    let radius: CGFloat = large ? 9 : 5, busy = !cell.segments.isEmpty
    VStack(spacing: large ? 2.5 : 1) {
      Text("\(cell.number)").font(.system(size: large ? 13 : 10, weight: cell.isToday ? .bold : busy ? .semibold : .regular)).monospacedDigit().minimumScaleFactor(0.8)
        .foregroundStyle(cell.isToday ? Color.graphite : .white.opacity(busy ? 1 : cell.isFuture ? 0.42 : 0.64))
        .frame(width: large ? 23 : 15, height: large ? 17 : 11.5)
        .background { if cell.isToday { Capsule().fill(Color.lime).widgetAccentable() } }
      HStack(spacing: large ? 2.5 : 1.5) {
        // The ID is the plan's, also after it was completed, so iOS fades this very mark from a quarter to the full colour.
        ForEach(cell.segments) { s in
          Capsule().fill(color(s)).opacity(s.planned ? 0.25 : 1).frame(maxWidth: cell.segments.count > 1 ? (large ? 8 : 5) : (large ? 16 : 10))
            .animation(.smooth(duration: 0.6), value: s.planned)
        }
      }
      .frame(height: large ? 4 : 2.5).padding(.horizontal, 2).widgetAccentable()
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background {
      if let first = cell.segments.first, let last = cell.segments.last {
        ZStack {
          wash(first, 0.24, .topLeading, .bottomTrailing); wash(last, cell.segments.count > 1 ? 0.24 : 0.12, .bottomTrailing, .topLeading)
        }
        .clipShape(.rect(cornerRadius: radius))
      }
    }
  }
  private func wash(_ s: Board.Segment, _ share: Double, _ from: UnitPoint, _ to: UnitPoint) -> some View {
    LinearGradient(colors: [color(s).opacity(share), color(s).opacity(0)], startPoint: from, endPoint: to).opacity(s.planned ? 0.25 : 1).animation(.smooth(duration: 0.6), value: s.planned)
  }
  private func color(_ s: Board.Segment) -> Color { Color(hex: categories[s.categoryId]?.color ?? "#8A93A0") }
}

/// Today's plan. A tap completes it right here: the circle becomes a tick and the colour fills in, here and in the calendar.
struct PlanButton: View {
  let plan: Board.Segment, category: Snapshot.Category?
  var body: some View {
    let hex = category?.color ?? "#8F9289", light = Color.luminance(hex) > 0.4
    Button(intent: CompletePlan(plan: plan.planId ?? "")) {
      HStack(spacing: 6) {
        Image(systemName: plan.planned ? "circle" : "checkmark.circle.fill").contentTransition(.symbolEffect(.replace)).font(.system(size: 17, weight: .semibold))
        Text(plan.title).font(.footnote.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.85)
        Spacer(minLength: 0)
      }
      .foregroundStyle(!plan.planned && light ? Color.graphite : .white)
      .padding(.horizontal, 9).frame(maxWidth: .infinity, minHeight: 36, maxHeight: 36)
      .background { Capsule().fill(Color(hex: hex)).opacity(plan.planned ? 0.25 : 1).widgetAccentable() }
      .animation(.smooth(duration: 0.6), value: plan.planned)
    }
    // Not `.disabled` once completed: iOS would dim it, and completed has to be the full colour. A second tap does nothing.
    .buttonStyle(.plain)
    .accessibilityLabel(plan.planned ? "Mark \(plan.title) as completed" : "\(plan.title), completed")
  }
}
