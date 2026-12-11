import XCTest
@testable import GameClock

/// Mirrors tests/unit/timer.test.js.
final class MockClock {
    var t: Double = 1000
    func now() -> Double { t }
    func advance(_ ms: Double) { t += ms }
}

final class ClockFormatTests: XCTestCase {
    func testMMSSAtAndAboveOneMinute() {
        XCTAssertEqual(ClockFormat.format(60_000), "1:00")
        XCTAssertEqual(ClockFormat.format(12 * 60_000), "12:00")
        XCTAssertEqual(ClockFormat.format(60_999), "1:00")
        XCTAssertEqual(ClockFormat.format(61_000), "1:01")
        XCTAssertEqual(ClockFormat.format(ClockFormat.maxMs), "59:59") // under an hour
        XCTAssertEqual(ClockFormat.format(8 * 60_000 + 5_000), "8:05")
    }

    func testTenthsJustBelowOneMinute() {
        XCTAssertEqual(ClockFormat.format(59_999), "59.9")
        XCTAssertEqual(ClockFormat.format(59_900), "59.9")
        XCTAssertEqual(ClockFormat.format(59_899), "59.8")
        XCTAssertEqual(ClockFormat.format(10_000), "10.0")
        XCTAssertEqual(ClockFormat.format(9_999), "9.9")
    }

    func testZeroAndNeverNegative() {
        XCTAssertEqual(ClockFormat.format(99), "0.0")
        XCTAssertEqual(ClockFormat.format(100), "0.1")
        XCTAssertEqual(ClockFormat.format(0), "0.0")
        XCTAssertEqual(ClockFormat.format(-1), "0.0")
        XCTAssertEqual(ClockFormat.format(-5000), "0.0")
        XCTAssertEqual(ClockFormat.format(.nan), "0.0")
    }

    func testTenthsModeBoundary() {
        XCTAssertFalse(ClockFormat.isTenthsMode(60_000))
        XCTAssertTrue(ClockFormat.isTenthsMode(59_999))
        XCTAssertTrue(ClockFormat.isTenthsMode(0))
    }

    func testClampDuration() {
        XCTAssertEqual(ClockFormat.clampDuration(200 * 60_000), ClockFormat.maxMs)
        XCTAssertEqual(ClockFormat.clampDuration(-3), 0)
        XCTAssertEqual(ClockFormat.clampDuration(.nan), 0)
    }
}

final class TimerModelTests: XCTestCase {
    func testRemainingComputedFromClock() {
        let c = MockClock()
        let t = TimerModel(durationMs: 60_000, now: c.now)
        t.start()
        c.advance(12_345)
        XCTAssertEqual(t.remaining(), 60_000 - 12_345)
        c.advance(10_000)
        XCTAssertEqual(t.remaining(), 60_000 - 22_345)
    }

    func testPauseResumeNoDrift() {
        let c = MockClock()
        let t = TimerModel(durationMs: 600_000, now: c.now)
        t.start(); c.advance(3_250); t.stop()
        XCTAssertEqual(t.remaining(), 600_000 - 3_250)
        c.advance(45_000)
        XCTAssertEqual(t.remaining(), 600_000 - 3_250)
        t.start(); c.advance(1_750)
        XCTAssertEqual(t.remaining(), 600_000 - 5_000)
        for _ in 0..<50 {
            t.stop(); c.advance(777); t.start(); c.advance(100)
        }
        XCTAssertEqual(t.remaining(), 600_000 - 5_000 - 50 * 100)
    }

    func testStopsAtZeroNeverNegative() {
        let c = MockClock()
        let t = TimerModel(durationMs: 2_000, now: c.now)
        t.start(); c.advance(5_000)
        XCTAssertEqual(t.remaining(), 0)
        XCTAssertFalse(t.isRunning)
        XCTAssertEqual(ClockFormat.format(t.remaining()), "0.0")
        XCTAssertFalse(t.start())
    }

    func testBuzzerFiresExactlyOnce() {
        let c = MockClock()
        var count = 0
        let t = TimerModel(durationMs: 1_000, now: c.now, onExpire: { count += 1 })
        t.start()
        c.advance(999); _ = t.remaining()
        XCTAssertEqual(count, 0)
        c.advance(1); _ = t.remaining(); _ = t.remaining()
        c.advance(1_000); _ = t.remaining()
        t.stop(); t.start(); _ = t.remaining()
        XCTAssertEqual(count, 1)
    }

    func testFiresOnceWhenStoppedPastZero() {
        let c = MockClock()
        var count = 0
        let t = TimerModel(durationMs: 1_000, now: c.now, onExpire: { count += 1 })
        t.start(); c.advance(1_200); t.stop()
        _ = t.remaining()
        XCTAssertEqual(t.remaining(), 0)
        XCTAssertEqual(count, 1)
    }

    func testResetRearmsBuzzer() {
        let c = MockClock()
        var count = 0
        let t = TimerModel(durationMs: 500, now: c.now, onExpire: { count += 1 })
        t.start(); c.advance(600); _ = t.remaining()
        t.reset()
        XCTAssertEqual(t.remaining(), 500)
        XCTAssertFalse(t.isRunning)
        t.start(); c.advance(600); _ = t.remaining()
        XCTAssertEqual(count, 2)
    }

    func testSetDurationStopsAndClamps() {
        let c = MockClock()
        let t = TimerModel(now: c.now)
        t.start(); c.advance(1_000)
        t.setDuration(150 * 60_000)
        XCTAssertFalse(t.isRunning)
        XCTAssertEqual(t.remaining(), ClockFormat.maxMs)
    }

    func testToggle() {
        let c = MockClock()
        let t = TimerModel(durationMs: 5_000, now: c.now)
        XCTAssertTrue(t.toggle())
        XCTAssertTrue(t.isRunning)
        c.advance(1_000)
        XCTAssertFalse(t.toggle())
        XCTAssertEqual(t.remaining(), 4_000)
    }

    func testSixtyToFiftyNineNineTransition() {
        let c = MockClock()
        let t = TimerModel(durationMs: 61_000, now: c.now)
        t.start(); c.advance(1_000)
        XCTAssertEqual(ClockFormat.format(t.remaining()), "1:00")
        c.advance(1)
        XCTAssertEqual(ClockFormat.format(t.remaining()), "59.9")
    }

    func testMonotonicClockAdvances() {
        let a = MonotonicClock.nowMs()
        Thread.sleep(forTimeInterval: 0.01)
        XCTAssertGreaterThan(MonotonicClock.nowMs(), a)
    }
}
