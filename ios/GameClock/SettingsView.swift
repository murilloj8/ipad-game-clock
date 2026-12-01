import SwiftUI

struct SettingsView: View {
    let model: ClockViewModel

    @Environment(\.dismiss) private var dismiss
    @AppStorage(SettingsKey.color) private var colorHex = "#ff2a1f"
    @AppStorage(SettingsKey.sound) private var soundID = "buzzer"
    @AppStorage(SettingsKey.volume) private var volume = 0.9
    @AppStorage(SettingsKey.durationMs) private var durationMs = 12.0 * 60_000
    @AppStorage(SettingsKey.ambienceOn) private var ambienceOn = false
    @AppStorage(SettingsKey.ambience) private var ambienceID = "excited"
    @AppStorage(SettingsKey.ambienceVolume) private var ambienceVolume = 0.5
    @AppStorage(SettingsKey.ambienceOnlyRunning) private var ambienceOnlyRunning = false

    @State private var minutes = 12
    @State private var seconds = 0

    private static let presets = [8, 10, 12, 20]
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

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    HStack(spacing: 12) {
                        Button(model.isRunning ? "Stop" : "Start") {
                            model.toggle()
                            if model.isRunning { dismiss() }
                        }
                        .buttonStyle(.borderedProminent)
                        .tint(model.isRunning ? .red : .blue)
                        .disabled(model.isExpired)

                        Button("Reset") { model.reset() }
                            .buttonStyle(.bordered)
                    }
                    .controlSize(.large)
                    .frame(maxWidth: .infinity)
                }

                Section("Time") {
                    HStack {
                        ForEach(Self.presets, id: \.self) { m in
                            Button("\(m) min") { apply(ms: Double(m) * 60_000) }
                                .buttonStyle(.bordered)
                                .tint(durationMs == Double(m) * 60_000 ? .blue : .gray)
                                .frame(maxWidth: .infinity)
                        }
                    }
                    HStack {
                        Text("Min")
                        TextField("Min", value: $minutes, format: .number)
                            .keyboardType(.numberPad)
                            .frame(width: 60)
                            .textFieldStyle(.roundedBorder)
                        Text(":")
                        Text("Sec")
                        TextField("Sec", value: $seconds, format: .number)
                            .keyboardType(.numberPad)
                            .frame(width: 60)
                            .textFieldStyle(.roundedBorder)
                        Spacer()
                        Button("Set") {
                            let m = min(99, max(0, minutes))
                            let s = min(59, max(0, seconds))
                            guard m + s > 0 else { return }
                            apply(ms: Double(m * 60 + s) * 1000)
                        }
                        .buttonStyle(.bordered)
                    }
                }

                Section("Crowd ambience") {
                    Toggle("Play crowd noise", isOn: $ambienceOn)
                        .font(.headline)
                    ForEach(AmbienceCatalog.all) { scenario in
                        Button {
                            ambienceID = scenario.id
                        } label: {
                            HStack {
                                Image(systemName: ambienceID == scenario.id ? "largecircle.fill.circle" : "circle")
                                VStack(alignment: .leading) {
                                    Text(scenario.name)
                                    Text(scenario.description)
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                }
                                Spacer()
                            }
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .opacity(ambienceOn ? 1 : 0.55)
                    }
                    HStack {
                        Image(systemName: "speaker.wave.2")
                        Slider(value: $ambienceVolume, in: 0...1, step: 0.05)
                        Text("\(Int((ambienceVolume * 100).rounded()))%")
                            .monospacedDigit()
                            .frame(width: 48, alignment: .trailing)
                    }
                    Toggle("Only while the clock is running", isOn: $ambienceOnlyRunning)
                }

                Section("Digit color") {
                    HStack(spacing: 14) {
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

                Section("Buzzer") {
                    ForEach(SoundCatalog.all) { sound in
                        HStack {
                            Button {
                                soundID = sound.id
                            } label: {
                                HStack {
                                    Image(systemName: soundID == sound.id ? "largecircle.fill.circle" : "circle")
                                    Text(sound.name)
                                    Spacer()
                                }
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            Button {
                                AudioEngine.shared.play(sound.id)
                            } label: {
                                Image(systemName: "play.fill")
                            }
                            .buttonStyle(.borderless)
                            .accessibilityLabel("Preview \(sound.name)")
                        }
                    }
                }

                Section("Buzzer volume") {
                    HStack {
                        Slider(value: $volume, in: 0...1, step: 0.05)
                        Text("\(Int((volume * 100).rounded()))%")
                            .monospacedDigit()
                            .frame(width: 48, alignment: .trailing)
                    }
                }

                Section {
                    Text("Tap the clock to start/stop · Hold 1 s to reset")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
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
    }

    private func apply(ms: Double) {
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
