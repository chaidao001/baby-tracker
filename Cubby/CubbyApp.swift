import SwiftUI

@main
struct CubbyApp: App {
    var body: some Scene {
        WindowGroup {
            LaunchView().cubbyStyle()
        }
    }
}

private struct LaunchView: View {
    @State private var store: Store?
    @State private var failure: String?

    var body: some View {
        Group {
            if let store {
                Home(store: store)
            } else if let failure {
                VStack(spacing: 16) {
                    Text("Couldn’t open Cubby").font(.title2.bold())
                    Text(failure).multilineTextAlignment(.center)
                    Button("Try again", action: load)
                }.padding(28)
            } else {
                ProgressView().task { load() }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color.paper.ignoresSafeArea())
    }

    private func load() {
        do {
            let url = Bundle.main.url(forResource: "Standards", withExtension: "csv")
            let standards = try Standards(url: url)
            let archive = Archive(file: URL.applicationSupportDirectory
                .appending(path: "Cubby/family.json"))
            store = try Store(archive: archive, standards: standards)
        } catch {
            failure = error.localizedDescription + " Your saved data has not been changed."
        }
    }
}
