import CoreBluetooth
import Foundation
import Observation

/// Remote side of the Bluetooth link: finds nearby clocks, pairs with the 4-digit code,
/// sends commands and keeps the clock's latest state. Remembers the clock and code so it
/// reconnects by itself (when the clock comes back in range, or after relaunching).
@MainActor
@Observable
final class RemoteClient: NSObject {
    static let shared = RemoteClient()

    enum Phase: Equatable {
        case off, starting, unsupported, unauthorized, bluetoothOff
        /// No clock chosen yet: showing nearby clocks.
        case choosing
        case connecting
        case connected
        case wrongCode
        case otherVersion
    }

    struct NearbyClock: Identifiable, Equatable {
        let id: UUID
        var name: String
    }

    private(set) var phase: Phase = .off
    private(set) var nearby: [NearbyClock] = []
    private(set) var state: RemoteState?
    private(set) var stateReceivedAt = Date()
    private(set) var clockName: String?

    @ObservationIgnored private var manager: CBCentralManager?
    @ObservationIgnored private var peripherals: [UUID: CBPeripheral] = [:]
    @ObservationIgnored private var clock: CBPeripheral?
    @ObservationIgnored private var commandCharacteristic: CBCharacteristic?
    @ObservationIgnored private var savedID: UUID?
    @ObservationIgnored private var savedCode: UInt16?
    @ObservationIgnored private var helloSent = false

    private override init() {
        let d = UserDefaults.standard
        savedID = d.string(forKey: SettingsKey.remoteSavedClock).flatMap(UUID.init(uuidString:))
        savedCode = (d.object(forKey: SettingsKey.remoteSavedCode) as? Int).map { UInt16(clamping: $0) }
        clockName = d.string(forKey: SettingsKey.remoteSavedName)
        super.init()
    }

    func start() {
        #if DEBUG
        // Layout checks without a clock: `-remoteDemo YES` shows the connected controls with sample values.
        if UserDefaults.standard.bool(forKey: "remoteDemo") {
            var demo = RemoteState()
            demo.paired = true
            demo.running = true
            demo.remainingMs = 7 * 60_000 + 42_000
            demo.ambienceOn = true
            state = demo
            stateReceivedAt = Date()
            clockName = "Clock F6D6"
            phase = .connected
            return
        }
        #endif
        guard manager == nil else { return }
        phase = .starting
        manager = CBCentralManager(delegate: self, queue: nil) // main queue; asks for Bluetooth permission
    }

    func stop() {
        if let clock { manager?.cancelPeripheralConnection(clock) }
        manager?.stopScan()
        manager?.delegate = nil
        manager = nil
        clock = nil
        commandCharacteristic = nil
        peripherals = [:]
        nearby = []
        state = nil
        phase = .off
    }

    /// Pair with a clock from the nearby list using the code shown on it.
    func choose(_ clockID: UUID, code: UInt16) {
        guard let peripheral = peripherals[clockID] else { return }
        if let clock, clock !== peripheral { manager?.cancelPeripheralConnection(clock) }
        savedID = clockID
        savedCode = code
        clockName = nearby.first { $0.id == clockID }?.name ?? clockName
        let d = UserDefaults.standard
        d.set(clockID.uuidString, forKey: SettingsKey.remoteSavedClock)
        d.set(Int(code), forKey: SettingsKey.remoteSavedCode)
        d.set(clockName, forKey: SettingsKey.remoteSavedName)
        connect(peripheral)
    }

    /// Disconnect and go back to the list of nearby clocks.
    func forget() {
        if let clock { manager?.cancelPeripheralConnection(clock) }
        clock = nil
        commandCharacteristic = nil
        state = nil
        savedID = nil
        savedCode = nil
        clockName = nil
        let d = UserDefaults.standard
        [SettingsKey.remoteSavedClock, SettingsKey.remoteSavedCode, SettingsKey.remoteSavedName].forEach(d.removeObject)
        if manager?.state == .poweredOn { phase = .choosing; scan() }
    }

    /// Sends a command and shows its effect right away; the clock's next state confirms it.
    /// `reliable` forces a confirmed write, e.g. the final value when a slider is released.
    func send(_ command: RemoteCommand, reliable: Bool = false) {
        guard phase == .connected, let clock, let characteristic = commandCharacteristic else { return }
        if command.isDroppable && !reliable {
            guard clock.canSendWriteWithoutResponse else { return }
            clock.writeValue(command.data, for: characteristic, type: .withoutResponse)
        } else {
            clock.writeValue(command.data, for: characteristic, type: .withResponse)
        }
        if var s = state {
            Self.preview(command, on: &s)
            state = s
        }
    }

    /// The local, optimistic effect of a settings command.
    static func preview(_ command: RemoteCommand, on s: inout RemoteState) {
        switch command {
        case .setVolume(let p): s.volume = min(p, 100)
        case .setAmbienceVolume(let p): s.ambienceVolume = min(p, 100)
        case .setSound(let i): s.soundIndex = i
        case .setAmbience(let i): s.ambienceIndex = i
        case .setAmbienceOn(let on): s.ambienceOn = on
        case .setAmbienceOnlyRunning(let on): s.ambienceOnlyRunning = on
        case .setColor(let rgb): s.colorRGB = rgb
        case .hello, .toggle, .reset, .testBuzzer, .setDuration: break // wait for the clock
        }
    }

    // MARK: - Connection

    private func scan() {
        guard let manager, manager.state == .poweredOn, !manager.isScanning else { return }
        manager.scanForPeripherals(withServices: [RemoteLink.service])
    }

    private func connect(_ peripheral: CBPeripheral) {
        clock = peripheral
        peripheral.delegate = self
        commandCharacteristic = nil
        helloSent = false
        state = nil
        phase = .connecting
        // No timeout: iOS completes the connection whenever the clock is in range.
        manager?.connect(peripheral)
    }

    private func reconnectSaved() {
        guard let manager, let savedID, savedCode != nil else { phase = .choosing; return }
        if let peripheral = manager.retrievePeripherals(withIdentifiers: [savedID]).first {
            peripherals[savedID] = peripheral
            connect(peripheral)
        } else {
            phase = .choosing
        }
    }

    private func receive(_ data: Data) {
        if RemoteState.isOtherVersion(data) {
            phase = .otherVersion
            return
        }
        guard let new = RemoteState(data: data) else { return }
        state = new
        stateReceivedAt = Date()
        if helloSent { settlePairing() }
    }

    /// After the hello: connected, or a wrong code (also when the clock later picks a new code).
    private func settlePairing() {
        guard let state else { return }
        if state.paired {
            phase = .connected
        } else {
            phase = .wrongCode
            savedCode = nil
            UserDefaults.standard.removeObject(forKey: SettingsKey.remoteSavedCode)
            if let clock { manager?.cancelPeripheralConnection(clock) }
        }
    }

    /// Try again with another code for the same clock.
    func retry(code: UInt16) {
        guard let id = savedID ?? clock?.identifier else { return }
        if peripherals[id] == nil, let clock { peripherals[id] = clock }
        choose(id, code: code)
    }
}

// MARK: - CBCentralManagerDelegate / CBPeripheralDelegate (called on the main queue)

extension RemoteClient: CBCentralManagerDelegate {
    nonisolated func centralManagerDidUpdateState(_ central: CBCentralManager) {
        MainActor.assumeIsolated {
            guard central === manager else { return }
            switch central.state {
            case .poweredOn:
                scan()
                reconnectSaved()
            case .unauthorized: phase = .unauthorized
            case .unsupported: phase = .unsupported
            case .poweredOff: phase = .bluetoothOff
            default: phase = .starting
            }
        }
    }

    nonisolated func centralManager(_ central: CBCentralManager, didDiscover peripheral: CBPeripheral,
                                    advertisementData: [String: Any], rssi RSSI: NSNumber) {
        MainActor.assumeIsolated {
            let name = advertisementData[CBAdvertisementDataLocalNameKey] as? String ?? peripheral.name ?? "Game Clock"
            peripherals[peripheral.identifier] = peripheral
            if let i = nearby.firstIndex(where: { $0.id == peripheral.identifier }) {
                nearby[i].name = name
            } else {
                nearby.append(NearbyClock(id: peripheral.identifier, name: name))
            }
            if peripheral.identifier == savedID, phase == .choosing { connect(peripheral) }
        }
    }

    nonisolated func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
        MainActor.assumeIsolated {
            guard peripheral === clock else { return }
            peripheral.discoverServices([RemoteLink.service])
        }
    }

    nonisolated func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
        MainActor.assumeIsolated {
            guard peripheral === clock else { return }
            connect(peripheral) // try again; completes when the clock is reachable
        }
    }

    nonisolated func centralManager(_ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) {
        MainActor.assumeIsolated {
            guard peripheral === clock else { return }
            commandCharacteristic = nil
            if phase == .wrongCode || phase == .otherVersion { return }
            connect(peripheral) // out of range or the clock turned off "Allow a remote": wait for it
        }
    }
}

extension RemoteClient: CBPeripheralDelegate {
    nonisolated func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
        MainActor.assumeIsolated {
            guard let service = peripheral.services?.first(where: { $0.uuid == RemoteLink.service }) else { return }
            peripheral.discoverCharacteristics([RemoteLink.command, RemoteLink.state], for: service)
        }
    }

    nonisolated func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
        MainActor.assumeIsolated {
            for c in service.characteristics ?? [] {
                if c.uuid == RemoteLink.command { commandCharacteristic = c }
                if c.uuid == RemoteLink.state { peripheral.setNotifyValue(true, for: c) }
            }
        }
    }

    nonisolated func peripheral(_ peripheral: CBPeripheral, didUpdateNotificationStateFor characteristic: CBCharacteristic, error: Error?) {
        MainActor.assumeIsolated {
            guard characteristic.uuid == RemoteLink.state, characteristic.isNotifying,
                  let command = commandCharacteristic, let code = savedCode else { return }
            peripheral.writeValue(RemoteCommand.hello(code: code).data, for: command, type: .withResponse)
        }
    }

    nonisolated func peripheral(_ peripheral: CBPeripheral, didWriteValueFor characteristic: CBCharacteristic, error: Error?) {
        MainActor.assumeIsolated {
            // The clock sends its state before answering the hello, so the latest state tells
            // whether the code was right.
            guard !helloSent, characteristic.uuid == RemoteLink.command else { return }
            helloSent = true
            settlePairing()
        }
    }

    nonisolated func peripheral(_ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
        MainActor.assumeIsolated {
            guard characteristic.uuid == RemoteLink.state, let data = characteristic.value else { return }
            receive(data)
        }
    }
}
