import Foundation

/// Applies a remote's commands on the clock, exactly as the clock's own controls would, and
/// builds the state sent back. Settings go through UserDefaults, the same store as @AppStorage,
/// so the clock's screen and sounds pick them up immediately.
@MainActor
struct RemoteCommandHandler {
    let model: ClockViewModel
    var defaults: UserDefaults = .standard

    func apply(_ command: RemoteCommand) {
        switch command {
        case .hello:
            break // handled by the pairing
        case .toggle:
            model.toggle()
        case .reset:
            model.reset()
        case .testBuzzer:
            guard !model.isRunning else { return } // never over a running game
            AudioEngine.shared.preview(string(SettingsKey.sound, FreeTier.soundID))
        case .setDuration(let ms):
            let value = Double(ms)
            // Same rules as settings: not while running, 1 s to 99:59, whole seconds.
            guard !model.isRunning, value >= 1000, value <= ClockFormat.maxMs,
                  value.truncatingRemainder(dividingBy: 1000) == 0, value != model.durationMs else { return }
            model.setDuration(value)
            defaults.set(model.durationMs, forKey: SettingsKey.durationMs)
            if SettingsView.isCustom(value) { defaults.set(value, forKey: SettingsKey.lastCustomMs) }
        case .setVolume(let p):
            defaults.set(Double(min(p, 100)) / 100, forKey: SettingsKey.volume)
        case .setSound(let i):
            if Int(i) == SoundCatalog.all.count, hasRecording {
                defaults.set(SoundCatalog.recordingID, forKey: SettingsKey.sound)
            }
            guard Int(i) < SoundCatalog.all.count else { return }
            defaults.set(SoundCatalog.all[Int(i)].id, forKey: SettingsKey.sound)
        case .setAmbienceOn(let on):
            defaults.set(on, forKey: SettingsKey.ambienceOn)
        case .setAmbience(let i):
            guard Int(i) < AmbienceCatalog.all.count else { return }
            let id = AmbienceCatalog.all[Int(i)].id
            guard AmbienceCatalog.available.contains(where: { $0.id == id }) else { return }
            defaults.set(id, forKey: SettingsKey.ambience)
        case .setAmbienceVolume(let p):
            defaults.set(Double(min(p, 100)) / 100, forKey: SettingsKey.ambienceVolume)
        case .setColor(let rgb):
            let hex = String(format: "#%06x", rgb & 0xffffff)
            // Same rule as settings: never the background's color or too close to it.
            guard !ColorRules.tooSimilar(hex, string(SettingsKey.backgroundColor, FreeTier.backgroundHex)) else { return }
            defaults.set(hex, forKey: SettingsKey.color)
        }
    }

    /// Whether the clock has a recorded buzzer. Tests can override it.
    var recordingExists: () -> Bool = { FileManager.default.fileExists(atPath: BuzzerRecorder.fileURL.path) }
    private var hasRecording: Bool { recordingExists() }

    func state(paired: Bool) -> RemoteState {
        var s = RemoteState()
        s.paired = paired
        s.running = model.isRunning
        s.paused = model.isPaused
        s.expired = model.isExpired
        s.remainingMs = UInt32(max(0, model.remainingMs.rounded()))
        s.durationMs = UInt32(model.durationMs)
        s.volume = percent(SettingsKey.volume, 0.9)
        s.ambienceVolume = percent(SettingsKey.ambienceVolume, 0.5)
        s.ambienceOn = defaults.bool(forKey: SettingsKey.ambienceOn)
        let sound = string(SettingsKey.sound, FreeTier.soundID)
        s.hasRecording = hasRecording
        if sound == SoundCatalog.recordingID && hasRecording {
            s.soundIndex = UInt8(SoundCatalog.all.count)
        } else {
            s.soundIndex = UInt8(SoundCatalog.all.firstIndex { $0.id == sound } ?? 0)
        }
        let mood = AmbienceCatalog.availableID(string(SettingsKey.ambience, "excited"))
        s.ambienceIndex = UInt8(AmbienceCatalog.all.firstIndex { $0.id == mood } ?? 0)
        s.colorRGB = RemoteState.rgb(fromHex: string(SettingsKey.color, FreeTier.colorHex))
        return s
    }

    private func string(_ key: String, _ fallback: String) -> String {
        defaults.string(forKey: key) ?? fallback
    }

    private func percent(_ key: String, _ fallback: Double) -> UInt8 {
        let v = defaults.object(forKey: key) as? Double ?? fallback
        return UInt8((min(1, max(0, v)) * 100).rounded())
    }
}
