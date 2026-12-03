import CoreBluetooth
import Foundation
import Observation

/// Clock side of the Bluetooth remote: advertises the clock, pairs one remote with the 4-digit
/// code, applies its commands and keeps it up to date. Runs only while "Allow a remote" is on
/// and the unlock is owned; Bluetooth permission is asked the first time it's turned on.
@MainActor
@Observable
final class RemoteServer: NSObject {
    static let shared = RemoteServer()

    enum Status: Equatable {
        case off, starting, unsupported, unauthorized, bluetoothOff, waiting, connected
    }

    private(set) var status: Status = .off
    private(set) var codeText: String
    let clockName: String

    @ObservationIgnored private var manager: CBPeripheralManager?
    @ObservationIgnored private var stateCharacteristic: CBMutableCharacteristic?
    @ObservationIgnored private var pairing: RemotePairing
    @ObservationIgnored private var subscribers: [UUID: CBCentral] = [:]
    @ObservationIgnored private var lastSent: [UUID: (state: RemoteState, at: Date)] = [:]
    @ObservationIgnored private var ticker: Timer?
    @ObservationIgnored private let handler = RemoteCommandHandler(model: AppModel.clock)

    private override init() {
        let defaults = UserDefaults.standard
        let code: UInt16
        if let saved = defaults.object(forKey: SettingsKey.remoteCode) as? Int {
            code = UInt16(clamping: saved)
        } else {
            code = RemotePairing.randomCode()
            defaults.set(Int(code), forKey: SettingsKey.remoteCode)
        }
        pairing = RemotePairing(code: code)
        codeText = pairing.codeText
        // A short stable name so the remote can tell clocks apart ("Clock 4F2A").
        if let name = defaults.string(forKey: SettingsKey.remoteClockName) {
            clockName = name
        } else {
            clockName = "Clock " + String(format: "%04X", Int.random(in: 0...0xFFFF))
            defaults.set(clockName, forKey: SettingsKey.remoteClockName)
        }
        super.init()
    }

    func setEnabled(_ on: Bool) {
        if on {
            guard manager == nil else { return }
            status = .starting
            manager = CBPeripheralManager(delegate: self, queue: nil) // main queue
        } else {
            guard let manager else { return }
            manager.stopAdvertising()
            manager.removeAllServices()
            manager.delegate = nil
            self.manager = nil
            stateCharacteristic = nil
            subscribers = [:]
            lastSent = [:]
            ticker?.invalidate()
            ticker = nil
            pairing.unpair()
            status = .off
        }
    }

    /// A new code unpairs the current remote; it has to enter the new one.
    func newCode() {
        pairing.renew()
        UserDefaults.standard.set(Int(pairing.code), forKey: SettingsKey.remoteCode)
        codeText = pairing.codeText
        lastSent = [:]
        updateStatus()
        sendState(force: true)
    }

    // MARK: - Setup

    private func publish() {
        guard let manager else { return }
        let command = CBMutableCharacteristic(
            type: RemoteLink.command, properties: [.write, .writeWithoutResponse],
            value: nil, permissions: [.writeable])
        let state = CBMutableCharacteristic(
            type: RemoteLink.state, properties: [.read, .notify],
            value: nil, permissions: [.readable])
        let service = CBMutableService(type: RemoteLink.service, primary: true)
        service.characteristics = [command, state]
        stateCharacteristic = state
        manager.removeAllServices()
        manager.add(service)
    }

    private func startTicker() {
        guard ticker == nil else { return }
        ticker = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { _ in
            MainActor.assumeIsolated { RemoteServer.shared.sendState(force: false) }
        }
    }

    private func updateStatus() {
        guard manager != nil else { status = .off; return }
        if let paired = pairing.pairedCentral, subscribers[paired] != nil {
            status = .connected
        } else if status == .connected || status == .starting || status == .waiting {
            status = .waiting
        }
    }

    // MARK: - State

    /// Sends when the settings change, every second while running (the remote counts down by
    /// itself in between), and whenever the time changes while stopped.
    private func sendState(force: Bool) {
        guard let manager, let characteristic = stateCharacteristic, !subscribers.isEmpty else { return }
        let now = Date()
        for (id, central) in subscribers {
            let state = handler.state(paired: pairing.allows(id))
            if !force, let last = lastSent[id] {
                let settingsSame = state.sameSettings(as: last.state)
                let due = state.running && now.timeIntervalSince(last.at) >= 1
                if settingsSame && !due { continue }
            }
            if manager.updateValue(state.data, for: characteristic, onSubscribedCentrals: [central]) {
                lastSent[id] = (state, now)
            } else {
                lastSent[id] = nil // queue full; retried on the next tick or when it drains
            }
        }
    }

    private func receive(_ data: Data, from central: CBCentral) {
        guard let command = RemoteCommand(data: data) else { return }
        let id = central.identifier
        if case .hello(let code) = command {
            _ = pairing.hello(code: code, from: id)
        } else if pairing.allows(id), Store.shared.isUnlocked {
            handler.apply(command)
        }
        updateStatus()
        sendState(force: true)
    }
}

// MARK: - CBPeripheralManagerDelegate (called on the main queue)

extension RemoteServer: CBPeripheralManagerDelegate {
    nonisolated func peripheralManagerDidUpdateState(_ peripheral: CBPeripheralManager) {
        MainActor.assumeIsolated {
            guard peripheral === manager else { return }
            switch peripheral.state {
            case .poweredOn:
                publish()
            case .unauthorized:
                status = .unauthorized
            case .unsupported:
                status = .unsupported
            case .poweredOff:
                status = .bluetoothOff
                subscribers = [:]
            default:
                status = .starting
            }
        }
    }

    nonisolated func peripheralManager(_ peripheral: CBPeripheralManager, didAdd service: CBService, error: Error?) {
        MainActor.assumeIsolated {
            guard peripheral === manager, error == nil else { return }
            peripheral.startAdvertising([
                CBAdvertisementDataServiceUUIDsKey: [RemoteLink.service],
                CBAdvertisementDataLocalNameKey: clockName,
            ])
            status = .waiting
            startTicker()
        }
    }

    nonisolated func peripheralManager(_ peripheral: CBPeripheralManager, central: CBCentral,
                                       didSubscribeTo characteristic: CBCharacteristic) {
        MainActor.assumeIsolated {
            subscribers[central.identifier] = central
            lastSent[central.identifier] = nil
            sendState(force: true)
        }
    }

    nonisolated func peripheralManager(_ peripheral: CBPeripheralManager, central: CBCentral,
                                       didUnsubscribeFrom characteristic: CBCharacteristic) {
        MainActor.assumeIsolated {
            subscribers[central.identifier] = nil
            lastSent[central.identifier] = nil
            pairing.disconnected(central.identifier)
            updateStatus()
        }
    }

    nonisolated func peripheralManager(_ peripheral: CBPeripheralManager, didReceiveWrite requests: [CBATTRequest]) {
        MainActor.assumeIsolated {
            for request in requests where request.characteristic.uuid == RemoteLink.command {
                if let value = request.value { receive(value, from: request.central) }
            }
            if let first = requests.first { peripheral.respond(to: first, withResult: .success) }
        }
    }

    nonisolated func peripheralManager(_ peripheral: CBPeripheralManager, didReceiveRead request: CBATTRequest) {
        MainActor.assumeIsolated {
            guard request.characteristic.uuid == RemoteLink.state else {
                peripheral.respond(to: request, withResult: .attributeNotFound)
                return
            }
            let data = handler.state(paired: pairing.allows(request.central.identifier)).data
            guard request.offset <= data.count else {
                peripheral.respond(to: request, withResult: .invalidOffset)
                return
            }
            request.value = data.subdata(in: request.offset..<data.count)
            peripheral.respond(to: request, withResult: .success)
        }
    }

    nonisolated func peripheralManagerIsReady(toUpdateSubscribers peripheral: CBPeripheralManager) {
        MainActor.assumeIsolated { sendState(force: false) }
    }
}
