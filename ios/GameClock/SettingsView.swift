import SwiftUI

/// Settings sheet, organized like the web app: Game · Sound · Display tabs.
/// The period length applies as soon as it's picked (no Set button) and is locked while the clock runs.
struct SettingsView: View {
    let model: ClockViewModel

    private enum Tab: String, CaseIterable, Identifiable {
        case game = "Game", sound = "Sound", display = "Display"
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
    @AppStorage(SettingsKey.ambienceOnlyRunning) private var ambienceOnlyRunning = false
    @AppStorage(SettingsKey.lastCustomMs) private var lastCustomMs = 0.0

    @State private var tab: Tab = {
        #if DEBUG
        if let t = UserDefaults.standard.string(forKey: "openSettings"), let tab = Tab(rawValue: t.capitalized) { return tab }
        #endif
        return .game
    }()
    @State private var minutes = 12
    @State private var seconds = 0

    private static let presets = [8, 10, 12, 20]
    private static let maxMs = Double(99 * 60 + 59) * 1000
    private static let shortNames = ["excited": "Excited", "bored": "Bored", "defense": "D-Fence", "aggressive": "Aggressive"]

    private struct ColorPreset: Hashable {
        let name: String
        let hex: String
    }

    private static let colors: [ColorPreset] = [
        ColorPreset(name: "Scoreboard red", hex: "#ff2a1f"), ColorPreset(name: "Amber", hex: "#ffb000"),
        ColorPreset(name: "LED green", hex: "#2bff4a"), ColorPreset(name: "White", hex: "#ffffff"),
        ColorPreset(name: "Cyan", hex: "#19e6ff"), ColorPreset(name: "Yellow", hex: "#ffe600"),
    ]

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
                case .game: gameTab
                case .sound: soundTab
                case .display: displayTab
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

    // MARK: - Sound

    @ViewBuilder private var soundTab: some View {
        Section("Buzzer") {
            HStack {
                Picker("Sound", selection: $soundID) {
                    ForEach(SoundCatalog.all) { Text($0.name).tag($0.id) }
                }
                .pickerStyle(.menu)
                Button {
                    AudioEngine.shared.play(soundID)
                } label: {
                    Image(systemName: "play.fill")
                }
                .buttonStyle(.bordered)
                .accessibilityLabel("Preview buzzer")
            }
            .onChange(of: soundID) { _, id in AudioEngine.shared.play(id) } // hear the choice right away
            volumeRow(value: $volume, label: "Buzzer volume")
        }

        Section("Crowd noise") {
            Toggle("Play crowd noise", isOn: $ambienceOn)
                .font(.headline)
            Group {
                Picker("Crowd", selection: $ambienceID) {
                    ForEach(AmbienceCatalog.all) { Text(Self.shortNames[$0.id] ?? $0.name).tag($0.id) }
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                if let scenario = AmbienceCatalog.all.first(where: { $0.id == ambienceID }) {
                    Text(scenario.description)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                volumeRow(value: $ambienceVolume, label: "Crowd volume")
                Toggle("Only while the clock is running", isOn: $ambienceOnlyRunning)
            }
            .opacity(ambienceOn ? 1 : 0.55)
        }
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
        Section("Digit color") {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 44), spacing: 12)], spacing: 12) {
                ForEach(Self.colors, id: \.hex) { c in
                    Button {
                        colorHex = c.hex
                    } label: {
                        Circle()
                            .fill(Color(hex: c.hex))
                            .frame(width: 40, height: 40)
                            .overlay(Circle().stroke(.white, lineWidth: colorHex == c.hex ? 3 : 0))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(c.name)
                }
                ColorPicker("Custom", selection: customColor, supportsOpacity: false)
                    .labelsHidden()
            }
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
