import Foundation
import Observation
import QuartzCore

/// Drives the display from TimerModel using a CADisplayLink while running.
/// Used only from the main thread (SwiftUI views and the main run loop).
@Observable
final class ClockViewModel {
    private(set) var display: String = "12:00"
    private(set) var tenthsMode = false
    private(set) var isRunning = false
    private(set) var isExpired = false
    private(set) var isPaused = false
    /// True during the "off" phases of the 0.0 flash.
    private(set) var flashDim = false

    var soundID: String = "buzzer"

    private let timer: TimerModel
    @ObservationIgnored private var link: CADisplayLink?
    @ObservationIgnored private var linkTarget: DisplayLinkTarget?
    @ObservationIgnored private var flashTask: Task<Void, Never>?

    var durationMs: Double { timer.durationMs }

    /// Read on demand (not observed), e.g. for the Bluetooth remote.
    var remainingMs: Double { timer.remaining() }

    /// VoiceOver value: the time in words plus the state.
    var spokenTime: String {
        let time = ClockFormat.spoken(display)
        if isExpired { return "\(time), time's up" }
        if isRunning { return "\(time), running" }
        return isPaused ? "\(time), stopped" : time
    }

    init(durationMs: Double = 12 * 60_000) {
        timer = TimerModel(durationMs: durationMs)
        timer.onExpire = { [weak self] in self?.buzz() }
        refresh()
    }

    // MARK: actions

    func start() {
        guard timer.start() else { return }
        startLink()
        refresh()
    }

    func stop() {
        timer.stop()
        refresh()
    }

    func toggle() {
        timer.isRunning ? stop() : start()
    }

    func reset() {
        timer.reset()
        stopFlash()
        refresh()
    }

    func setDuration(_ ms: Double) {
        timer.setDuration(ms)
        stopFlash()
        refresh()
    }

    // MARK: frame updates

    func refresh() {
        let ms = timer.remaining()
        let text = ClockFormat.format(ms)
        if text != display { display = text }
        let tenths = ClockFormat.isTenthsMode(ms)
        if tenths != tenthsMode { tenthsMode = tenths }

        let running = timer.isRunning
        if running != isRunning { isRunning = running }
        if timer.expired != isExpired { isExpired = timer.expired }
        let paused = !running && !timer.expired && ms < timer.durationMs
        if paused != isPaused { isPaused = paused }
        if !running { stopLink() }
    }

    private func startLink() {
        guard link == nil else { return }
        let target = DisplayLinkTarget { [weak self] in self?.refresh() }
        let displayLink = CADisplayLink(target: target, selector: #selector(DisplayLinkTarget.tick(_:)))
        displayLink.add(to: .main, forMode: .common)
        link = displayLink
        linkTarget = target
    }

    private func stopLink() {
        link?.invalidate()
        link = nil
        linkTarget = nil
    }

    // MARK: buzzer

    private func buzz() {
        AudioEngine.shared.play(soundID)
        AmbienceEngine.shared.duck()
        stopFlash()
        flashTask = Task { @MainActor [weak self] in
            for i in 0..<8 {
                self?.flashDim = (i % 2 == 1)
                try? await Task.sleep(for: .milliseconds(250))
                if Task.isCancelled { break }
            }
            self?.flashDim = false
        }
    }

    private func stopFlash() {
        flashTask?.cancel()
        flashTask = nil
        flashDim = false
    }
}

/// CADisplayLink needs an NSObject target; this forwards ticks to a closure.
final class DisplayLinkTarget: NSObject {
    private let handler: () -> Void

    init(_ handler: @escaping () -> Void) {
        self.handler = handler
    }

    @objc func tick(_ link: CADisplayLink) {
        handler()
    }
}
