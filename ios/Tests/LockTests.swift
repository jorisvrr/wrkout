import Foundation
import Testing
@testable import WRKOUT

@MainActor struct LockTests {
  final class Asker { var answer = true; var asked = 0 }
  private func make(_ after: LockAfter?) -> (AppLock, Asker, UserDefaults) {
    let d = UserDefaults(suiteName: "lock-\(UUID())")!, a = Asker()
    if let after { d.set(after.rawValue, forKey: "lockAfter") }
    return (AppLock(defaults: d) { _ in a.asked += 1; return a.answer }, a, d)
  }
  @Test func offByDefault() async {
    let (lock, a, _) = make(nil)
    #expect(!lock.locked); lock.left(); await lock.returned(at: .now + 99_999)
    #expect(!lock.locked && a.asked == 0)
  }
  @Test func everyTime() async {
    let (lock, a, _) = make(.always)
    #expect(lock.locked); a.answer = false; await lock.returned(); #expect(lock.locked && lock.failed)
    a.answer = true; await lock.unlock(); #expect(!lock.locked)
    lock.left(); #expect(lock.locked, "locked on leaving, so the app switcher shows nothing")
  }
  @Test func afterAWhile() async {
    let (lock, a, _) = make(.five)
    await lock.returned(); #expect(!lock.locked && a.asked == 1)
    let t = Date.now
    lock.left(at: t); await lock.returned(at: t + 290); #expect(!lock.locked && a.asked == 1)
    a.answer = false; lock.left(at: t); await lock.returned(at: t + 301); #expect(lock.locked && a.asked == 2)
  }
  @Test func changingAsksFirst() async {
    let (lock, a, d) = make(.always)
    await lock.unlock(); a.answer = false; await lock.change(to: .never); #expect(lock.after == .always)
    a.answer = true; await lock.change(to: .never); #expect(lock.after == .never && d.integer(forKey: "lockAfter") == -1)
  }
}
