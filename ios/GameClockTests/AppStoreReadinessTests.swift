import XCTest
import StoreKitTest
import UIKit
@testable import GameClock

/// The in-app unlock, run against GameClock.storekit (local StoreKit testing, no App Store account).
@MainActor
final class StoreTests: XCTestCase {
    private var session: SKTestSession!

    override func setUp() async throws {
        let url = try XCTUnwrap(Bundle(for: StoreTests.self).url(forResource: "GameClock", withExtension: "storekit"),
                                "GameClock.storekit is missing from the test bundle")
        session = try SKTestSession(contentsOf: url)
        session.resetToDefaultState()
        session.disableDialogs = true
        session.clearTransactions()
    }

    override func tearDown() async throws {
        session.clearTransactions()
    }

    /// The test session records purchases and refunds asynchronously, so re-read for up to 3 s.
    private func settle(_ store: Store, unlocked: Bool) async throws {
        await store.refresh()
        for _ in 0..<30 where store.isUnlocked != unlocked {
            try await Task.sleep(for: .milliseconds(100))
            await store.refresh()
        }
    }

    func testProductMatchesTheBundleID() async {
        let store = Store(listen: false)
        await store.loadProduct()
        // The product ID follows the bundle ID; GameClock.storekit must use the same one.
        XCTAssertEqual(Store.unlockProductID, (Bundle.main.bundleIdentifier ?? "") + ".unlock")
        XCTAssertEqual(store.product?.id, Store.unlockProductID)
        XCTAssertEqual(store.product?.type, .nonConsumable)
        XCTAssertEqual(store.product?.price, Decimal(string: "0.99"))
    }

    func testLockedWithoutAPurchase() async throws {
        let store = Store(listen: false)
        try await settle(store, unlocked: false)
        XCTAssertFalse(store.isUnlocked)
    }

    func testPurchaseUnlocks() async throws {
        let store = Store(listen: false)
        try await settle(store, unlocked: false)
        XCTAssertFalse(store.isUnlocked)
        await store.purchase()
        XCTAssertTrue(store.isUnlocked)
        XCTAssertNil(store.message)
    }

    /// An earlier purchase (reinstall, new device) is found from the entitlements; this is
    /// what Restore Purchase reads after syncing with the App Store.
    func testEarlierPurchaseIsFound() async throws {
        _ = try await session.buyProduct(identifier: Store.unlockProductID)
        let store = Store(listen: false)
        try await settle(store, unlocked: true)
        XCTAssertTrue(store.isUnlocked)
    }

    func testRefundLocksAgain() async throws {
        let transaction = try await session.buyProduct(identifier: Store.unlockProductID)
        let store = Store(listen: false)
        try await settle(store, unlocked: true)
        XCTAssertTrue(store.isUnlocked)
        try session.refundTransaction(identifier: UInt(transaction.id))
        try await settle(store, unlocked: false)
        XCTAssertFalse(store.isUnlocked)
    }
}

final class AppStoreReadinessTests: XCTestCase {
    func testWebOnlyChantIsNotInTheApp() {
        XCTAssertNil(Bundle.main.url(forResource: "defense-chant", withExtension: "m4a", subdirectory: "sounds/ambience"),
                     "The macOS-voice chant must be stripped from the app bundle")
        // The crowd bed and the other sounds are still there.
        XCTAssertNotNil(Bundle.main.url(forResource: "bed-excited", withExtension: "m4a", subdirectory: "sounds/ambience"))
        XCTAssertNotNil(Bundle.main.url(forResource: "buzzer", withExtension: "m4a", subdirectory: "sounds"))
    }

    func testChantMoodWaitsForTheRecording() {
        let ids = AmbienceCatalog.available.map(\.id)
        if AmbienceCatalog.hasChantRecording {
            XCTAssertEqual(ids, ["excited", "bored", "defense", "aggressive"])
        } else {
            XCTAssertEqual(ids, ["excited", "bored", "aggressive"])
            XCTAssertEqual(AmbienceCatalog.availableID("defense"), "excited")
        }
        XCTAssertEqual(AmbienceCatalog.availableID("bored"), "bored")
    }

    func testFreeTierUsesExistingDefaults() {
        XCTAssertTrue(SoundCatalog.all.contains { $0.id == FreeTier.soundID })
        XCTAssertEqual(FreeTier.colorHex, "#ff2a1f")
    }

    func testExternalDisplayGetsItsOwnScene() {
        let tv = AppDelegate.configuration(for: .windowExternalDisplayNonInteractive)
        XCTAssertTrue(tv.delegateClass == ExternalDisplaySceneDelegate.self)
        XCTAssertNil(AppDelegate.configuration(for: .windowApplication).delegateClass)
    }

    func testSpokenTime() {
        XCTAssertEqual(ClockFormat.spoken("12:00"), "12 minutes")
        XCTAssertEqual(ClockFormat.spoken("1:01"), "1 minute 1 second")
        XCTAssertEqual(ClockFormat.spoken("8:05"), "8 minutes 5 seconds")
        XCTAssertEqual(ClockFormat.spoken("45.3"), "45.3 seconds")
        XCTAssertEqual(ClockFormat.spoken("1.0"), "1 second")
    }
}
