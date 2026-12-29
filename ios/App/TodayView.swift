import SwiftUI

/// The companion exists for the widgets: it holds the connection and shows what they show. The full app is the web app.
struct TodayView: View {
  @Environment(Model.self) private var model
  @Environment(AppLock.self) private var lock
  @Environment(\.openURL) private var openURL
  @State private var leaving = false

  var body: some View {
    NavigationStack {
      List {
        if model.snapshot?.fixtures == true { Label("Fixture data, not your own measurements", systemImage: "testtube.2").foregroundStyle(.yellow) }
        Section("Water") {
          VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .firstTextBaseline, spacing: 5) {
              Text(litres(model.waterMl)).font(.system(.largeTitle, design: .rounded, weight: .bold)).monospacedDigit().contentTransition(.numericText(value: Double(model.waterMl)))
              Text("L").font(.title3).foregroundStyle(.secondary)
              Spacer()
              if model.lastAdded != nil { Button("Undo") { Task { await model.undo() } }.buttonStyle(.borderless) }
            }
            HStack(spacing: 10) {
              ForEach(model.snapshot?.water.quickAdd ?? [250, 500], id: \.self) { ml in
                Button { Task { await model.add(ml) } } label: { Text("+\(ml) ml").fontWeight(.semibold).frame(maxWidth: .infinity, minHeight: 32) }
                  .buttonStyle(.bordered).buttonBorderShape(.capsule)
                  .accessibilityLabel("Add \(ml) millilitres of water")
              }
            }
          }
          .padding(.vertical, 6)
          .sensoryFeedback(.success, trigger: model.lastAdded?.id) { _, new in new != nil }
        }
        if let b = model.board, let plans = b.month?.plans, !plans.isEmpty {
          Section("Planned today") {
            ForEach(plans) { p in
              Button { Task { await model.complete(p.planId ?? "") } } label: {
                Label { Text(p.title).foregroundStyle(.primary) } icon: { Image(systemName: p.planned ? "circle" : "checkmark.circle.fill").contentTransition(.symbolEffect(.replace)).foregroundStyle(Color(hex: b.categories[p.categoryId]?.color ?? "#8F9289")) }
              }
              .disabled(!p.planned)
              .accessibilityLabel(p.planned ? "Mark \(p.title) as completed" : "\(p.title), completed")
            }
          }
        }
        if let s = model.snapshot {
          Section {
            LabeledContent("Steps", value: s.steps.value?.formatted() ?? "No data")
            score("Recovery", s.scores.recovery)
            score("Sleep", s.scores.sleep)
            score("Strain", s.scores.strain)
            LabeledContent("Workouts this month", value: (model.board?.month?.sessions ?? s.month.sessions).formatted())
          } header: { Text("Today") } footer: { Text("Recovery, sleep and strain are WRKOUT estimates, not Fitbit scores.") }
        }
        Section {
          Picker("Lock with Face ID", systemImage: "faceid", selection: Binding(get: { lock.after }, set: { next in Task { await lock.change(to: next) } })) { ForEach(LockAfter.allCases) { Text($0.name).tag($0) } }
        } footer: { Text("Only for this app. The widgets stay visible and keep working.") }
        Section {
          if let server = Store.shared.server { Button("Open the full app", systemImage: "safari") { openURL(server) } }
          Button("Disconnect this iPhone", systemImage: "iphone.slash", role: .destructive) { leaving = true }
            .confirmationDialog("Disconnect this iPhone?", isPresented: $leaving, titleVisibility: .visible) { Button("Disconnect", role: .destructive) { Task { await model.disconnect() } } }
              message: { Text("The widgets stop updating. Your data stays on the server.") }
        } footer: {
          VStack(alignment: .leading, spacing: 4) {
            if model.unsent > 0 { Text("\(model.unsent) \(model.unsent == 1 ? "entry" : "entries") waiting for a connection.") }
            if let p = model.problem { Text(p).foregroundStyle(.red) }
            if let t = model.fetchedAt { Text("Updated \(t.formatted(date: .abbreviated, time: .shortened))") }
          }
        }
      }
      .navigationTitle("WRKOUT")
      .refreshable { await model.refresh() }
    }
  }
  private func score(_ name: String, _ s: Snapshot.Score) -> some View { LabeledContent(name, value: s.value.map { "\($0)%" } ?? "Not available") }
}
