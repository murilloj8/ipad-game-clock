import SwiftUI

@main
struct GameClockApp: App {
    init() {
        // Configure the audio session and preload all sounds at launch.
        _ = AudioEngine.shared
    }

    var body: some Scene {
        WindowGroup {
            ContentView()
                .preferredColorScheme(.dark)
        }
    }
}
