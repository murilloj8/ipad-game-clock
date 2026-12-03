import SwiftUI
import UIKit

enum SettingsKey {
    static let color = "digitColor"
    static let sound = "sound"
    static let volume = "volume"
    static let durationMs = "durationMs"
    static let ambienceOn = "ambienceOn"
    static let ambience = "ambience"
    static let ambienceVolume = "ambienceVolume"
    static let ambienceOnlyRunning = "ambienceOnlyRunning"
    static let lastCustomMs = "lastCustomMs"
}

struct ContentView: View {
    @State private var model = ClockViewModel(
        durationMs: UserDefaults.standard.object(forKey: SettingsKey.durationMs) as? Double ?? 12 * 60_000
    )
    @State private var showSettings = false
    @Environment(\.scenePhase) private var scenePhase

    @AppStorage(SettingsKey.color) private var colorHex = "#ff2a1f"
    @AppStorage(SettingsKey.sound) private var soundID = "buzzer"
    @AppStorage(SettingsKey.volume) private var volume = 0.9
    @AppStorage(SettingsKey.ambienceOn) private var ambienceOn = false
    @AppStorage(SettingsKey.ambience) private var ambienceID = "excited"
    @AppStorage(SettingsKey.ambienceVolume) private var ambienceVolume = 0.5
    @AppStorage(SettingsKey.ambienceOnlyRunning) private var ambienceOnlyRunning = false

    private var digitOpacity: Double {
        if model.flashDim { return 0.08 }
        return model.isPaused ? 0.85 : 1
    }

    var body: some View {
        ZStack(alignment: .topTrailing) {
            Color.black.ignoresSafeArea()

            SevenSegmentView(text: model.display, tenthsMode: model.tenthsMode, color: Color(hex: colorHex))
                .opacity(digitOpacity)
                .shadow(color: Color(hex: colorHex).opacity(0.5), radius: 6)
                .padding(24)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .contentShape(Rectangle())
                // The gear is a child of the face, not a sibling button: the face's full-screen
                // tap/long-press gestures otherwise took the gear's taps (tapping the gear
                // started/stopped the clock and settings never opened). A child's gesture
                // wins over its parent's.
                .overlay(alignment: .topTrailing) { gear }
                // A tap toggles; holding 1 s resets. A tap never resets.
                .onTapGesture { model.toggle() }
                .onLongPressGesture(minimumDuration: 1.0) { model.reset() }
        }
        .statusBarHidden(true)
        .persistentSystemOverlays(.hidden)
        .sheet(isPresented: $showSettings) {
            SettingsView(model: model)
        }
        .onAppear {
            #if DEBUG
            // Screenshot/layout checks: `-openSettings <game|sound|display>` opens that tab.
            if UserDefaults.standard.string(forKey: "openSettings") != nil { showSettings = true }
            #endif
            model.soundID = soundID
            AudioEngine.shared.volume = Float(volume)
            AmbienceEngine.shared.volume = Float(ambienceVolume)
            syncAmbience()
        }
        .onChange(of: ambienceOn) { _, _ in syncAmbience() }
        .onChange(of: ambienceID) { _, _ in syncAmbience() }
        .onChange(of: ambienceOnlyRunning) { _, _ in syncAmbience() }
        .onChange(of: ambienceVolume) { _, newValue in AmbienceEngine.shared.volume = Float(newValue) }
        .onChange(of: soundID) { _, newValue in model.soundID = newValue }
        .onChange(of: volume) { _, newValue in AudioEngine.shared.volume = Float(newValue) }
        .onChange(of: model.isRunning) { _, running in
            syncIdleTimer()
            if running { showSettings = false }
            syncAmbience()
        }
        .onChange(of: model.isPaused) { _, _ in syncIdleTimer() }
        // iOS can reset the idle timer flag while the app is in the background, so apply it
        // again every time the app becomes active.
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { syncIdleTimer() }
        }
    }

    private var gear: some View {
        Image(systemName: "gearshape.fill")
            .font(.system(size: 22))
            .foregroundStyle(.white)
            .frame(width: 48, height: 48)
            .opacity(model.isRunning ? 0.06 : 0.35) // still tappable while nearly invisible
            .animation(.easeInOut(duration: 0.6), value: model.isRunning)
            .contentShape(Rectangle())
            .onTapGesture { showSettings = true }
            .padding(8)
            .accessibilityElement()
            .accessibilityLabel("Settings")
            .accessibilityAddTraits(.isButton)
            .accessibilityAction { showSettings = true }
    }

    /// Keeps the display on while a game is in progress (running, or paused mid-game).
    /// Toggling off then on re-arms the flag even if iOS already thinks it's set.
    private func syncIdleTimer() {
        let keepOn = model.isRunning || model.isPaused
        UIApplication.shared.isIdleTimerDisabled = false
        UIApplication.shared.isIdleTimerDisabled = keepOn
    }

    /// Crowd noise plays when enabled, and (optionally) only while the clock runs.
    private func syncAmbience() {
        let engine = AmbienceEngine.shared
        engine.setScenario(ambienceID)
        if ambienceOn && (!ambienceOnlyRunning || model.isRunning) {
            engine.start()
        } else {
            engine.stop()
        }
    }
}

extension Color {
    init(hex: String) {
        var s = hex.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.hasPrefix("#") { s.removeFirst() }
        let v = UInt64(s, radix: 16) ?? 0xff2a1f
        self.init(red: Double((v >> 16) & 0xff) / 255,
                  green: Double((v >> 8) & 0xff) / 255,
                  blue: Double(v & 0xff) / 255)
    }

    var hexString: String {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        UIColor(self).getRed(&r, green: &g, blue: &b, alpha: &a)
        func byte(_ c: CGFloat) -> Int { Int((min(1, max(0, c)) * 255).rounded()) }
        return String(format: "#%02x%02x%02x", byte(r), byte(g), byte(b))
    }
}

#Preview {
    ContentView()
}
