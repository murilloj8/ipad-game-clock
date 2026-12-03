import SwiftUI

/// App-wide objects shared by the device screen and the TV / external display scene.
@MainActor
enum AppModel {
    static let clock = ClockViewModel(
        durationMs: UserDefaults.standard.object(forKey: SettingsKey.durationMs) as? Double ?? 12 * 60_000
    )
}

@main
struct GameClockApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate

    init() {
        // Configure the audio session and preload all sounds at launch.
        _ = AudioEngine.shared
        // Start listening for purchases and read the unlock state.
        _ = Store.shared
    }

    var body: some Scene {
        WindowGroup {
            ContentView()
                .preferredColorScheme(.dark)
        }
    }
}
