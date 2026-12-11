import XCTest
@testable import GameClock

/// Settings previews last at most 5 seconds; the crowd plays only while the clock runs.
@MainActor
final class SoundPreviewTests: XCTestCase {
    override func tearDown() async throws {
        AmbienceEngine.shared.stop()
        AmbienceEngine.shared.stopPreview()
    }

    func testPreviewLengthIsFiveSeconds() {
        XCTAssertEqual(AudioEngine.previewSeconds, 5)
        XCTAssertEqual(AmbienceEngine.previewSeconds, 5)
    }

    func testCrowdPreviewStopsByItselfWithinFiveSeconds() async throws {
        let engine = AmbienceEngine.shared
        engine.preview("excited")
        XCTAssertTrue(engine.isPreviewing, "the crowd bed starts right away")
        XCTAssertFalse(engine.isPlaying, "a preview isn't the live crowd")
        try await Task.sleep(for: .seconds(AmbienceEngine.previewSeconds + 0.4))
        XCTAssertFalse(engine.isPreviewing)
    }

    func testStartingTheCrowdEndsThePreview() {
        let engine = AmbienceEngine.shared
        engine.preview("bored")
        XCTAssertTrue(engine.isPreviewing)
        engine.start()
        XCTAssertFalse(engine.isPreviewing)
        XCTAssertTrue(engine.isPlaying)
    }

    func testNoPreviewOverTheLiveCrowd() {
        let engine = AmbienceEngine.shared
        engine.start()
        engine.preview("aggressive")
        XCTAssertFalse(engine.isPreviewing, "while the clock runs, picking a mood switches the live crowd instead")
    }

    func testHiddenMoodIsNotPreviewed() {
        guard !AmbienceCatalog.hasChantRecording else { return }
        AmbienceEngine.shared.preview("defense")
        XCTAssertFalse(AmbienceEngine.shared.isPreviewing)
    }

    func testOnlyWhileRunningSettingIsGone() {
        XCTAssertFalse(RemoteState().data.isEmpty)
        // Bit 5 of the state flags used to carry "only while running"; it now means "the clock
        // has a recorded buzzer", so it stays clear here.
        var s = RemoteState()
        s.ambienceOn = true
        s.running = true
        XCTAssertEqual(s.data[1] & 32, 0)
    }
}
