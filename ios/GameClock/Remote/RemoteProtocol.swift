import CoreBluetooth
import Foundation

/// Bluetooth Low Energy link between the clock (peripheral) and a remote (central).
/// The clock owns the time; the remote writes commands and the clock notifies its state.
/// Messages are a few bytes so they fit the smallest BLE packet (20 bytes).
enum RemoteLink {
    /// Bump when the message format changes; the remote shows "update the app" on a mismatch.
    static let version: UInt8 = 1
    static let service = CBUUID(string: "6E7A0001-3C1B-4B8E-9C61-2F0D5A7B9E10")
    /// Remote → clock, write (with or without response).
    static let command = CBUUID(string: "6E7A0002-3C1B-4B8E-9C61-2F0D5A7B9E10")
    /// Clock → remote, notify.
    static let state = CBUUID(string: "6E7A0003-3C1B-4B8E-9C61-2F0D5A7B9E10")
}

/// Sounds and moods travel as indexes into SoundCatalog.all / AmbienceCatalog.all,
/// so those lists must only ever be appended to.
enum RemoteCommand: Equatable {
    case hello(code: UInt16)
    case toggle
    case reset
    case testBuzzer
    case setDuration(ms: UInt32)
    case setVolume(percent: UInt8)
    case setSound(index: UInt8)
    case setAmbienceOn(Bool)
    case setAmbience(index: UInt8)
    case setAmbienceVolume(percent: UInt8)
    case setAmbienceOnlyRunning(Bool)
    case setColor(rgb: UInt32)

    var data: Data {
        var d = Data([RemoteLink.version])
        switch self {
        case .hello(let code): d.append(0x01); d.appendLE(code)
        case .toggle: d.append(0x02)
        case .reset: d.append(0x03)
        case .testBuzzer: d.append(0x04)
        case .setDuration(let ms): d.append(0x05); d.appendLE(ms)
        case .setVolume(let p): d.append(contentsOf: [0x06, p])
        case .setSound(let i): d.append(contentsOf: [0x07, i])
        case .setAmbienceOn(let on): d.append(contentsOf: [0x08, on ? 1 : 0])
        case .setAmbience(let i): d.append(contentsOf: [0x09, i])
        case .setAmbienceVolume(let p): d.append(contentsOf: [0x0A, p])
        case .setAmbienceOnlyRunning(let on): d.append(contentsOf: [0x0B, on ? 1 : 0])
        case .setColor(let rgb): d.append(contentsOf: [0x0C, UInt8(rgb >> 16 & 0xff), UInt8(rgb >> 8 & 0xff), UInt8(rgb & 0xff)])
        }
        return d
    }

    init?(data: Data) {
        let b = [UInt8](data)
        guard b.count >= 2, b[0] == RemoteLink.version else { return nil }
        func byte(_ i: Int) -> UInt8? { i < b.count ? b[i] : nil }
        switch b[1] {
        case 0x01:
            guard b.count >= 4 else { return nil }
            self = .hello(code: UInt16(b[2]) | UInt16(b[3]) << 8)
        case 0x02: self = .toggle
        case 0x03: self = .reset
        case 0x04: self = .testBuzzer
        case 0x05:
            guard b.count >= 6 else { return nil }
            self = .setDuration(ms: UInt32(b[2]) | UInt32(b[3]) << 8 | UInt32(b[4]) << 16 | UInt32(b[5]) << 24)
        case 0x06: guard let v = byte(2) else { return nil }; self = .setVolume(percent: v)
        case 0x07: guard let v = byte(2) else { return nil }; self = .setSound(index: v)
        case 0x08: guard let v = byte(2) else { return nil }; self = .setAmbienceOn(v != 0)
        case 0x09: guard let v = byte(2) else { return nil }; self = .setAmbience(index: v)
        case 0x0A: guard let v = byte(2) else { return nil }; self = .setAmbienceVolume(percent: v)
        case 0x0B: guard let v = byte(2) else { return nil }; self = .setAmbienceOnlyRunning(v != 0)
        case 0x0C:
            guard b.count >= 5 else { return nil }
            self = .setColor(rgb: UInt32(b[2]) << 16 | UInt32(b[3]) << 8 | UInt32(b[4]))
        default: return nil
        }
    }

    /// Volume sliders send many updates while dragging; those may be dropped if the link is busy.
    var isDroppable: Bool {
        switch self {
        case .setVolume, .setAmbienceVolume: return true
        default: return false
        }
    }
}

/// The clock's state as the remote sees it. 17 bytes on the wire.
struct RemoteState: Equatable {
    /// Whether this remote entered the right code and may send commands.
    var paired = false
    var running = false
    var paused = false
    var expired = false
    var ambienceOn = false
    var ambienceOnlyRunning = false
    var remainingMs: UInt32 = 12 * 60_000
    var durationMs: UInt32 = 12 * 60_000
    var volume: UInt8 = 90
    var ambienceVolume: UInt8 = 50
    var soundIndex: UInt8 = 0
    var ambienceIndex: UInt8 = 0
    var colorRGB: UInt32 = 0xff2a1f

    var data: Data {
        var flags: UInt8 = 0
        for (bit, on) in [paired, running, paused, expired, ambienceOn, ambienceOnlyRunning].enumerated() where on {
            flags |= 1 << UInt8(bit)
        }
        var d = Data([RemoteLink.version, flags])
        d.appendLE(remainingMs)
        d.appendLE(durationMs)
        d.append(contentsOf: [volume, ambienceVolume, soundIndex, ambienceIndex,
                              UInt8(colorRGB >> 16 & 0xff), UInt8(colorRGB >> 8 & 0xff), UInt8(colorRGB & 0xff)])
        return d
    }

    init() {}

    /// nil for a malformed message or a different protocol version.
    init?(data: Data) {
        let b = [UInt8](data)
        guard b.count >= 17, b[0] == RemoteLink.version else { return nil }
        let f = b[1]
        paired = f & 1 != 0
        running = f & 2 != 0
        paused = f & 4 != 0
        expired = f & 8 != 0
        ambienceOn = f & 16 != 0
        ambienceOnlyRunning = f & 32 != 0
        remainingMs = UInt32(b[2]) | UInt32(b[3]) << 8 | UInt32(b[4]) << 16 | UInt32(b[5]) << 24
        durationMs = UInt32(b[6]) | UInt32(b[7]) << 8 | UInt32(b[8]) << 16 | UInt32(b[9]) << 24
        volume = b[10]
        ambienceVolume = b[11]
        soundIndex = b[12]
        ambienceIndex = b[13]
        colorRGB = UInt32(b[14]) << 16 | UInt32(b[15]) << 8 | UInt32(b[16])
    }

    static func isOtherVersion(_ data: Data) -> Bool {
        data.first.map { $0 != RemoteLink.version } ?? false
    }

    /// Equal apart from the running countdown, which the remote counts down by itself.
    func sameSettings(as other: RemoteState) -> Bool {
        var a = self, b = other
        if a.running && b.running { a.remainingMs = 0; b.remainingMs = 0 }
        return a == b
    }

    /// The time to show `elapsed` seconds after this state arrived.
    func remaining(after elapsed: TimeInterval) -> Double {
        let ms = Double(remainingMs)
        return running ? max(0, ms - elapsed * 1000) : ms
    }

    var colorHex: String { String(format: "#%06x", colorRGB & 0xffffff) }

    static func rgb(fromHex hex: String) -> UInt32 {
        var s = hex
        if s.hasPrefix("#") { s.removeFirst() }
        return UInt32(s, radix: 16).map { $0 & 0xffffff } ?? 0xff2a1f
    }
}

/// The 4-digit code that pairs one remote, with a lockout against guessing.
struct RemotePairing {
    private(set) var code: UInt16
    private(set) var pairedCentral: UUID?
    private var failures = 0
    private var lockedUntil: Date?

    static let maxFailures = 5
    static let lockout: TimeInterval = 30

    init(code: UInt16) {
        self.code = code % 10_000
    }

    var codeText: String { String(format: "%04d", Int(code)) }

    static func randomCode() -> UInt16 { UInt16.random(in: 0...9_999) }

    /// Returns true when the code is right. The newest paired remote replaces the previous one.
    mutating func hello(code attempt: UInt16, from central: UUID, now: Date = Date()) -> Bool {
        if let until = lockedUntil, now < until { return false }
        if attempt == code {
            pairedCentral = central
            failures = 0
            lockedUntil = nil
            return true
        }
        if pairedCentral == central { pairedCentral = nil }
        failures += 1
        if failures >= Self.maxFailures {
            failures = 0
            lockedUntil = now.addingTimeInterval(Self.lockout)
        }
        return false
    }

    func allows(_ central: UUID) -> Bool { pairedCentral == central }

    mutating func disconnected(_ central: UUID) {
        if pairedCentral == central { pairedCentral = nil }
    }

    mutating func unpair() { pairedCentral = nil }

    /// A new code unpairs the current remote.
    mutating func renew(code newCode: UInt16 = RemotePairing.randomCode()) {
        code = newCode % 10_000
        pairedCentral = nil
    }
}

private extension Data {
    mutating func appendLE<T: FixedWidthInteger>(_ value: T) {
        Swift.withUnsafeBytes(of: value.littleEndian) { append(contentsOf: $0) }
    }
}
