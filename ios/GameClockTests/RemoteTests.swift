import XCTest
@testable import GameClock

/// The Bluetooth remote's message format, pairing and command handling. The radio itself can't
/// run in the simulator; these cover everything above it.
final class RemoteProtocolTests: XCTestCase {
    func testEveryCommandRoundTripsAndFitsOnePacket() {
        let commands: [RemoteCommand] = [
            .hello(code: 0), .hello(code: 9_999), .toggle, .reset, .testBuzzer,
            .setDuration(ms: 12 * 60_000), .setDuration(ms: 5_999_000), .setVolume(percent: 0), .setVolume(percent: 100),
            .setSound(index: 10), .setAmbienceOn(true), .setAmbienceOn(false), .setAmbience(index: 3),
            .setAmbienceVolume(percent: 55), .setAmbienceOnlyRunning(true), .setColor(rgb: 0x19e6ff),
        ]
        for command in commands {
            XCTAssertEqual(RemoteCommand(data: command.data), command)
            XCTAssertLessThanOrEqual(command.data.count, 20, "\(command) must fit the smallest BLE packet")
        }
    }

    func testMalformedCommandsAreIgnored() {
        XCTAssertNil(RemoteCommand(data: Data()))
        XCTAssertNil(RemoteCommand(data: Data([RemoteLink.version])))
        XCTAssertNil(RemoteCommand(data: Data([RemoteLink.version, 0x05, 1, 2])), "truncated duration")
        XCTAssertNil(RemoteCommand(data: Data([RemoteLink.version, 0xEE])), "unknown command")
        XCTAssertNil(RemoteCommand(data: Data([RemoteLink.version &+ 1, 0x02])), "other version")
    }

    func testStateRoundTripsAndFitsOnePacket() {
        var s = RemoteState()
        s.paired = true
        s.running = true
        s.ambienceOn = true
        s.ambienceOnlyRunning = true
        s.remainingMs = 59_900
        s.durationMs = 5_999_000
        s.volume = 35
        s.ambienceVolume = 80
        s.soundIndex = 7
        s.ambienceIndex = 3
        s.colorRGB = 0x2bff4a
        XCTAssertEqual(RemoteState(data: s.data), s)
        XCTAssertLessThanOrEqual(s.data.count, 20)

        var t = RemoteState()
        t.paused = true
        t.expired = true
        XCTAssertEqual(RemoteState(data: t.data), t)
    }

    func testOtherVersionIsDetected() {
        var data = RemoteState().data
        XCTAssertFalse(RemoteState.isOtherVersion(data))
        data[0] = RemoteLink.version &+ 1
        XCTAssertTrue(RemoteState.isOtherVersion(data))
        XCTAssertNil(RemoteState(data: data))
    }

    func testRemoteCountsDownBetweenUpdates() {
        var s = RemoteState()
        s.remainingMs = 10_000
        XCTAssertEqual(s.remaining(after: 3), 10_000, "a stopped clock doesn't move")
        s.running = true
        XCTAssertEqual(s.remaining(after: 3), 7_000)
        XCTAssertEqual(s.remaining(after: 30), 0, "never negative")
    }

    func testRunningTimeAloneDoesNotCountAsAChange() {
        var a = RemoteState()
        a.running = true
        a.remainingMs = 10_000
        var b = a
        b.remainingMs = 9_900
        XCTAssertTrue(a.sameSettings(as: b))
        b.volume = 10
        XCTAssertFalse(a.sameSettings(as: b))
        a.running = false
        b = a
        b.remainingMs = 1_000
        XCTAssertFalse(a.sameSettings(as: b), "a reset or new length while stopped is sent")
    }

    func testColorHex() {
        XCTAssertEqual(RemoteState.rgb(fromHex: "#ff2a1f"), 0xff2a1f)
        XCTAssertEqual(RemoteState.rgb(fromHex: "19e6ff"), 0x19e6ff)
        var s = RemoteState()
        s.colorRGB = 0x00ff00
        XCTAssertEqual(s.colorHex, "#00ff00")
    }
}

final class RemotePairingTests: XCTestCase {
    private let remoteA = UUID()
    private let remoteB = UUID()

    func testRightCodePairsWrongCodeDoesNot() {
        var p = RemotePairing(code: 4821)
        XCTAssertEqual(p.codeText, "4821")
        XCTAssertFalse(p.hello(code: 1234, from: remoteA))
        XCTAssertFalse(p.allows(remoteA))
        XCTAssertTrue(p.hello(code: 4821, from: remoteA))
        XCTAssertTrue(p.allows(remoteA))
        XCTAssertFalse(p.allows(remoteB))
    }

    func testOneRemoteAtATime() {
        var p = RemotePairing(code: 7)
        XCTAssertEqual(p.codeText, "0007")
        XCTAssertTrue(p.hello(code: 7, from: remoteA))
        XCTAssertTrue(p.hello(code: 7, from: remoteB))
        XCTAssertFalse(p.allows(remoteA), "the newest remote with the code replaces the previous one")
        XCTAssertTrue(p.allows(remoteB))
    }

    func testNewCodeAndDisconnectUnpair() {
        var p = RemotePairing(code: 1111)
        XCTAssertTrue(p.hello(code: 1111, from: remoteA))
        p.disconnected(remoteA)
        XCTAssertFalse(p.allows(remoteA))
        XCTAssertTrue(p.hello(code: 1111, from: remoteA))
        p.renew(code: 2222)
        XCTAssertFalse(p.allows(remoteA))
        XCTAssertFalse(p.hello(code: 1111, from: remoteA))
        XCTAssertTrue(p.hello(code: 2222, from: remoteA))
    }

    func testGuessingLocksOut() {
        var p = RemotePairing(code: 5555)
        let t0 = Date(timeIntervalSince1970: 0)
        for guess in 0..<UInt16(RemotePairing.maxFailures) {
            XCTAssertFalse(p.hello(code: guess, from: remoteA, now: t0))
        }
        XCTAssertFalse(p.hello(code: 5555, from: remoteA, now: t0.addingTimeInterval(5)), "locked even with the right code")
        XCTAssertTrue(p.hello(code: 5555, from: remoteA, now: t0.addingTimeInterval(RemotePairing.lockout + 1)))
    }
}

@MainActor
final class RemoteCommandHandlerTests: XCTestCase {
    private var defaults: UserDefaults!
    private var model: ClockViewModel!
    private var handler: RemoteCommandHandler!

    override func setUp() async throws {
        defaults = UserDefaults(suiteName: "RemoteCommandHandlerTests")
        defaults.removePersistentDomain(forName: "RemoteCommandHandlerTests")
        model = ClockViewModel(durationMs: 12 * 60_000)
        handler = RemoteCommandHandler(model: model, defaults: defaults)
    }

    func testStartStopReset() {
        handler.apply(.toggle)
        XCTAssertTrue(model.isRunning)
        XCTAssertTrue(handler.state(paired: true).running)
        handler.apply(.toggle)
        XCTAssertFalse(model.isRunning)
        handler.apply(.reset)
        XCTAssertEqual(handler.state(paired: true).remainingMs, 12 * 60_000)
    }

    func testPeriodLengthFollowsTheSettingsRules() {
        handler.apply(.setDuration(ms: 8 * 60_000))
        XCTAssertEqual(model.durationMs, 8 * 60_000)
        XCTAssertEqual(defaults.double(forKey: SettingsKey.durationMs), 8 * 60_000)

        handler.apply(.setDuration(ms: 95_000)) // custom 1:35
        XCTAssertEqual(defaults.double(forKey: SettingsKey.lastCustomMs), 95_000)

        handler.apply(.setDuration(ms: 500)) // under 1 s
        handler.apply(.setDuration(ms: 100 * 60_000)) // over 99:59
        handler.apply(.setDuration(ms: 61_500)) // not whole seconds
        XCTAssertEqual(model.durationMs, 95_000)

        handler.apply(.toggle)
        handler.apply(.setDuration(ms: 10 * 60_000))
        XCTAssertEqual(model.durationMs, 95_000, "locked while running")
        model.stop()
    }

    func testSettingsGoToTheSameStoreAsTheClock() {
        handler.apply(.setVolume(percent: 40))
        handler.apply(.setSound(index: 2))
        handler.apply(.setAmbienceOn(true))
        handler.apply(.setAmbience(index: 1))
        handler.apply(.setAmbienceVolume(percent: 70))
        handler.apply(.setAmbienceOnlyRunning(true))
        handler.apply(.setColor(rgb: 0x2bff4a))

        XCTAssertEqual(defaults.double(forKey: SettingsKey.volume), 0.4, accuracy: 0.0001)
        XCTAssertEqual(defaults.string(forKey: SettingsKey.sound), SoundCatalog.all[2].id)
        XCTAssertTrue(defaults.bool(forKey: SettingsKey.ambienceOn))
        XCTAssertEqual(defaults.string(forKey: SettingsKey.ambience), "bored")
        XCTAssertEqual(defaults.double(forKey: SettingsKey.ambienceVolume), 0.7, accuracy: 0.0001)
        XCTAssertTrue(defaults.bool(forKey: SettingsKey.ambienceOnlyRunning))
        XCTAssertEqual(defaults.string(forKey: SettingsKey.color), "#2bff4a")

        let s = handler.state(paired: true)
        XCTAssertEqual(s.volume, 40)
        XCTAssertEqual(s.soundIndex, 2)
        XCTAssertTrue(s.ambienceOn)
        XCTAssertEqual(s.ambienceIndex, 1)
        XCTAssertEqual(s.ambienceVolume, 70)
        XCTAssertTrue(s.ambienceOnlyRunning)
        XCTAssertEqual(s.colorRGB, 0x2bff4a)
    }

    func testOutOfRangeValuesAreIgnored() {
        handler.apply(.setSound(index: 200))
        handler.apply(.setAmbience(index: 200))
        XCTAssertNil(defaults.string(forKey: SettingsKey.sound))
        XCTAssertNil(defaults.string(forKey: SettingsKey.ambience))
        handler.apply(.setVolume(percent: 250))
        XCTAssertEqual(defaults.double(forKey: SettingsKey.volume), 1)
        if !AmbienceCatalog.hasChantRecording {
            let chant = UInt8(AmbienceCatalog.all.firstIndex { $0.id == "defense" }!)
            handler.apply(.setAmbience(index: chant))
            XCTAssertNil(defaults.string(forKey: SettingsKey.ambience), "a hidden mood can't be picked remotely")
        }
    }

    func testDefaultsMatchTheClocksDefaults() {
        let s = handler.state(paired: false)
        XCTAssertFalse(s.paired)
        XCTAssertEqual(s.volume, 90)
        XCTAssertEqual(s.ambienceVolume, 50)
        XCTAssertEqual(s.colorRGB, 0xff2a1f)
        XCTAssertEqual(SoundCatalog.all[Int(s.soundIndex)].id, FreeTier.soundID)
    }

    func testRemotePreviewMatchesWhatTheClockWillSend() {
        var local = handler.state(paired: true)
        let commands: [RemoteCommand] = [.setVolume(percent: 15), .setSound(index: 4), .setAmbienceOn(true),
                                         .setAmbience(index: 3), .setAmbienceVolume(percent: 25),
                                         .setAmbienceOnlyRunning(true), .setColor(rgb: 0xffb000)]
        for c in commands {
            RemoteClient.preview(c, on: &local)
            handler.apply(c)
        }
        XCTAssertEqual(local, handler.state(paired: true))
    }
}
