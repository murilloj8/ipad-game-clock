import SwiftUI
import UIKit

/// The remote's screen: pick a nearby clock, enter its code, then control it.
struct RemoteView: View {
    let onExit: () -> Void

    private let client = RemoteClient.shared
    @State private var pickedClock: RemoteClient.NearbyClock?
    @State private var retrying = false
    @State private var codeText = ""

    var body: some View {
        NavigationStack {
            content
                .navigationTitle(client.phase == .connected ? (client.clockName ?? "Remote") : "Remote")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Exit Remote", action: onExit)
                    }
                }
        }
        .preferredColorScheme(.dark)
        .onAppear {
            client.start()
            UIApplication.shared.isIdleTimerDisabled = true // the remote stays awake during a game
        }
        .onDisappear {
            client.stop()
            UIApplication.shared.isIdleTimerDisabled = false
        }
        .alert("Enter the clock's code", isPresented: Binding(
            get: { pickedClock != nil || retrying },
            set: { if !$0 { pickedClock = nil; retrying = false } }
        )) {
            TextField("4-digit code", text: $codeText)
                .keyboardType(.numberPad)
            Button("Connect") { connectWithCode() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("On the clock, open Settings → Remote. The code is shown under Allow a remote.")
        }
    }

    private func connectWithCode() {
        let digits = codeText.filter(\.isNumber)
        defer { codeText = ""; pickedClock = nil; retrying = false }
        guard digits.count == 4, let code = UInt16(digits) else { return }
        if let clock = pickedClock {
            client.choose(clock.id, code: code)
        } else {
            client.retry(code: code)
        }
    }

    // MARK: - Phases

    @ViewBuilder private var content: some View {
        switch client.phase {
        case .off, .starting:
            ProgressView("Starting Bluetooth…")
        case .unsupported:
            ContentUnavailableView("Bluetooth isn't available", systemImage: "antenna.radiowaves.left.and.right.slash",
                                   description: Text("This device can't be used as a remote."))
        case .unauthorized:
            ContentUnavailableView {
                Label("Bluetooth is off for Game Clock", systemImage: "antenna.radiowaves.left.and.right.slash")
            } description: {
                Text("The remote talks to the clock over Bluetooth. Allow it in Settings → Privacy & Security → Bluetooth.")
            } actions: {
                Button("Open Settings") {
                    if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
                }
            }
        case .bluetoothOff:
            ContentUnavailableView("Bluetooth is off", systemImage: "antenna.radiowaves.left.and.right.slash",
                                   description: Text("Turn on Bluetooth in Control Center or Settings."))
        case .choosing:
            chooser
        case .connecting:
            ContentUnavailableView {
                Label("Connecting to \(client.clockName ?? "the clock")…", systemImage: "dot.radiowaves.left.and.right")
            } description: {
                Text("Keep this device within about 10 m of the clock. It connects as soon as the clock is in range with Allow a remote on.")
            } actions: {
                Button("Choose another clock") { client.forget() }
            }
        case .wrongCode:
            ContentUnavailableView {
                Label("Wrong code", systemImage: "lock")
            } description: {
                Text("The code didn't match, or the clock picked a new one. Check Settings → Remote on the clock.")
            } actions: {
                Button("Enter the code again") { retrying = true }
                    .buttonStyle(.borderedProminent)
                Button("Choose another clock") { client.forget() }
            }
        case .otherVersion:
            ContentUnavailableView {
                Label("Update Game Clock", systemImage: "arrow.down.app")
            } description: {
                Text("The clock and this remote run different versions of the app. Update both from the App Store.")
            } actions: {
                Button("Choose another clock") { client.forget() }
            }
        case .connected:
            if let state = client.state { RemoteControls(state: state, client: client) }
        }
    }

    private var chooser: some View {
        List {
            Section {
                if client.nearby.isEmpty {
                    HStack(spacing: 12) {
                        ProgressView()
                        Text("Looking for clocks…").foregroundStyle(.secondary)
                    }
                }
                ForEach(client.nearby) { clock in
                    Button {
                        pickedClock = clock
                    } label: {
                        Label(clock.name, systemImage: "clock")
                    }
                }
            } header: {
                Text("Nearby clocks")
            } footer: {
                Text("On the clock iPad, open Settings → Remote and turn on Allow a remote. Its name and 4-digit code are shown there.")
            }
        }
    }
}

/// The controls once connected. Values come from the clock; changes are sent to it.
private struct RemoteControls: View {
    let state: RemoteState
    let client: RemoteClient

    var body: some View {
        VStack(spacing: 0) {
            face
            buttons
            Form {
                periodSection
                buzzerSection
                crowdSection
                colorSection
                Section {
                    LabeledContent("Connected to", value: client.clockName ?? "Clock")
                    Button("Disconnect", role: .destructive) { client.forget() }
                }
            }
        }
    }

    // MARK: Clock and main buttons

    private var face: some View {
        // Counts down locally between the clock's updates (about once a second while running).
        TimelineView(.periodic(from: .now, by: 0.05)) { context in
            let ms = state.remaining(after: context.date.timeIntervalSince(client.stateReceivedAt))
            VStack(spacing: 4) {
                SevenSegmentView(text: ClockFormat.format(ms), tenthsMode: ClockFormat.isTenthsMode(ms),
                                 color: Color(hex: state.colorHex))
                    .frame(height: 96)
                    .accessibilityLabel("Clock")
                    .accessibilityValue(ClockFormat.spoken(ClockFormat.format(ms)))
                Text(statusText)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        }
        .padding(.horizontal, 24)
        .padding(.top, 8)
    }

    private var statusText: String {
        if state.expired { return "Time's up" }
        if state.running { return "Running" }
        return state.paused ? "Stopped" : "Ready"
    }

    private var buttons: some View {
        HStack(spacing: 12) {
            Button {
                client.send(.toggle)
            } label: {
                Text(state.running ? "Stop" : "Start")
                    .font(.title3.bold())
                    .frame(maxWidth: .infinity, minHeight: 56)
            }
            .buttonStyle(.borderedProminent)
            .tint(state.running ? .red : .green)
            .disabled(state.expired)

            HoldToReset { client.send(.reset) }
        }
        .padding(16)
    }

    // MARK: Settings

    private var periodSection: some View {
        Section {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 76), spacing: 8)], spacing: 8) {
                ForEach(SettingsView.presets, id: \.self) { m in
                    let ms = UInt32(m * 60_000)
                    Button("\(m) min") { client.send(.setDuration(ms: ms)) }
                        .buttonStyle(.bordered)
                        .tint(state.durationMs == ms ? .blue : .gray)
                        .frame(maxWidth: .infinity)
                }
            }
            HStack(spacing: 8) {
                Text("Custom").foregroundStyle(.secondary)
                Spacer()
                Picker("Minutes", selection: durationPart(minutes: true)) {
                    ForEach(0...59, id: \.self) { Text("\($0)").tag($0) }
                }
                .pickerStyle(.menu)
                .labelsHidden()
                Text("min").foregroundStyle(.secondary)
                Picker("Seconds", selection: durationPart(minutes: false)) {
                    ForEach(0...59, id: \.self) { Text(String(format: "%02d", $0)).tag($0) }
                }
                .pickerStyle(.menu)
                .labelsHidden()
                Text("sec").foregroundStyle(.secondary)
            }
            .monospacedDigit()
        } header: {
            Text("Period length")
        } footer: {
            if state.running { Text("Stop the clock to change the time.").foregroundStyle(.yellow) }
        }
        .disabled(state.running)
    }

    private func durationPart(minutes: Bool) -> Binding<Int> {
        let total = Int(state.durationMs / 1000)
        return Binding(
            get: { minutes ? total / 60 : total % 60 },
            set: { new in
                let seconds = minutes ? new * 60 + total % 60 : (total / 60) * 60 + new
                if seconds > 0 { client.send(.setDuration(ms: UInt32(seconds * 1000))) }
            })
    }

    private var buzzerSection: some View {
        Section("Buzzer") {
            Picker("Sound", selection: Binding(
                get: { Int(state.soundIndex) },
                set: { i in
                    client.send(.setSound(index: UInt8(i)))
                    // The clock's own recording isn't on this device, so it isn't previewed here.
                    if i < SoundCatalog.all.count { previewOnRemote(sound: SoundCatalog.all[i].id) }
                }
            )) {
                ForEach(SoundCatalog.all.indices, id: \.self) { Text(SoundCatalog.all[$0].name).tag($0) }
                if state.hasRecording {
                    Text("The clock's recording").tag(SoundCatalog.all.count)
                }
            }
            .pickerStyle(.menu)
            volumeSlider(state.volume, label: "Buzzer volume") { .setVolume(percent: $0) }
            Button("Sound the buzzer on the clock") { client.send(.testBuzzer) }
                .disabled(state.running)
        }
    }

    private var crowdSection: some View {
        Section {
            Toggle("Play crowd noise", isOn: Binding(
                get: { state.ambienceOn },
                set: { client.send(.setAmbienceOn($0)) }
            ))
            .font(.headline)
            Picker("Crowd", selection: Binding(
                get: { Int(state.ambienceIndex) },
                set: { i in
                    client.send(.setAmbience(index: UInt8(i)))
                    previewOnRemote(mood: AmbienceCatalog.all[i].id)
                }
            )) {
                ForEach(AmbienceCatalog.available) { mood in
                    if let i = AmbienceCatalog.all.firstIndex(where: { $0.id == mood.id }) {
                        Text(SettingsView.shortNames[mood.id] ?? mood.name).tag(i)
                    }
                }
            }
            .pickerStyle(.segmented)
            .labelsHidden()
            volumeSlider(state.ambienceVolume, label: "Crowd volume") { .setAmbienceVolume(percent: $0) }
        } header: {
            Text("Crowd noise")
        }
    }

    /// Previews play on the remote itself, at the clock's volume, so the gym hears nothing.
    private func previewOnRemote(sound id: String) {
        AudioEngine.shared.volume = Float(state.volume) / 100
        AudioEngine.shared.preview(id)
    }

    private func previewOnRemote(mood id: String) {
        AmbienceEngine.shared.volume = Float(state.ambienceVolume) / 100
        AmbienceEngine.shared.preview(id)
    }

    private var colorSection: some View {
        Section("Digit color") {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 38), spacing: 8)], spacing: 10) {
                ForEach(SettingsView.colors, id: \.hex) { c in
                    let rgb = RemoteState.rgb(fromHex: c.hex)
                    Button {
                        client.send(.setColor(rgb: rgb))
                    } label: {
                        Circle()
                            .fill(Color(hex: c.hex))
                            .frame(width: 36, height: 36)
                            .overlay(Circle().stroke(.white, lineWidth: state.colorRGB == rgb ? 3 : 0))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(c.name)
                    .accessibilityAddTraits(state.colorRGB == rgb ? .isSelected : [])
                }
            }
        }
    }

    /// Sends while dragging (may skip values if the link is busy) and once more, confirmed, on release.
    private func volumeSlider(_ percent: UInt8, label: String, command: @escaping (UInt8) -> RemoteCommand) -> some View {
        let binding = Binding<Double>(
            get: { Double(percent) / 100 },
            set: { client.send(command(UInt8(($0 * 100).rounded()))) })
        return HStack {
            Image(systemName: "speaker.wave.2").foregroundStyle(.secondary)
            Slider(value: binding, in: 0...1, step: 0.05) { editing in
                if !editing { client.send(command(percent), reliable: true) }
            }
            .accessibilityLabel(label)
            Text("\(percent)%")
                .monospacedDigit()
                .frame(width: 48, alignment: .trailing)
        }
    }
}

/// Reset needs a 1-second hold, like on the clock, so it can't be hit by accident mid-game.
private struct HoldToReset: View {
    let action: () -> Void
    @State private var pressing = false

    var body: some View {
        Text("Hold to reset")
            .font(.title3.bold())
            .frame(maxWidth: .infinity, minHeight: 56)
            .background(Color.gray.opacity(pressing ? 0.5 : 0.25), in: RoundedRectangle(cornerRadius: 12))
            .scaleEffect(pressing ? 0.97 : 1)
            .animation(.easeOut(duration: 0.2), value: pressing)
            .onLongPressGesture(minimumDuration: 1, perform: action) { pressing = $0 }
            .accessibilityElement()
            .accessibilityLabel("Reset")
            .accessibilityHint("Hold for 1 second.")
            .accessibilityAddTraits(.isButton)
            .accessibilityAction { action() }
    }
}
