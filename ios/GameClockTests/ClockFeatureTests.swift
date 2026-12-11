import XCTest
@testable import GameClock

/// Periods, the 59:59 cap, the digit/background color rule and the recorded buzzer on the remote.
@MainActor
final class ClockFeatureTests: XCTestCase {
    private var defaults: UserDefaults!

    override func setUp() {
        defaults = UserDefaults(suiteName: "ClockFeatureTests")
        defaults.removePersistentDomain(forName: "ClockFeatureTests")
    }

    private func expire(_ model: ClockViewModel) async throws {
        model.setDuration(100)
        model.start()
        try await Task.sleep(for: .milliseconds(250))
        model.refresh()
        XCTAssertTrue(model.isExpired)
    }

    // MARK: time

    func testLongestPeriodIsUnderAnHour() {
        XCTAssertEqual(ClockFormat.maxMs, 59 * 60_000 + 59_000)
        XCTAssertEqual(ClockFormat.clampDuration(60 * 60_000), ClockFormat.maxMs)
        XCTAssertFalse(SettingsView.isCustom(60 * 60_000))
        XCTAssertTrue(SettingsView.isCustom(ClockFormat.maxMs))
    }

    // MARK: periods

    func testFourQuartersByDefault() {
        let model = ClockViewModel(defaults: defaults)
        XCTAssertEqual(model.periodCount, 4)
        XCTAssertEqual(model.period, 1)
    }

    func testResetAfterTheBuzzerMovesToTheNextPeriodAndWraps() async throws {
        let model = ClockViewModel(defaults: defaults)
        model.setPeriodCount(2)
        try await expire(model)
        model.reset()
        XCTAssertEqual(model.period, 2)
        try await expire(model)
        model.reset()
        XCTAssertEqual(model.period, 1, "after the last period, back to 1")
    }

    func testResetMidPeriodKeepsThePeriod() {
        let model = ClockViewModel(defaults: defaults)
        model.start()
        model.stop()
        model.reset()
        model.reset()
        XCTAssertEqual(model.period, 1)
    }

    func testPeriodByHandAndCountLimits() {
        let model = ClockViewModel(defaults: defaults)
        model.nextPeriod(); model.nextPeriod(); model.nextPeriod()
        XCTAssertEqual(model.period, 4)
        model.nextPeriod()
        XCTAssertEqual(model.period, 1)
        model.nextPeriod(); model.nextPeriod()
        model.setPeriodCount(1)
        XCTAssertEqual(model.period, 1, "a fewer number of periods pulls the current one in")
        model.setPeriodCount(9)
        XCTAssertEqual(model.periodCount, 4)
        model.setPeriodCount(0)
        XCTAssertEqual(model.periodCount, 1)
    }

    func testPeriodsAreRemembered() {
        let model = ClockViewModel(defaults: defaults)
        model.setPeriodCount(3)
        model.nextPeriod()
        let again = ClockViewModel(defaults: defaults)
        XCTAssertEqual(again.periodCount, 3)
        XCTAssertEqual(again.period, 2)
        XCTAssertTrue(again.spokenTime.contains("period 2"))
    }

    // MARK: colors

    func testSameOrCloseColorsAreRefused() {
        XCTAssertTrue(ColorRules.tooSimilar("#ff2a1f", "#ff2a1f"))
        XCTAssertTrue(ColorRules.tooSimilar("#ffffff", "#f0f0f0"))
        XCTAssertTrue(ColorRules.tooSimilar("#1c1c1e", "#000000"), "near-black digits on black")
        XCTAssertFalse(ColorRules.tooSimilar("#ff2a1f", "#000000"))
    }

    func testEveryDigitPresetWorksOnEveryBackgroundPreset() {
        for digit in SettingsView.colors {
            for bg in SettingsView.backgrounds {
                XCTAssertFalse(ColorRules.tooSimilar(digit.hex, bg.hex), "\(digit.name) on \(bg.name)")
            }
        }
        XCTAssertEqual(FreeTier.backgroundHex, "#000000")
    }

    func testRemoteCantPickTheBackgroundColorForTheDigits() {
        let model = ClockViewModel(defaults: defaults)
        let handler = RemoteCommandHandler(model: model, defaults: defaults)
        defaults.set("#ffffff", forKey: SettingsKey.backgroundColor)
        handler.apply(.setColor(rgb: 0xffffff))
        XCTAssertNil(defaults.string(forKey: SettingsKey.color))
        handler.apply(.setColor(rgb: 0xff2a1f))
        XCTAssertEqual(defaults.string(forKey: SettingsKey.color), "#ff2a1f")
    }

    // MARK: recorded buzzer

    func testRemoteCanPickTheClocksRecording() {
        let model = ClockViewModel(defaults: defaults)
        var handler = RemoteCommandHandler(model: model, defaults: defaults)
        let recordingIndex = UInt8(SoundCatalog.all.count)

        handler.recordingExists = { false }
        handler.apply(.setSound(index: recordingIndex))
        XCTAssertNil(defaults.string(forKey: SettingsKey.sound), "no recording, nothing changes")
        XCTAssertFalse(handler.state(paired: true).hasRecording)

        handler.recordingExists = { true }
        handler.apply(.setSound(index: recordingIndex))
        XCTAssertEqual(defaults.string(forKey: SettingsKey.sound), SoundCatalog.recordingID)
        let s = handler.state(paired: true)
        XCTAssertTrue(s.hasRecording)
        XCTAssertEqual(s.soundIndex, recordingIndex)
        XCTAssertEqual(RemoteState(data: s.data)?.hasRecording, true, "survives the Bluetooth round trip")
    }

    func testRecordingIsCappedAtFiveSecondsAndStaysOnDevice() {
        XCTAssertEqual(BuzzerRecorder.maxSeconds, 5)
        XCTAssertTrue(BuzzerRecorder.fileURL.path.contains("Application Support"))
        XCTAssertFalse(SoundCatalog.all.contains { $0.id == SoundCatalog.recordingID },
                       "the remote's sound indexes stay the same")
    }
}
