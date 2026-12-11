import AVFoundation
import Observation

/// Records the user's own buzzer: one recording, up to 5 seconds, kept only on this device
/// (Application Support). Part of the unlock.
@MainActor
@Observable
final class BuzzerRecorder {
    static let shared = BuzzerRecorder()
    static let maxSeconds: Double = 5

    nonisolated static var fileURL: URL {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return dir.appendingPathComponent("my-buzzer.m4a")
    }

    private(set) var isRecording = false
    /// The microphone is being turned on.
    private(set) var isStarting = false
    private(set) var elapsed: Double = 0
    private(set) var hasRecording = FileManager.default.fileExists(atPath: BuzzerRecorder.fileURL.path)
    /// Shown as an alert in settings (microphone off, recording failed).
    var message: String?

    @ObservationIgnored private var recorder: AVAudioRecorder?
    @ObservationIgnored private var ticker: Timer?
    @ObservationIgnored private var delegate: Delegate?
    @ObservationIgnored private let tempURL = FileManager.default.temporaryDirectory.appendingPathComponent("recording.m4a")
    @ObservationIgnored var onSaved: () -> Void = {}

    func start() async {
        guard !isRecording, !isStarting else { return }
        guard await AVAudioApplication.requestRecordPermission() else {
            message = "Game Clock can't use the microphone. To record a buzzer, turn on Microphone for Game Clock in the Settings app."
            return
        }
        AudioEngine.shared.stopAll()
        AmbienceEngine.shared.stopPreview()
        isStarting = true
        let delegate = Delegate { [weak self] ok in self?.finish(ok) }
        self.delegate = delegate
        // Turning the microphone on can take a moment, so it's done off the main thread and
        // the screen stays responsive.
        let url = tempURL
        let started: AVAudioRecorder? = await Task.detached {
            do {
                let session = AVAudioSession.sharedInstance()
                try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker])
                try session.setActive(true)
                try? FileManager.default.removeItem(at: url)
                let rec = try AVAudioRecorder(url: url, settings: [
                    AVFormatIDKey: kAudioFormatMPEG4AAC,
                    AVSampleRateKey: 44_100,
                    AVNumberOfChannelsKey: 1,
                    AVEncoderAudioQualityKey: AVAudioQuality.high.rawValue,
                ])
                rec.delegate = delegate
                return rec.record(forDuration: BuzzerRecorder.maxSeconds) ? rec : nil
            } catch {
                return nil
            }
        }.value
        isStarting = false
        guard let rec = started else {
            self.delegate = nil
            AudioEngine.shared.restoreSession()
            message = "The recording couldn't start. Try again."
            return
        }
        recorder = rec
        elapsed = 0
        isRecording = true
        ticker = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self, let rec = self.recorder else { return }
                self.elapsed = min(Self.maxSeconds, rec.currentTime)
            }
        }
    }

    /// Stops early; the recording so far is kept.
    func stop() {
        recorder?.stop()
    }

    func delete() {
        try? FileManager.default.removeItem(at: Self.fileURL)
        hasRecording = false
        AudioEngine.shared.reloadRecording()
    }

    private func finish(_ ok: Bool) {
        ticker?.invalidate()
        ticker = nil
        let length = recorder?.currentTime ?? 0
        recorder = nil
        delegate = nil
        isRecording = false
        AudioEngine.shared.restoreSession()
        let duration = (try? AVAudioPlayer(contentsOf: tempURL).duration) ?? length
        guard ok, duration >= 0.2 else {
            message = "The recording was too short. Hold the device near the sound and try again."
            return
        }
        do {
            let fm = FileManager.default
            try fm.createDirectory(at: Self.fileURL.deletingLastPathComponent(), withIntermediateDirectories: true)
            try? fm.removeItem(at: Self.fileURL)
            try fm.moveItem(at: tempURL, to: Self.fileURL)
            hasRecording = true
            AudioEngine.shared.reloadRecording()
            onSaved()
        } catch {
            message = "The recording couldn't be saved. Try again."
        }
    }

    private final class Delegate: NSObject, AVAudioRecorderDelegate, @unchecked Sendable {
        let done: (Bool) -> Void
        init(_ done: @escaping (Bool) -> Void) { self.done = done }
        func audioRecorderDidFinishRecording(_ recorder: AVAudioRecorder, successfully flag: Bool) {
            DispatchQueue.main.async { self.done(flag) }
        }
    }
}
