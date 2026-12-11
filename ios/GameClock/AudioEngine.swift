import AVFoundation

struct SoundOption: Identifiable, Hashable {
    let id: String
    let name: String
}

/// Same 11 sounds and file names as the web app (js/audio.js). The repo's
/// top-level `sounds/` folder is bundled as a folder reference.
enum SoundCatalog {
    static let all: [SoundOption] = [
        SoundOption(id: "buzzer", name: "Arena buzzer"),
        SoundOption(id: "airhorn", name: "Air horn"),
        SoundOption(id: "whistle", name: "Referee whistle"),
        SoundOption(id: "foghorn", name: "Ship fog horn"),
        SoundOption(id: "trombone", name: "Sad trombone"),
        SoundOption(id: "boing", name: "Cartoon boing"),
        SoundOption(id: "clownhorn", name: "Clown horn"),
        SoundOption(id: "duck", name: "Rubber duck squeak"),
        SoundOption(id: "rooster", name: "Rooster crow"),
        SoundOption(id: "goat", name: "Goat scream"),
        SoundOption(id: "slidewhistle", name: "Slide whistle"),
    ]

    /// The user's own recorded buzzer (see BuzzerRecorder). Not in `all`, whose order the
    /// Bluetooth remote relies on; the remote sends index `all.count` for it.
    static let recordingID = "recording"
    static let recordingName = "My recording"
}

/// Plays the buzzer sounds. Uses AVAudioPlayer for the bundled files and an
/// AVAudioEngine-synthesized arena buzzer if a file is missing or fails, so
/// the clock is never silent at 0.0.
final class AudioEngine {
    static let shared = AudioEngine()

    private var players: [String: AVAudioPlayer] = [:]
    private let engine = AVAudioEngine()
    private let synthNode = AVAudioPlayerNode()
    private var synthBuffer: AVAudioPCMBuffer?

    var volume: Float = 0.9 {
        didSet { applyVolume() }
    }

    private var gain: Float { volume * volume } // perceptual curve, same as web

    /// Previews in settings stop after this long (with a short fade).
    static let previewSeconds: Double = 5
    /// Bumps on every play, so a preview's scheduled stop never cuts a later sound.
    private var playToken = 0

    private init() {
        configureSession()
        loadPlayers()
        setUpSynth()
        observeSession()
    }

    /// A phone call, Siri or an alarm interrupts the audio session; when it ends, reactivate it
    /// and restart the crowd. If the media services reset, rebuild everything.
    private func observeSession() {
        let center = NotificationCenter.default
        let session = AVAudioSession.sharedInstance()
        center.addObserver(forName: AVAudioSession.interruptionNotification, object: session, queue: .main) { [weak self] note in
            guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
                  AVAudioSession.InterruptionType(rawValue: raw) == .ended else { return }
            self?.resumeAfterInterruption()
        }
        center.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: session, queue: .main) { [weak self] _ in
            guard let self else { return }
            self.players = [:]
            self.engine.stop()
            self.configureSession()
            self.loadPlayers()
            self.resumeAfterInterruption()
        }
    }

    private func resumeAfterInterruption() {
        do {
            try AVAudioSession.sharedInstance().setActive(true)
        } catch {
            print("Audio session could not be reactivated: \(error)")
        }
        players.values.forEach { $0.prepareToPlay() }
        AmbienceEngine.shared.resumeAfterInterruption()
    }

    private func configureSession() {
        do {
            // .playback ignores the silent switch, so the buzzer is always heard.
            try AVAudioSession.sharedInstance().setCategory(.playback, mode: .default, options: [])
            try AVAudioSession.sharedInstance().setActive(true)
        } catch {
            print("Audio session error: \(error)")
        }
    }

    /// Loads (or forgets) the recorded buzzer after it's recorded or deleted.
    func reloadRecording() {
        players[SoundCatalog.recordingID]?.stop()
        players[SoundCatalog.recordingID] = nil
        let url = BuzzerRecorder.fileURL
        guard FileManager.default.fileExists(atPath: url.path),
              let player = try? AVAudioPlayer(contentsOf: url) else { return }
        player.volume = gain
        player.prepareToPlay()
        players[SoundCatalog.recordingID] = player
    }

    /// Back to playback only, after recording.
    func restoreSession() {
        configureSession()
        players.values.forEach { $0.prepareToPlay() }
    }

    private func loadPlayers() {
        reloadRecording()
        for sound in SoundCatalog.all {
            guard let url = Bundle.main.url(forResource: sound.id, withExtension: "m4a", subdirectory: "sounds") else {
                print("Missing sound file for \(sound.id); synthesized fallback will be used")
                continue
            }
            do {
                let player = try AVAudioPlayer(contentsOf: url)
                player.prepareToPlay()
                players[sound.id] = player
            } catch {
                print("Could not load \(sound.id): \(error)")
            }
        }
    }

    private func setUpSynth() {
        guard let format = AVAudioFormat(standardFormatWithSampleRate: 44_100, channels: 1) else { return }
        engine.attach(synthNode)
        engine.connect(synthNode, to: engine.mainMixerNode, format: format)
        synthBuffer = Self.makeBuzzer(format: format)
    }

    /// Harsh arena horn: square 220 Hz + saw 223 Hz + saw 110 Hz, 1.6 s.
    static func makeBuzzer(format: AVAudioFormat) -> AVAudioPCMBuffer? {
        let sampleRate = format.sampleRate
        let duration = 1.6
        let frames = AVAudioFrameCount(sampleRate * duration)
        guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frames),
              let data = buffer.floatChannelData?[0] else { return nil }
        buffer.frameLength = frames
        for i in 0..<Int(frames) {
            let t = Double(i) / sampleRate
            let square: Double = sin(2 * .pi * 220 * t) >= 0 ? 1 : -1
            let saw1 = 2 * (t * 223 - floor(t * 223 + 0.5))
            let saw2 = 2 * (t * 110 - floor(t * 110 + 0.5))
            let envelope = min(1, t / 0.01) * min(1, (duration - t) / 0.06)
            data[i] = Float((square * 0.4 + saw1 * 0.3 + saw2 * 0.3) * envelope * 0.5)
        }
        return buffer
    }

    func play(_ id: String) {
        playToken += 1
        stopAll()
        if let player = players[id] {
            player.volume = gain
            player.currentTime = 0
            if player.play() { return }
        }
        playSynth()
    }

    /// A settings preview: the sound, cut to at most `previewSeconds`.
    func preview(_ id: String) {
        play(id)
        let token = playToken
        let fade = 0.4
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.previewSeconds - fade) { [weak self] in
            guard let self, self.playToken == token, let player = self.players[id], player.isPlaying else { return }
            player.setVolume(0, fadeDuration: fade)
            DispatchQueue.main.asyncAfter(deadline: .now() + fade) { [weak self] in
                guard let self, self.playToken == token else { return }
                player.stop()
                player.volume = self.gain
            }
        }
    }

    func playSynth() {
        guard let buffer = synthBuffer else { return }
        do {
            if !engine.isRunning { try engine.start() }
        } catch {
            print("Audio engine failed to start: \(error)")
            return
        }
        synthNode.stop()
        synthNode.volume = gain
        synthNode.scheduleBuffer(buffer, at: nil, options: [], completionHandler: nil)
        synthNode.play()
    }

    func stopAll() {
        players.values.forEach { $0.stop() }
        if engine.isRunning { synthNode.stop() }
    }

    private func applyVolume() {
        players.values.forEach { $0.volume = gain }
        synthNode.volume = gain
    }
}
