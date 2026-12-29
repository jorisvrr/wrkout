import BackgroundTasks
import SwiftUI

@main
struct WRKOUTApp: App {
  @State private var model = Model()
  @State private var lock = AppLock()
  @Environment(\.scenePhase) private var phase
  private static let refresh = (Bundle.main.bundleIdentifier ?? "com.jorisvrr.wrkout") + ".refresh"

  var body: some Scene {
    WindowGroup {
      Group { if lock.locked { LockedView(lock: lock) } else if model.connected { TodayView() } else { ConnectView() } }
        .environment(model).environment(lock).tint(.lime).preferredColorScheme(.dark)
        .onChange(of: phase, initial: true) {
          switch phase {
          case .active: Task { await lock.returned() }; Task { await model.refresh() }
          case .background: lock.left(); Self.plan()
          default: break // Face ID itself makes the app inactive, so that does not count as leaving
          }
        }
    }
    // A second way for the widgets to stay current, next to their own schedule. iOS chooses the moment.
    .backgroundTask(.appRefresh(Self.refresh)) { await Self.plan(); await model.refresh() }
  }
  @MainActor private static func plan() {
    let request = BGAppRefreshTaskRequest(identifier: refresh)
    request.earliestBeginDate = .now + 20 * 60
    try? BGTaskScheduler.shared.submit(request)
  }
}
