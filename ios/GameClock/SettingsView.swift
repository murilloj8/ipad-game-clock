import SwiftUI

/// Settings sheet, organized like the web app: Game · Sound · Display tabs.
/// The period length applies as soon as it's picked (no Set button) and is locked while the clock runs.
struct SettingsView: View {
    let model: ClockViewModel
    /// Switches this device into Remote mode.
    var onUseAsRemote: () -> Void = {}
    private let store = Store.shared
    private let server = RemoteServer.shared

    private enum Tab: String, CaseIterable, Identifiable {
        case game = "Game", sound = "Sound", display = "Display", remote = "Remote"
        var id: String { rawValue }
    }

    @Environment(\.dismiss) private var dismiss
    @AppStorage(SettingsKey.color) private var colorHex = "#ff2a1f"
    @AppStorage(SettingsKey.sound) private var soundID = "buzzer"
    @AppStorage(SettingsKey.volume) private var volume = 0.9
    @AppStorage(SettingsKey.durationMs) private var durationMs = 12.0 * 60_000
    @AppStorage(SettingsKey.ambienceOn) private var ambienceOn = false
    @AppStorage(SettingsKey.ambience) private var ambienceID = "excited"
    @AppStorage(SettingsKey.ambienceVolume) private var ambienceVolume = 0.5
    @AppStorage(SettingsKey.lastCustomMs) private var lastCustomMs = 0.0
    @AppStorage(SettingsKey.remoteEnabled) private var remoteEnabled = false

    @State private var tab: Tab = {
        #if DEBUG
        if let t = UserDefaults.standard.string(forKey: "openSettings"), let tab = Tab(rawValue: t.capitalized) { return tab }
        #endif
        return .game
    }()
    @State private var minutes = 12
    @State private var seconds = 0

    static let presets = [8, 10, 12, 20]
    private static let maxMs = Double(99 * 60 + 59) * 1000
    static let shortNames = ["excited": "Excited", "bored": "Bored", "defense": "D-Fence", "aggressive": "Aggressive"]

    struct ColorPreset: Hashable {
        let name: String
        let hex: String
    }

    static let colors: [ColorPreset] = [
        ColorPreset(name: "Scoreboard red", hex: "#ff2a1f"), ColorPreset(name: "Amber", hex: "#ffb000"),
        ColorPreset(name: "LED green", hex: "#2bff4a"), ColorPreset(name: "White", hex: "#ffffff"),
        ColorPreset(name: "Cyan", hex: "#19e6ff"), ColorPreset(name: "Yellow", hex: "#ffe600"),
    ]

    private var shownColor: String { store.isUnlocked ? colorHex : FreeTier.colorHex }

    private var customColor: Binding<Color> {
        Binding(get: { Color(hex: colorHex) }, set: { colorHex = $0.hexString })
    }

    /// A whole-second period length that isn't one of the preset buttons.
    static func isCustom(_ ms: Double) -> Bool {
        ms >= 1000 && ms <= maxMs && ms.truncatingRemainder(dividingBy: 1000) == 0
            && !presets.contains { Double($0) * 60_000 == ms }
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Picker("Section", selection: $tab) {
                        ForEach(Tab.allCases) { Text($0.rawValue).tag($0) }
                    }
                    .pickerStyle(.segmented)
                    .labelsHidden()
                }
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets())

                switch tab {
                case .game:
                    gameTab
                    if !store.isUnlocked { unlockSection }
                case .sound:
                    if !store.isUnlocked { unlockSection }
                    soundTab
                case .display:
                    if !store.isUnlocked { unlockSection }
                    displayTab
                case .remote:
                    if !store.isUnlocked { unlockSection }
                    remoteTab
                }

                Section {
                    Text("Tap the clock to start/stop · Hold 1 s to reset")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity)
                }
                .listRowBackground(Color.clear)
            }
            .navigationTitle("Game Clock")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
        .preferredColorScheme(.dark)
        .alert("Game Clock", isPresented: Binding(
            get: { store.message != nil },
            set: { if !$0 { store.message = nil } }
        )) {
            Button("OK") {}
        } message: {
            Text(store.message ?? "")
        }
        .onAppear(perform: syncFields)
        // Remember the final custom time (not the in-between values while picking).
        .onDisappear {
            if Self.isCustom(model.durationMs) { lastCustomMs = model.durationMs }
        }
    }

    // MARK: - Game

    @ViewBuilder private var gameTab: some View {
        Section {
            HStack(spacing: 12) {
                Button(model.isRunning ? "Stop" : "Start") {
                    model.toggle()
                    if model.isRunning { dismiss() }
                }
                .buttonStyle(.borderedProminent)
                .tint(model.isRunning ? .red : .blue)
                .disabled(model.isExpired)

                Button("Reset") { model.reset(); syncFields() }
                    .buttonStyle(.bordered)
            }
            .controlSize(.large)
            .frame(maxWidth: .infinity)
        }

        Section {
            // Wraps to a second row on a narrow iPhone screen.
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 76), spacing: 8)], spacing: 8) {
                ForEach(Self.presets, id: \.self) { m in
                    presetButton(ms: Double(m) * 60_000, label: "\(m) min")
                }
                if Self.isCustom(lastCustomMs) {
                    presetButton(ms: lastCustomMs, label: Self.format(lastCustomMs))
                        .accessibilityHint("Last custom time")
                }
            }
            HStack(spacing: 8) {
                Text("Custom").foregroundStyle(.secondary)
                Spacer()
                Picker("Minutes", selection: $minutes) {
                    ForEach(0...99, id: \.self) { Text("\($0)").tag($0) }
                }
                .pickerStyle(.menu)
                .labelsHidden()
                Text("min").foregroundStyle(.secondary)
                Picker("Seconds", selection: $seconds) {
                    ForEach(0...59, id: \.self) { Text(String(format: "%02d", $0)).tag($0) }
                }
                .pickerStyle(.menu)
                .labelsHidden()
                Text("sec").foregroundStyle(.secondary)
            }
            .monospacedDigit()
            .onChange(of: minutes) { _, _ in applyPickers() }
            .onChange(of: seconds) { _, _ in applyPickers() }
        } header: {
            Text("Period length")
        } footer: {
            if model.isRunning {
                Text("Stop the clock to change the time.").foregroundStyle(.yellow)
            }
        }
        .disabled(model.isRunning)
    }

    private func presetButton(ms: Double, label: String) -> some View {
        Button(label) { apply(ms: ms) }
            .buttonStyle(.bordered)
            .tint(model.durationMs == ms ? .blue : .gray)
            .frame(maxWidth: .infinity)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
    }

    // MARK: - Unlock

    /// The one-time purchase, with Restore for a reinstall or a new device.
    private var unlockSection: some View {
        Section {
            VStack(alignment: .leading, spacing: 6) {
                Label("Unlock everything", systemImage: "lock.open.fill")
                    .font(.headline)
                Text("All 11 buzzers, crowd noise, digit colors, a clock-only picture on a TV or projector, and control from a second iPhone or iPad over Bluetooth. One-time purchase.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            .padding(.vertical, 4)
            Button {
                Task { await store.purchase() }
            } label: {
                HStack {
                    Text("Unlock")
                    Spacer()
                    if store.isBusy {
                        ProgressView()
                    } else if let price = store.product?.displayPrice {
                        Text(price).monospacedDigit()
                    }
                }
            }
            .font(.headline)
            .disabled(store.isBusy)
            Button("Restore Purchase") {
                Task { await store.restore() }
            }
            .disabled(store.isBusy)
        }
        .task { if store.product == nil { await store.loadProduct() } }
    }

    /// Without the unlock, locked controls show the free choice; the saved choice comes back with the unlock.
    private func locked<T>(_ binding: Binding<T>, free: T) -> Binding<T> {
        Binding(
            get: { store.isUnlocked ? binding.wrappedValue : free },
            set: { if store.isUnlocked { binding.wrappedValue = $0 } }
        )
    }

    // MARK: - Sound

    @ViewBuilder private var soundTab: some View {
        Section("Buzzer") {
            HStack {
                Picker("Sound", selection: Binding(
                    get: { store.isUnlocked ? soundID : FreeTier.soundID },
                    set: { id in
                        guard store.isUnlocked else { return }
                        soundID = id
                        AudioEngine.shared.preview(id) // hear the choice right away (5 s max)
                    }
                )) {
                    ForEach(SoundCatalog.all) { Text($0.name).tag($0.id) }
                }
                .pickerStyle(.menu)
                .disabled(!store.isUnlocked)
                Button {
                    AudioEngine.shared.preview(store.isUnlocked ? soundID : FreeTier.soundID)
                } label: {
                    Image(systemName: "play.fill")
                }
                .buttonStyle(.bordered)
                .accessibilityLabel("Preview buzzer")
            }
            volumeRow(value: $volume, label: "Buzzer volume")
        }

        Section {
            Toggle("Play crowd noise", isOn: locked($ambienceOn, free: false))
                .font(.headline)
            Group {
                Picker("Crowd", selection: Binding(
                    get: { AmbienceCatalog.availableID(ambienceID) },
                    set: { id in
                        ambienceID = id
                        AmbienceEngine.shared.preview(id) // a 5-second sample of the new mood
                    }
                )) {
                    ForEach(AmbienceCatalog.available) { Text(Self.shortNames[$0.id] ?? $0.name).tag($0.id) }
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                if let scenario = AmbienceCatalog.available.first(where: { $0.id == AmbienceCatalog.availableID(ambienceID) }) {
                    Text(scenario.description)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                volumeRow(value: $ambienceVolume, label: "Crowd volume")
            }
            .opacity(ambienceOn && store.isUnlocked ? 1 : 0.55)
        } header: {
            Text("Crowd noise")
        } footer: {
            Text("Plays only while the clock is running. Pick a crowd to hear a 5-second sample.")
        }
        .disabled(!store.isUnlocked)
    }

    private func volumeRow(value: Binding<Double>, label: String) -> some View {
        HStack {
            Image(systemName: "speaker.wave.2").foregroundStyle(.secondary)
            Slider(value: value, in: 0...1, step: 0.05)
                .accessibilityLabel(label)
            Text("\(Int((value.wrappedValue * 100).rounded()))%")
                .monospacedDigit()
                .frame(width: 48, alignment: .trailing)
        }
    }

    // MARK: - Display

    @ViewBuilder private var displayTab: some View {
        Section {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 38), spacing: 8)], spacing: 10) {
                ForEach(Self.colors, id: \.hex) { c in
                    Button {
                        colorHex = c.hex
                    } label: {
                        Circle()
                            .fill(Color(hex: c.hex))
                            .frame(width: 36, height: 36)
                            .overlay(Circle().stroke(.white, lineWidth: shownColor == c.hex ? 3 : 0))
                            .opacity(store.isUnlocked || c.hex == FreeTier.colorHex ? 1 : 0.35)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(c.name)
                    .accessibilityAddTraits(shownColor == c.hex ? .isSelected : [])
                }
                ColorPicker("Custom", selection: customColor, supportsOpacity: false)
                    .labelsHidden()
            }
        } header: {
            Text("Digit color")
        } footer: {
            if !store.isUnlocked { Text("Red digits are free. Other colors come with the unlock.") }
        }
        .disabled(!store.isUnlocked)
    }

    // MARK: - Remote

    @ViewBuilder private var remoteTab: some View {
        Section {
            Toggle("Allow a remote", isOn: Binding(
                get: { store.isUnlocked && remoteEnabled },
                set: { remoteEnabled = $0 }
            ))
            .font(.headline)
            .disabled(!store.isUnlocked)
            if store.isUnlocked && remoteEnabled {
                LabeledContent("Clock name", value: server.clockName)
                LabeledContent("Code") {
                    Text(server.codeText)
                        .font(.title2.monospacedDigit().bold())
                        .foregroundStyle(.primary)
                        .accessibilityLabel(server.codeText.map(String.init).joined(separator: " "))
                }
                HStack(spacing: 8) {
                    Text("Status")
                    Spacer()
                    Image(systemName: server.status == .connected ? "checkmark.circle.fill" : "dot.radiowaves.left.and.right")
                    Text(serverStatusText)
                        .multilineTextAlignment(.trailing)
                }
                .foregroundStyle(server.status == .connected ? .green : .secondary)
                .accessibilityElement(children: .combine)
                Button("New code") { server.newCode() }
            }
        } header: {
            Text("Control this clock from another device")
        } footer: {
            Text("On the other iPhone or iPad, open Game Clock, go to Settings → Remote → Use as remote, pick this clock's name and enter the code. Uses Bluetooth only, so no Wi-Fi or internet is needed. One remote at a time; a new code disconnects it.")
        }

        Section {
            Button("Use this device as a remote") {
                dismiss()
                onUseAsRemote()
            }
        } header: {
            Text("Use as remote")
        } footer: {
            Text("Turns this device into a remote for a Game Clock nearby. The remote doesn't need the unlock; the clock does.")
        }
    }

    private var serverStatusText: String {
        switch server.status {
        case .off, .starting: return "Starting…"
        case .unsupported: return "Bluetooth isn't available"
        case .unauthorized: return "Allow Bluetooth in Settings"
        case .bluetoothOff: return "Bluetooth is off"
        case .waiting: return "Waiting for a remote"
        case .connected: return "Remote connected"
        }
    }

    // MARK: - Time helpers

    private static func format(_ ms: Double) -> String {
        let t = Int((ms / 1000).rounded())
        return String(format: "%d:%02d", t / 60, t % 60)
    }

    /// Applies the pickers. 0:00 isn't a period length, so it waits for a non-zero value.
    /// Re-applying the current length is skipped, so opening settings never resets a paused clock.
    private func applyPickers() {
        let ms = Double(minutes * 60 + seconds) * 1000
        guard ms > 0, ms != model.durationMs, !model.isRunning else { return }
        model.setDuration(ms)
        durationMs = model.durationMs
    }

    private func apply(ms: Double) {
        guard !model.isRunning else { return }
        model.setDuration(ms)
        durationMs = model.durationMs
        syncFields()
    }

    private func syncFields() {
        let total = Int((model.durationMs / 1000).rounded())
        minutes = total / 60
        seconds = total % 60
    }
}
