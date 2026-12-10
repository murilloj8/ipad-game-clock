import AVFoundation

/// Crowd ambience, mirroring js/ambience.js: a looping crowd bed plus randomly
/// timed one-shot events, using the same files in sounds/ambience/.
struct AmbienceTrack {
    let files: [String]
    let gain: Float
    /// Gap in seconds after an event ends before the next one starts.
    let every: ClosedRange<Double>
}

struct AmbienceScenario: Identifiable {
    let id: String
    let name: String
    let description: String
    let bed: String
    let bedGain: Float
    let tracks: [AmbienceTrack]
}

enum AmbienceCatalog {
    static let all: [AmbienceScenario] = [
        AmbienceScenario(
            id: "excited", name: "Excited crowd", description: "Loud fans, cheers, whistles, applause",
            bed: "bed-excited", bedGain: 0.85,
            tracks: [
                AmbienceTrack(files: ["cheer-1", "cheer-2", "cheer-3"], gain: 0.75, every: 5...12),
                AmbienceTrack(files: ["whistle-wolf"], gain: 0.5, every: 9...22),
                AmbienceTrack(files: ["applause"], gain: 0.55, every: 10...25),
                AmbienceTrack(files: ["sneakers", "dribble"], gain: 0.3, every: 6...14),
            ]),
        AmbienceScenario(
            id: "bored", name: "Bored crowd", description: "Quiet chatter, squeaks, the odd clap",
            bed: "bed-bored", bedGain: 0.55,
            tracks: [
                AmbienceTrack(files: ["sneakers", "dribble"], gain: 0.35, every: 5...12),
                AmbienceTrack(files: ["applause"], gain: 0.18, every: 30...60),
            ]),
        AmbienceScenario(
            id: "defense", name: "“D-Fence” chant", description: "Opposing fans chanting De-fense! with claps",
            bed: "bed-defense", bedGain: 0.55,
            tracks: [
                AmbienceTrack(files: [chantRecording], gain: 0.9, every: 3...9),
                AmbienceTrack(files: ["cheer-2", "cheer-3"], gain: 0.45, every: 15...30),
                AmbienceTrack(files: ["sneakers"], gain: 0.3, every: 7...15),
            ]),
        AmbienceScenario(
            id: "aggressive", name: "Aggressive crowd", description: "Booing, yelling at the refs, loud whistles",
            bed: "bed-aggressive", bedGain: 0.85,
            tracks: [
                AmbienceTrack(files: ["boo-1", "boo-2", "boo-3"], gain: 0.75, every: 4...10),
                AmbienceTrack(files: ["shout"], gain: 0.6, every: 7...15),
                AmbienceTrack(files: ["whistle-wolf"], gain: 0.5, every: 10...22),
            ]),
    ]

    /// The D-Fence chant for the app is your own recording: `ios/GameClock/chant-recording.m4a`.
    /// The web app's chant (sounds/ambience/defense-chant.m4a) uses macOS voices, which are for
    /// personal use only, so a build phase strips it from the app and this mood stays hidden
    /// until the recording is added.
    static let chantRecording = "chant-recording"

    static var hasChantRecording: Bool {
        Bundle.main.url(forResource: chantRecording, withExtension: "m4a") != nil
    }

    /// The moods shown in settings.
    static var available: [AmbienceScenario] {
        all.filter { $0.id != "defense" || hasChantRecording }
    }

    /// The saved mood, or the first one if the saved one isn't available.
    static func availableID(_ id: String) -> String {
        available.contains { $0.id == id } ? id : available[0].id
    }
}

/// Used from the main thread only.
final class AmbienceEngine {
    static let shared = AmbienceEngine()

    private(set) var isPlaying = false
    private(set) var scenarioID = "excited"

    var volume: Float = 0.5 {
        didSet { applyVolume() }
    }

    private var bed: AVAudioPlayer?
    private var previewPlayers: [AVAudioPlayer] = []
    private var previewToken = 0

    /// Mood previews in settings last at most this long.
    static let previewSeconds: Double = 5
    var isPreviewing: Bool { !previewPlayers.isEmpty }
    private var oneShots: [AVAudioPlayer] = []
    private var generation = 0 // bumps on every start/stop so stale timers do nothing
    private var duckFactor: Float = 1

    private var level: Float { volume * volume * duckFactor }

    private var scenario: AmbienceScenario {
        AmbienceCatalog.all.first { $0.id == scenarioID } ?? AmbienceCatalog.all[0]
    }

    func setScenario(_ id: String) {
        guard id != scenarioID, AmbienceCatalog.available.contains(where: { $0.id == id }) else { return }
        scenarioID = id
        if isPlaying {
            stopSession()
            startSession()
        }
    }

    func start() {
        stopPreview()
        guard !isPlaying else { return }
        isPlaying = true
        startSession()
    }

    func stop() {
        guard isPlaying else { return }
        isPlaying = false
        stopSession()
    }

    /// Plays a mood for up to 5 s: its crowd bed plus one typical event (a cheer, a boo…),
    /// fading out at the end. Skipped while the live crowd plays, which already switches mood.
    func preview(_ id: String) {
        guard !isPlaying, let sc = AmbienceCatalog.available.first(where: { $0.id == id }) else { return }
        stopPreview()
        previewToken += 1
        let token = previewToken
        if let p = player(sc.bed) {
            p.currentTime = Double.random(in: 0..<max(0.1, p.duration - Self.previewSeconds))
            p.volume = 0
            p.play()
            p.setVolume(sc.bedGain * level, fadeDuration: 0.3)
            previewPlayers.append(p)
        }
        if let track = sc.tracks.first {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.7) { [weak self] in
                guard let self, self.previewToken == token,
                      let name = track.files.randomElement(), let p = self.player(name) else { return }
                p.volume = track.gain * self.level
                p.play()
                self.previewPlayers.append(p)
            }
        }
        let fade = 0.6
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.previewSeconds - fade) { [weak self] in
            guard let self, self.previewToken == token else { return }
            self.previewPlayers.forEach { $0.setVolume(0, fadeDuration: fade) }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.previewSeconds) { [weak self] in
            guard let self, self.previewToken == token else { return }
            self.stopPreview()
        }
    }

    func stopPreview() {
        previewToken += 1
        let players = previewPlayers
        previewPlayers = []
        players.forEach { $0.setVolume(0, fadeDuration: 0.15) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { players.forEach { $0.stop() } }
    }

    /// After a phone call, Siri or an alarm, iOS has stopped the players; start the crowd again.
    func resumeAfterInterruption() {
        guard isPlaying else { return }
        stopSession()
        startSession()
    }

    /// Lower the crowd briefly so the buzzer cuts through.
    func duck(seconds: Double = 2.5) {
        duckFactor = 0.3
        applyVolume()
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds) { [weak self] in
            self?.duckFactor = 1
            self?.applyVolume(fade: 0.8)
        }
    }

    private func player(_ name: String) -> AVAudioPlayer? {
        // sounds/ambience/ (shared with the web app), or the app bundle's root for the chant recording.
        let url = Bundle.main.url(forResource: name, withExtension: "m4a", subdirectory: "sounds/ambience")
            ?? Bundle.main.url(forResource: name, withExtension: "m4a")
        guard let url, let p = try? AVAudioPlayer(contentsOf: url) else {
            print("Ambience file \(name) unavailable")
            return nil
        }
        p.prepareToPlay()
        return p
    }

    private func startSession() {
        generation += 1
        let gen = generation
        let sc = scenario
        if let p = player(sc.bed) {
            p.numberOfLoops = -1
            p.currentTime = Double.random(in: 0..<max(0.1, p.duration))
            p.volume = 0
            p.play()
            p.setVolume(sc.bedGain * level, fadeDuration: 0.8)
            bed = p
        }
        for track in sc.tracks {
            let first = Double.random(in: (track.every.lowerBound * 0.3)...(track.every.upperBound * 0.6))
            schedule(track, after: first, generation: gen)
        }
    }

    private func schedule(_ track: AmbienceTrack, after delay: Double, generation gen: Int) {
        DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
            guard let self, self.generation == gen, self.isPlaying else { return }
            var duration = 1.0
            if let name = track.files.randomElement(), let p = self.player(name) {
                p.volume = track.gain * Float.random(in: 0.75...1) * self.level
                p.play()
                duration = p.duration
                self.oneShots.removeAll { !$0.isPlaying }
                self.oneShots.append(p)
            }
            self.schedule(track, after: duration + Double.random(in: track.every), generation: gen)
        }
    }

    private func stopSession() {
        generation += 1
        let players = oneShots + [bed].compactMap { $0 }
        bed = nil
        oneShots = []
        players.forEach { $0.setVolume(0, fadeDuration: 0.8) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.9) {
            players.forEach { $0.stop() }
        }
    }

    private func applyVolume(fade: Double = 0.1) {
        bed?.setVolume(scenario.bedGain * level, fadeDuration: fade)
    }
}
