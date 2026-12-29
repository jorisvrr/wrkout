import Foundation

enum ClientError: LocalizedError, Equatable {
  case signedOut, offline, notFound, message(String)
  var errorDescription: String? {
    switch self {
    case .signedOut: "This iPhone was signed out. Connect it again."
    case .offline: "The WRKOUT server could not be reached."
    case .notFound: "This no longer exists on the server."
    case .message(let m): m
    }
  }
}

/// Talks to the same server as the web app, with a token of its own that can be revoked under Settings › Access and Face ID.
struct Client: Sendable {
  let server: URL
  let token: String?
  /// Replaced in tests by a server that loses answers.
  var transport: @Sendable (URLRequest) async throws -> (Data, URLResponse) = { try await Client.session.data(for: $0) }
  /// Short, because a widget only gets a few seconds and falls back to what it has.
  fileprivate static let session: URLSession = {
    let c = URLSessionConfiguration.ephemeral
    c.timeoutIntervalForRequest = 8
    c.waitsForConnectivity = false
    return URLSession(configuration: c)
  }()

  static var current: Client? {
    guard let server = Store.shared.server, let token = Keychain.token else { return nil }
    return Client(server: server, token: token)
  }

  private func send(_ method: String, _ path: String, _ body: (any Encodable)? = nil, query: [String: String] = [:]) async throws -> Data {
    var url = server.appending(path: "api/v1/\(path)")
    if !query.isEmpty { url.append(queryItems: query.map { URLQueryItem(name: $0, value: $1) }) }
    var r = URLRequest(url: url)
    r.httpMethod = method
    if let token { r.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
    if let body { r.httpBody = try JSONEncoder().encode(body); r.setValue("application/json", forHTTPHeaderField: "Content-Type") }
    let data: Data, response: URLResponse
    do { (data, response) = try await transport(r) } catch { throw ClientError.offline }
    let status = (response as? HTTPURLResponse)?.statusCode ?? 0
    if (200..<300).contains(status) { return data }
    struct Failure: Decodable { struct E: Decodable { var code: String; var message: String }; var error: E }
    let failure = try? JSONDecoder().decode(Failure.self, from: data)
    if status == 401, failure?.error.code == "unauthenticated" { throw ClientError.signedOut }
    if status == 404, failure?.error.code == "not_found" { throw ClientError.notFound }
    throw ClientError.message(failure?.error.message ?? "The server answered with error \(status).")
  }

  static func signIn(server: URL, password: String, device: String) async throws -> String {
    struct Body: Encodable { var password: String; var device: String }
    struct Reply: Decodable { var token: String }
    let data = try await Client(server: server, token: nil).send("POST", "auth/login", Body(password: password, device: device))
    guard let reply = try? JSONDecoder().decode(Reply.self, from: data) else { throw ClientError.message("There is no WRKOUT server at this address.") }
    return reply.token
  }
  /// Also lets the server fetch new measurements from Google when its last import is a while ago.
  func snapshot(now: Bool = false) async throws -> Snapshot { try JSONDecoder().decode(Snapshot.self, from: await send("GET", "widgets/snapshot", query: ["sync": now ? "now" : "1"])) }
  /// Sends one instruction. The answer is the whole day, so glasses added on the web come along.
  func deliver(_ w: PendingWater) async throws -> Store.Water {
    struct Body: Encodable { var id: String; var amountMl: Int; var localDate: String; var loggedAt: String; var source: String }
    struct Reply: Decodable { var day: String; var asOf: String; var entries: [Snapshot.Glass] }
    let id = w.id.uuidString.lowercased()
    let data = w.removed ? try await send("DELETE", "water/\(id)")
      : try await send("POST", "water", Body(id: id, amountMl: w.amountMl, localDate: w.localDate, loggedAt: w.loggedAt.formatted(Date.ISO8601FormatStyle(includingFractionalSeconds: true)), source: w.source))
    let r = try JSONDecoder().decode(Reply.self, from: data)
    return .init(day: r.day, entries: r.entries, asOf: r.asOf)
  }
  /// Turns a plan into a completed workout. Returns the server's clock from after it was stored.
  func deliver(_ d: PendingDone) async throws -> String {
    struct Body: Encodable { var workoutId: String }
    struct Reply: Decodable { var asOf: String }
    return try JSONDecoder().decode(Reply.self, from: await send("POST", "plans/\(d.id.uuidString.lowercased())/complete", Body(workoutId: d.workoutId.uuidString.lowercased()))).asOf
  }
  func signOut() async throws { _ = try await send("POST", "auth/logout") }
}
