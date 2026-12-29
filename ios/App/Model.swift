import SwiftUI
import UIKit
import WidgetKit

@MainActor @Observable
final class Model {
  private(set) var connected = Client.current != nil
  private(set) var snapshot = Store.shared.cached?.snapshot
  private(set) var board = Board.current()
  private(set) var fetchedAt = Store.shared.cached?.fetchedAt
  private(set) var waterMl = Store.shared.water(at: .now) ?? 0
  private(set) var unsent = Store.shared.unsent + Store.shared.unsentDone
  private(set) var problem: String?
  private(set) var lastAdded: PendingWater?

  private func read() {
    snapshot = Store.shared.cached?.snapshot
    fetchedAt = Store.shared.cached?.fetchedAt
    unsent = Store.shared.unsent + Store.shared.unsentDone
    withAnimation(.snappy) { waterMl = Store.shared.water(at: .now) ?? 0; board = Board.current() }
  }
  func refresh() async {
    guard connected else { return }
    do { try await Sync.shared.refresh(); problem = nil } catch {
      problem = error.localizedDescription
      if error as? ClientError == .signedOut { Store.shared.disconnect(); connected = false }
    }
    read()
    WidgetCenter.shared.reloadAllTimelines()
  }
  func connect(address: String, password: String) async throws {
    let url = try Self.serverURL(address)
    let token = try await Client.signIn(server: url, password: password, device: UIDevice.current.name)
    try Store.shared.connect(server: url, token: token)
    connected = true
    await refresh()
  }
  func disconnect() async {
    try? await Client.current?.signOut()
    Store.shared.disconnect()
    connected = false; problem = nil; lastAdded = nil
    WidgetCenter.shared.reloadAllTimelines()
  }
  func add(_ ml: Int) async {
    do { lastAdded = try Sync.log(ml, source: "ios") } catch { problem = error.localizedDescription }
    read()
    await refresh()
  }
  func complete(_ plan: String) async {
    guard let id = UUID(uuidString: plan) else { return }
    do { try Sync.complete(plan: id) } catch { problem = error.localizedDescription }
    read()
    await refresh()
  }
  func undo() async {
    guard var entry = lastAdded else { return }
    lastAdded = nil; entry.removed = true
    do { try Store.shared.enqueue(entry) } catch { problem = error.localizedDescription }
    read()
    await refresh()
  }

  /// Accepts what people type: "wrkout.example.com" becomes https, a name on the home network keeps http.
  nonisolated static func serverURL(_ text: String) throws -> URL {
    var t = text.trimmingCharacters(in: .whitespacesAndNewlines)
    while t.hasSuffix("/") { t.removeLast() }
    if !t.contains("://") {
      let host = t.split(separator: ":").first.map(String.init) ?? ""
      let local = host == "localhost" || host.hasSuffix(".local") || host.range(of: #"^(10|127|192\.168|172\.(1[6-9]|2\d|3[01]))\."#, options: .regularExpression) != nil
      t = (local ? "http://" : "https://") + t
    }
    guard let url = URL(string: t), url.host() != nil else { throw ClientError.message("This is not a valid address.") }
    return url
  }
}
