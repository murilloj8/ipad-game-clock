import SwiftUI
import UIKit

/// Routes a TV or projector (AirPlay or cable) to its own clock-only scene. Without this,
/// iOS mirrors the device, settings sheet included. The device keeps its normal screen
/// with the controls, so the operator can tap, hold and open settings out of sight.
final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication,
                     configurationForConnecting session: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        Self.configuration(for: session.role)
    }

    /// The device's own window gets a plain configuration that SwiftUI fills in. (Handing back
    /// `session.configuration`, which already names SwiftUI's delegate, crashes at launch.)
    static func configuration(for role: UISceneSession.Role) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: nil, sessionRole: role)
        if role == .windowExternalDisplayNonInteractive {
            config.delegateClass = ExternalDisplaySceneDelegate.self
        }
        return config
    }
}

final class ExternalDisplaySceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let host = UIHostingController(rootView: ExternalClockView(model: AppModel.clock))
        host.view.backgroundColor = .black
        let window = UIWindow(windowScene: windowScene)
        window.rootViewController = host
        window.isHidden = false
        self.window = window
    }

    func sceneDidDisconnect(_ scene: UIScene) {
        window = nil
    }
}

/// What the TV shows: the clock only, or a note that it needs the unlock.
struct ExternalClockView: View {
    let model: ClockViewModel
    private let store = Store.shared
    @AppStorage(SettingsKey.color) private var colorHex = FreeTier.colorHex
    @AppStorage(SettingsKey.backgroundColor) private var backgroundHex = FreeTier.backgroundHex

    var body: some View {
        ZStack {
            (store.isUnlocked ? Color(hex: backgroundHex) : Color.black).ignoresSafeArea()
            if store.isUnlocked {
                ClockFace(model: model, colorHex: colorHex)
                    .padding(48)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                VStack(spacing: 20) {
                    Image(systemName: "lock.fill")
                        .font(.system(size: 64))
                    Text("Show the clock on this screen")
                        .font(.largeTitle.bold())
                    Text("Unlock everything in Game Clock settings.")
                        .font(.title2)
                        .foregroundStyle(.secondary)
                }
                .foregroundStyle(.white)
                .multilineTextAlignment(.center)
                .padding(48)
            }
        }
        .preferredColorScheme(.dark)
    }
}
