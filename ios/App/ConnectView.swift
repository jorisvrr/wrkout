import SwiftUI

struct ConnectView: View {
  @Environment(Model.self) private var model
  @AppStorage("address") private var address = Bundle.main.object(forInfoDictionaryKey: "WRKOUTServer") as? String ?? ""
  @State private var password = ""
  @State private var busy = false
  @State private var error: String?
  @FocusState private var focus: Field?
  private enum Field { case address, password }

  var body: some View {
    NavigationStack {
      Form {
        Section {
          TextField("Address", text: $address, prompt: Text(verbatim: "wrkout.example.com"))
            .keyboardType(.URL).textContentType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
            .focused($focus, equals: .address).submitLabel(.next).onSubmit { focus = .password }
          SecureField("Password", text: $password).textContentType(.password)
            .focused($focus, equals: .password).submitLabel(.go).onSubmit(connect)
        } footer: {
          if let error = error ?? model.problem { Text(error).foregroundStyle(.red) }
          else { Text("Use the address and password of your WRKOUT web app. The password is not stored on this iPhone.") }
        }
        Section {
          Button(action: connect) { HStack { Spacer(); if busy { ProgressView() } else { Text("Connect").bold() }; Spacer() }.frame(minHeight: 32) }
            .buttonStyle(.glassProminent).foregroundStyle(Color.graphite)
            .disabled(busy || address.isEmpty || password.isEmpty)
            .listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
        }
      }
      .navigationTitle("Connect WRKOUT")
    }
  }
  private func connect() {
    guard !busy, !address.isEmpty, !password.isEmpty else { return }
    busy = true; error = nil; focus = nil
    Task {
      do { try await model.connect(address: address, password: password) } catch { self.error = error.localizedDescription }
      busy = false
    }
  }
}
