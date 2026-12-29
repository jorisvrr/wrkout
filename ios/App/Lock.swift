import LocalAuthentication
import SwiftUI

/// Optional protection of this app on this iPhone. It says nothing about the server, which always asks for a key, and nothing
/// about the widgets: those are on the Home Screen on purpose and keep working while the app is locked.
enum LockAfter: Int, CaseIterable, Identifiable {
  case never = -1, always = 0, five = 5, fifteen = 15, hour = 60
  var id: Int { rawValue }
  var name: LocalizedStringKey { switch self { case .never: "Off"; case .always: "Every time"; case .five: "After 5 minutes"; case .fifteen: "After 15 minutes"; case .hour: "After 1 hour" } }
}

@MainActor @Observable
final class AppLock {
  private(set) var locked: Bool
  private(set) var after: LockAfter
  private(set) var failed = false
  private var leftAt: Date?
  private var asking = false
  private let ask: @MainActor (String) async -> Bool
  private let defaults: UserDefaults

  init(defaults: UserDefaults = .standard, ask: @escaping @MainActor (String) async -> Bool = AppLock.faceID) {
    self.defaults = defaults; self.ask = ask
    let after = LockAfter(rawValue: defaults.object(forKey: "lockAfter") as? Int ?? -1) ?? .never
    self.after = after; locked = after != .never // a fresh start always counts as having been away
  }
  /// Face ID, or the passcode of the iPhone when Face ID is not available.
  static func faceID(_ reason: String) async -> Bool {
    let context = LAContext()
    guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) else { return false }
    return (try? await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason)) ?? false
  }
  /// Changing it asks once as well, both to prove that it works and so that nobody else can switch it off.
  func change(to next: LockAfter) async {
    guard next != after, await ask("Change the lock of WRKOUT") else { return }
    after = next; defaults.set(next.rawValue, forKey: "lockAfter")
  }
  func left(at date: Date = .now) { guard after != .never, !asking else { return }; leftAt = date; if after == .always { locked = true } }
  func returned(at date: Date = .now) async {
    if let leftAt, after != .never, date.timeIntervalSince(leftAt) >= Double(after.rawValue * 60) { locked = true }
    leftAt = nil
    if locked { await unlock() }
  }
  func unlock() async {
    guard locked, !asking else { return }
    asking = true; defer { asking = false }
    failed = false
    if await ask("Open WRKOUT") { locked = false } else { failed = true }
  }
}

struct LockedView: View {
  let lock: AppLock
  var body: some View {
    VStack(spacing: 18) {
      Image(systemName: "lock.fill").font(.system(size: 40)).foregroundStyle(Color.lime)
      Text("WRKOUT is locked").font(.title3.weight(.semibold))
      Button("Unlock") { Task { await lock.unlock() } }.buttonStyle(.glassProminent).foregroundStyle(Color.graphite).controlSize(.large)
      if lock.failed { Text("Your widgets keep working.").font(.footnote).foregroundStyle(.secondary) }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.graphite)
  }
}
