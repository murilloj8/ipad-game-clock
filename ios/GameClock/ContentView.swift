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
    static let seenHint = "seenHint"
    // Bluetooth remote
    static let remoteEnabled = "remoteEnabled"   // this device is a clock that accepts a remote
    static let remoteCode = "remoteCode"
    static let remoteClockName = "remoteClockName"
    static let remoteMode = "remoteMode"         // this device is a remote
    static let remoteSavedClock = "remoteSavedClock"
    static let remoteSavedCode = "remoteSavedCode"
    static let remoteSavedName = "remoteSavedName"
}

struct ContentView: View {
    /// Shared with the TV / external display scene.
    private let model = AppModel.clock
    private let store = Store.shared
    @State private var showSettings = false
    @Environment(\.scenePhase) private var scenePhase

    @AppStorage(SettingsKey.color) private var colorHex = FreeTier.colorHex
    @AppStorage(SettingsKey.sound) private var soundID = FreeTier.soundID
    @AppStorage(SettingsKey.volume) private var volume = 0.9
    @AppStorage(SettingsKey.ambienceOn) private var ambienceOn = false
    @AppStorage(SettingsKey.ambience) private var ambienceID = "excited"
    @AppStorage(SettingsKey.ambienceVolume) private var ambienceVolume = 0.5
    @AppStorage(SettingsKey.ambienceOnlyRunning) private var ambienceOnlyRunning = false
    @AppStorage(SettingsKey.seenHint) private var seenHint = false
    @AppStorage(SettingsKey.remoteEnabled) private var remoteEnabled = false
    @AppStorage(SettingsKey.remoteMode) private var remoteMode = false

    // Without the unlock, the saved choices are kept but the free ones are used.
    private var effectiveSound: String { store.isUnlocked ? soundID : FreeTier.soundID }
    private var effectiveColor: String { store.isUnlocked ? colorHex : FreeTier.colorHex }

    var body: some View {
        if remoteMode {
            RemoteView { remoteMode = false }
        } else {
            clockScreen
        }
    }

    private var clockScreen: some View {
        ZStack(alignment: .topTrailing) {
            Color.black.ignoresSafeArea()

            ClockFace(model: model, colorHex: effectiveColor)
                .accessibilityElement()
                .accessibilityLabel("Game clock")
                .accessibilityValue(model.spokenTime)
                .accessibilityHint("Double-tap to start or stop.")
                .accessibilityAddTraits(.updatesFrequently)
                .accessibilityAction { model.toggle() }
                .accessibilityAction(named: model.isRunning ? "Stop" : "Start") { model.toggle() }
                .accessibilityAction(named: "Reset") { model.reset() }
                .padding(24)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .contentShape(Rectangle())
                // The gear is a child of the face, not a sibling button: the face's full-screen
                // tap/long-press gestures otherwise took the gear's taps (tapping the gear
                // started/stopped the clock and settings never opened). A child's gesture
                // wins over its parent's.
                .overlay(alignment: .topTrailing) { gear }
                .overlay(alignment: .bottom) {
                    if !seenHint { hint }
                }
                // A tap toggles; holding 1 s resets. A tap never resets.
                .onTapGesture { model.toggle() }
                .onLongPressGesture(minimumDuration: 1.0) { model.reset() }
        }
        .statusBarHidden(true)
        .persistentSystemOverlays(.hidden)
        .sheet(isPresented: $showSettings) {
            SettingsView(model: model, onUseAsRemote: enterRemoteMode)
        }
        .onAppear {
            #if DEBUG
            // Screenshot/layout checks: `-openSettings <game|sound|display>` opens that tab.
            if UserDefaults.standard.string(forKey: "openSettings") != nil { showSettings = true }
            #endif
            model.soundID = effectiveSound
            AudioEngine.shared.volume = Float(volume)
            AmbienceEngine.shared.volume = Float(ambienceVolume)
            syncAmbience()
            syncRemoteServer()
            syncIdleTimer()
        }
        .onChange(of: ambienceOn) { _, _ in syncAmbience() }
        .onChange(of: ambienceID) { _, _ in syncAmbience() }
        .onChange(of: ambienceOnlyRunning) { _, _ in syncAmbience() }
        .onChange(of: store.isUnlocked) { _, _ in
            syncAmbience()
            syncRemoteServer()
        }
        .onChange(of: remoteEnabled) { _, _ in syncRemoteServer() }
        .onChange(of: ambienceVolume) { _, newValue in AmbienceEngine.shared.volume = Float(newValue) }
        .onChange(of: effectiveSound) { _, newValue in model.soundID = newValue }
        .onChange(of: volume) { _, newValue in AudioEngine.shared.volume = Float(newValue) }
        .onChange(of: model.isRunning) { _, running in
            syncIdleTimer()
            if running {
                showSettings = false
                seenHint = true
            }
            syncAmbience()
        }
        .onChange(of: showSettings) { _, shown in
            if shown { seenHint = true }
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

    /// Shown until the clock is first started or settings are first opened.
    private var hint: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 18) { hintItems }
            VStack(alignment: .leading, spacing: 8) { hintItems }
        }
        .font(.callout)
        .foregroundStyle(.white.opacity(0.85))
        .padding(.horizontal, 18)
        .padding(.vertical, 12)
        .background(.white.opacity(0.12), in: RoundedRectangle(cornerRadius: 14))
        .padding(.bottom, 24)
        .padding(.horizontal, 16)
        .allowsHitTesting(false) // taps go through to the clock
        .accessibilityHidden(true) // VoiceOver reads the clock's hint and actions instead
    }

    @ViewBuilder private var hintItems: some View {
        Label("Tap to start or stop", systemImage: "hand.tap")
        Label("Hold 1 second to reset", systemImage: "arrow.counterclockwise")
        Label("Gear, top right: settings", systemImage: "gearshape")
    }

    /// The clock accepts a Bluetooth remote while "Allow a remote" is on and the unlock is owned.
    private func syncRemoteServer() {
        RemoteServer.shared.setEnabled(remoteEnabled && store.isUnlocked)
    }

    /// This device becomes a remote: the local clock, crowd and Bluetooth clock side stop.
    private func enterRemoteMode() {
        model.stop()
        AmbienceEngine.shared.stop()
        RemoteServer.shared.setEnabled(false)
        remoteMode = true
    }

    /// Keeps the display on while a game is in progress (running, or paused mid-game).
    /// Toggling off then on re-arms the flag even if iOS already thinks it's set.
    private func syncIdleTimer() {
        let keepOn = model.isRunning || model.isPaused
        UIApplication.shared.isIdleTimerDisabled = false
        UIApplication.shared.isIdleTimerDisabled = keepOn
    }

    /// Crowd noise (part of the unlock) plays when enabled, and optionally only while the clock runs.
    private func syncAmbience() {
        let engine = AmbienceEngine.shared
        engine.setScenario(AmbienceCatalog.availableID(ambienceID))
        if store.isUnlocked && ambienceOn && (!ambienceOnlyRunning || model.isRunning) {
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
