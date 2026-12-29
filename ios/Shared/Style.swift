import SwiftUI

extension Color {
  static let lime = Color(hex: "#C0EC68"), graphite = Color(hex: "#111211"), card = Color(hex: "#1C1E1A"), amber = Color(hex: "#FFD166")
  /// One colour per score, the same as in the web app (tokens.css).
  static let strain = Color(hex: "#FF7E9D"), recovery = Color.lime, sleep = Color(hex: "#9C8CFF")

  init(hex: String) {
    let (r, g, b) = Self.parts(hex)
    self.init(red: r, green: g, blue: b)
  }
  static func parts(_ hex: String) -> (Double, Double, Double) {
    let v = Int(hex.dropFirst(), radix: 16) ?? 0x8F9289
    return (Double(v >> 16 & 255) / 255, Double(v >> 8 & 255) / 255, Double(v & 255) / 255)
  }
  /// Relative luminance, to decide between dark and light text on a colour the owner picked.
  static func luminance(_ hex: String) -> Double {
    let (r, g, b) = parts(hex), f = { (c: Double) in c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4) }
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
  }
}
/// 1250 becomes "1.25" and 1500 "1.50", in the number format of the phone. Always two decimals, so digits roll in place.
func litres(_ ml: Int) -> String { (Double(ml) / 1000).formatted(.number.precision(.fractionLength(2))) }
