import Foundation
import Observation
import StoreKit

/// What the free version keeps when the unlock isn't owned: the full clock,
/// the arena buzzer and red digits.
enum FreeTier {
    static let soundID = "buzzer"
    static let colorHex = "#ff2a1f"
    static let backgroundHex = "#000000"
}

/// The one-time "Unlock everything" in-app purchase (non-consumable), using StoreKit 2.
/// It unlocks every buzzer, crowd noise, digit colors and the clock on a TV or projector.
/// Apple handles the payment; the app only learns whether the purchase is active.
@MainActor
@Observable
final class Store {
    static let shared = Store()

    /// "<bundle ID>.unlock", so it follows the bundle ID when that changes. It must match the
    /// product ID in App Store Connect and in GameClockTests/GameClock.storekit.
    nonisolated static var unlockProductID: String {
        (Bundle.main.bundleIdentifier ?? "com.example.gameclock") + ".unlock"
    }

    private(set) var isUnlocked: Bool
    private(set) var product: Product?
    private(set) var isBusy = false
    /// Shown in an alert after a purchase or restore that didn't unlock.
    var message: String?

    /// Cached so the app opens unlocked straight away; StoreKit's entitlements are the source of truth.
    private static let cacheKey = "unlocked"
    @ObservationIgnored private var updates: Task<Void, Never>?

    init(listen: Bool = true) {
        isUnlocked = UserDefaults.standard.bool(forKey: Self.cacheKey) || Self.debugForced
        guard listen else { return }
        // Purchases made elsewhere (another device, Ask to Buy approval, refunds) arrive here.
        updates = Task { [weak self] in
            for await result in Transaction.updates {
                if case .verified(let transaction) = result { await transaction.finish() }
                await self?.refresh()
            }
        }
        Task { [weak self] in
            await self?.refresh()
            await self?.loadProduct()
        }
    }

    /// DEBUG only: `-forceUnlocked YES` unlocks everything for screenshots and layout checks.
    private static var debugForced: Bool {
        #if DEBUG
        return UserDefaults.standard.bool(forKey: "forceUnlocked")
        #else
        return false
        #endif
    }

    func loadProduct() async {
        product = try? await Product.products(for: [Self.unlockProductID]).first
    }

    /// Re-reads the entitlement from StoreKit (works offline from its local cache).
    func refresh() async {
        var owned = false
        for await result in Transaction.currentEntitlements {
            if case .verified(let t) = result, t.productID == Self.unlockProductID, t.revocationDate == nil {
                owned = true
            }
        }
        setUnlocked(owned)
    }

    func purchase() async {
        if product == nil { await loadProduct() }
        guard let product else {
            message = "The App Store isn't available right now. Check the internet connection and try again."
            return
        }
        isBusy = true
        defer { isBusy = false }
        do {
            switch try await product.purchase() {
            case .success(let verification):
                guard case .verified(let transaction) = verification else {
                    message = "The purchase couldn't be verified. Nothing was unlocked."
                    return
                }
                await transaction.finish()
                await refresh()
            case .pending:
                message = "The purchase is waiting for approval. Everything unlocks as soon as it's approved."
            case .userCancelled:
                break
            @unknown default:
                break
            }
        } catch {
            message = "The purchase didn't go through. \(error.localizedDescription)"
        }
    }

    /// The Restore Purchase button: syncs with the App Store, then re-reads the entitlement.
    func restore() async {
        isBusy = true
        defer { isBusy = false }
        do {
            try await AppStore.sync()
        } catch StoreKitError.userCancelled {
            return
        } catch {
            message = "Couldn't reach the App Store to restore. Check the internet connection and try again."
            return
        }
        await refresh()
        if !isUnlocked {
            message = "No earlier purchase was found for this Apple Account."
        }
    }

    private func setUnlocked(_ owned: Bool) {
        UserDefaults.standard.set(owned, forKey: Self.cacheKey)
        let value = owned || Self.debugForced
        if value != isUnlocked { isUnlocked = value }
    }
}
