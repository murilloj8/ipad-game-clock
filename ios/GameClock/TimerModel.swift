import Foundation

/// Display formatting, mirroring js/timer.js.
enum ClockFormat {
    static let maxMs: Double = (59 * 60 + 59) * 1000 // 59:59, under an hour
    static let tenthsThresholdMs: Double = 60_000

    static func clampDuration(_ ms: Double) -> Double {
        guard ms.isFinite else { return 0 }
        return min(maxMs, max(0, ms.rounded()))
    }

    /// >= 60 s → "M:SS" (truncated); < 60 s → "S.t" (truncated tenths). Never negative.
    static func format(_ ms: Double) -> String {
        let safe = ms.isFinite ? max(0, ms) : 0
        if safe >= tenthsThresholdMs {
            let totalSec = Int((safe / 1000).rounded(.down))
            return "\(totalSec / 60):" + String(format: "%02d", totalSec % 60)
        }
        let tenths = Int((safe / 100).rounded(.down))
        return "\(tenths / 10).\(tenths % 10)"
    }

    static func isTenthsMode(_ ms: Double) -> Bool {
        max(0, ms) < tenthsThresholdMs
    }

    /// The displayed time in words for VoiceOver: "12:05" → "12 minutes 5 seconds",
    /// "45.3" → "45.3 seconds".
    static func spoken(_ display: String) -> String {
        func unit(_ n: Int, _ word: String) -> String { "\(n) \(word)\(n == 1 ? "" : "s")" }
        let parts = display.split(separator: ":")
        if parts.count == 2, let m = Int(parts[0]), let s = Int(parts[1]) {
            return s == 0 ? unit(m, "minute") : unit(m, "minute") + " " + unit(s, "second")
        }
        return display == "1.0" ? "1 second" : "\(display) seconds"
    }
}

/// Monotonic milliseconds based on ContinuousClock (unaffected by wall-clock changes).
enum MonotonicClock {
    private static let clock = ContinuousClock()
    private static let origin = clock.now

    static func nowMs() -> Double {
        let c = origin.duration(to: clock.now).components
        return Double(c.seconds) * 1000 + Double(c.attoseconds) / 1e15
    }
}

/// Pure countdown logic, no UI. Remaining time is computed as endTime − now,
/// never by decrementing per tick.
final class TimerModel {
    private(set) var durationMs: Double
    private(set) var isRunning = false
    private(set) var expired = false
    private var remainingMs: Double
    private var endTime: Double = 0
    private let now: () -> Double
    var onExpire: () -> Void

    init(durationMs: Double = 12 * 60_000,
         now: @escaping () -> Double = MonotonicClock.nowMs,
         onExpire: @escaping () -> Void = {}) {
        let d = ClockFormat.clampDuration(durationMs)
        self.durationMs = d
        self.remainingMs = d
        self.now = now
        self.onExpire = onExpire
    }

    /// Sets a new period length. Stops the clock and re-arms the buzzer.
    func setDuration(_ ms: Double) {
        durationMs = ClockFormat.clampDuration(ms)
        reset()
    }

    @discardableResult
    func start() -> Bool {
        guard !isRunning, remainingMs > 0 else { return false }
        endTime = now() + remainingMs
        isRunning = true
        return true
    }

    @discardableResult
    func stop() -> Bool {
        guard isRunning else { return false }
        remainingMs = max(0, endTime - now())
        isRunning = false
        if remainingMs == 0 { expire() }
        return true
    }

    @discardableResult
    func toggle() -> Bool {
        if isRunning {
            stop()
            return false
        }
        return start()
    }

    func reset() {
        isRunning = false
        remainingMs = durationMs
        endTime = 0
        expired = false
    }

    /// Current remaining time. Call every frame; fires onExpire at zero.
    func remaining() -> Double {
        guard isRunning else { return remainingMs }
        let r = endTime - now()
        if r <= 0 {
            remainingMs = 0
            isRunning = false
            expire()
            return 0
        }
        return r
    }

    private func expire() {
        guard !expired else { return }
        expired = true
        onExpire()
    }
}
