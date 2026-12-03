# Game Clock: native iPad and iPhone app (SwiftUI)

A native version of the web clock with the same features, behavior and sound files (`../sounds/`, bundled
as a folder reference). It runs on iPad and iPhone. It is being prepared for the App Store (see
`DECISIONS.md` → App Store preparation); until then you install it on your own device from Xcode.

**Build status:** builds with Xcode 27.2 and passes its 25 unit tests on the iPhone 17 simulator (iOS 27.2).

## What's inside

| File | Purpose |
|---|---|
| `GameClock/TimerModel.swift` | Pure countdown logic and formatting (`ContinuousClock`, end time − now) |
| `GameClock/ClockViewModel.swift` | `@Observable` model driven by a `CADisplayLink` while running |
| `GameClock/SevenSegmentView.swift` | Seven-segment `Canvas` rendering, same geometry as the web app |
| `GameClock/ContentView.swift` | Black full-screen face, gear, tap / 1-second long-press gestures, idle timer, VoiceOver actions, first-run hint |
| `GameClock/ClockFace.swift` | The digits alone, shared by the device and the TV; no 0.0 flashing with Reduce Motion |
| `GameClock/ExternalDisplay.swift` | Clock-only scene on a TV or projector (AirPlay or cable); the device keeps the controls |
| `GameClock/Store.swift` | One-time "Unlock everything" purchase (StoreKit 2) with Restore; what stays free |
| `GameClock/SettingsView.swift` | Time presets and custom entry, Start/Stop/Reset, colors, buzzer list with ▶ preview, volume |
| `GameClock/AmbienceEngine.swift` | Crowd ambience (same scenarios and files as the web app) |
| `GameClock/AudioEngine.swift` | `AVAudioSession(.playback)`, `AVAudioPlayer` + `prepareToPlay`, synthesized buzzer fallback |
| `GameClock/PrivacyInfo.xcprivacy` | Privacy manifest: no tracking, no collected data; UserDefaults read for the app's own settings (CA92.1) |
| `GameClockTests/TimerModelTests.swift` | XCTest suite mirroring `tests/unit/timer.test.js` |
| `GameClockTests/AppStoreReadinessTests.swift` | Purchase, refund and restore lookup against the local StoreKit file; chant stripping; TV scene; spoken time |
| `GameClockTests/GameClock.storekit` | Local StoreKit test product (`com.example.gameclock.unlock`, $0.99); the scheme uses it when you Run from Xcode |

Settings are stored with `@AppStorage`. The status bar and home indicator are hidden
(`statusBarHidden`, `persistentSystemOverlays(.hidden)`), and `isIdleTimerDisabled` keeps the screen on
while the clock runs or is paused. It's re-applied whenever the app becomes active.

For layout checks and screenshots, Debug builds accept launch arguments:
`xcrun simctl launch <device> com.example.gameclock -openSettings sound` opens settings on a tab (`game`,
`sound` or `display`), `-forceUnlocked YES` shows the unlocked app, and `-seenHint NO` shows the first-run hint again.

## The in-app unlock

Free: the full clock, every period length, the arena buzzer and red digits. The one-time unlock adds the
other 10 buzzers, crowd noise, digit colors and the clock on a TV. Saved choices are kept while locked, so
they come back with the unlock (for example after a refund and a new purchase).

The product ID is the bundle ID plus `.unlock`. When you change the bundle ID, create the in-app purchase
in App Store Connect with the new ID and change `productID` in `GameClockTests/GameClock.storekit` to match.
Running from Xcode (▶) uses the StoreKit file, so purchases are free test purchases; **Debug → StoreKit →
Manage Transactions** lets you refund or delete them.

## The "D-Fence" chant

The web app's chant (`sounds/ambience/defense-chant.m4a`) uses macOS voices, which are licensed for personal
use only. A build phase ("Remove web-only chant") strips it from the app, and the D-Fence mood is hidden.
To bring the mood back, record your own chant and save it as **`ios/GameClock/chant-recording.m4a`**
(AAC, mono is fine, a few seconds long, one "De-fense!" call with claps). It is played at random intervals
over the crowd bed, like the other crowd sounds. Rebuild and the mood appears in settings.

## TV and projector

With AirPlay or a cable, the TV shows only the clock (in the chosen color) and the device keeps its normal
screen with the gear and gestures. Without the unlock the TV shows a short note instead. The simulator can't
attach an external display in Xcode 27.2, so check this on a real device with a TV or an adapter.

## Requirements

- A Mac with **Xcode 16 or newer** (free from the Mac App Store)
- An iPad running **iPadOS 17 or newer**, plus a USB cable
- A free Apple ID

## Run it on your iPad with a free Apple ID

1. Open `ios/GameClock.xcodeproj` in Xcode.
2. **Xcode → Settings → Accounts → +** → sign in with your Apple ID. This creates a free
   "Personal Team".
3. Select the **GameClock** project in the sidebar → target **GameClock** → **Signing & Capabilities**:
   - Leave **Automatically manage signing** on
   - **Team**: pick *Your Name (Personal Team)*
   - **Bundle Identifier**: change `com.example.gameclock` to something unique, e.g.
     `com.yourname.gameclock`
4. Connect the iPad with a cable, unlock it and tap **Trust** if asked.
5. On the iPad, turn on **Settings → Privacy & Security → Developer Mode** (the iPad restarts). The
   option only appears after the iPad has been connected to Xcode once.
6. In Xcode's toolbar, choose your iPad as the run destination and press **▶ Run** (⌘R).
7. The first time, the iPad blocks the app as an "Untrusted Developer". Go to **Settings → General →
   VPN & Device Management → (your Apple ID) → Trust**, then run again.

**The free-account install expires after 7 days.** After that the app won't open. Connect the iPad
and press ▶ Run in Xcode again to reinstall it for another 7 days. Your settings are kept. A paid Apple
Developer account ($99/year) extends this to one year.

## Run the tests

In Xcode: **Product → Test** (⌘U) with a simulator selected. Or from the terminal:

```bash
cd ios
xcodebuild test -project GameClock.xcodeproj -scheme GameClock \
  -destination 'platform=iOS Simulator,name=iPhone 17' \
  CODE_SIGN_IDENTITY=- CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM=
```

The StoreKit tests need the app signed, even if only to run locally (`CODE_SIGN_IDENTITY=-`). With
`CODE_SIGNING_ALLOWED=NO` StoreKit returns no products and those tests fail.

(Use `xcrun simctl list devices` to see which iPad simulators you have.)

## Notes

- To add or replace a sound, put the `.m4a` file in the repo's top-level `sounds/` folder with the same
  name. Both the web app and this app pick it up.
- The web app (PWA) is the main deliverable. This native app is optional.
