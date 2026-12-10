# Game Clock: native iPad and iPhone app (SwiftUI)

A native version of the web clock with the same features, behavior and sound files (`../sounds/`, bundled
as a folder reference). It runs on iPad and iPhone. It is being prepared for the App Store (see
`DECISIONS.md` → App Store preparation); until then you install it on your own device from Xcode.

**Build status:** builds with Xcode 27.2 and passes its 48 unit tests on the iPhone 17 simulator (iOS 27.2).

## What's inside

| File | Purpose |
|---|---|
| `GameClock/TimerModel.swift` | Pure countdown logic and formatting (`ContinuousClock`, end time − now) |
| `GameClock/ClockViewModel.swift` | `@Observable` model driven by a `CADisplayLink` while running |
| `GameClock/SevenSegmentView.swift` | Seven-segment `Canvas` rendering, same geometry as the web app |
| `GameClock/ContentView.swift` | Black full-screen face, gear, tap / 1-second long-press gestures, idle timer, VoiceOver actions, first-run hint |
| `GameClock/ClockFace.swift` | The digits alone, shared by the device and the TV; no 0.0 flashing with Reduce Motion |
| `GameClock/ExternalDisplay.swift` | Clock-only scene on a TV or projector (AirPlay or cable); the device keeps the controls |
| `GameClock/Remote/` | Bluetooth remote: message format and pairing (`RemoteProtocol`), clock side (`RemoteServer`, `RemoteCommandHandler`), remote side (`RemoteClient`, `RemoteView`) |
| `GameClock/Store.swift` | One-time "Unlock everything" purchase (StoreKit 2) with Restore; what stays free |
| `GameClock/SettingsView.swift` | Time presets and custom entry, Start/Stop/Reset, colors, buzzer list with ▶ preview, volume; previews are 5 s max, and picking a crowd plays a 5-second sample |
| `GameClock/AmbienceEngine.swift` | Crowd ambience (same scenarios and files as the web app) |
| `GameClock/AudioEngine.swift` | `AVAudioSession(.playback)`, `AVAudioPlayer` + `prepareToPlay`, synthesized buzzer fallback |
| `GameClock/PrivacyInfo.xcprivacy` | Privacy manifest: no tracking, no collected data; UserDefaults read for the app's own settings (CA92.1) |
| `GameClockTests/TimerModelTests.swift` | XCTest suite mirroring `tests/unit/timer.test.js` |
| `GameClockTests/AppStoreReadinessTests.swift` | Purchase, refund and restore lookup against the local StoreKit file; chant stripping; TV scene; spoken time |
| `GameClockTests/RemoteTests.swift` | Remote message round trips and sizes, code pairing and lockout, commands applied with the clock's rules |
| `GameClockTests/GameClock.storekit` | Local StoreKit test product (`com.murillo.gameclock.unlock`, $0.99); the scheme uses it when you Run from Xcode |

Settings are stored with `@AppStorage`. The status bar and home indicator are hidden
(`statusBarHidden`, `persistentSystemOverlays(.hidden)`), and `isIdleTimerDisabled` keeps the screen on
while the clock runs or is paused. It's re-applied whenever the app becomes active.

For layout checks and screenshots, Debug builds accept launch arguments:
`xcrun simctl launch <device> com.murillo.gameclock -openSettings sound` opens settings on a tab (`game`,
`sound`, `display` or `remote`), `-forceUnlocked YES` shows the unlocked app, `-seenHint NO` shows the first-run
hint again, and `-remoteMode YES -remoteDemo YES` shows the remote's controls with sample values (no clock needed).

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

## Bluetooth remote

A second iPhone or iPad can control the clock over Bluetooth Low Energy, with no Wi-Fi or internet.

- **On the clock** (needs the unlock): Settings → Remote → **Allow a remote**. It shows the clock's name
  (for example "Clock F6D6") and a 4-digit code. **New code** disconnects the current remote.
- **On the remote** (no unlock needed): Settings → Remote → **Use this device as a remote**, pick the clock,
  enter the code. The remote remembers the clock and reconnects by itself. **Exit Remote** goes back to
  the normal clock.
- The remote has Start/Stop, Hold to reset, period length, buzzer sound and volume, a test buzzer (only
  while stopped), crowd noise and the digit color. The clock stays in charge: it applies the same rules as
  its own settings and sends its state back, so the remote shows what's really on the scoreboard.
- One remote at a time. Five wrong codes in a row block pairing for 30 seconds.
- Range is roughly 10–30 m in a gym, less through walls or a crowd.

How it works: the clock is a BLE peripheral with one service, a write characteristic for commands and a
notify characteristic for its state (17 bytes; sent on every change and once a second while running; the
remote counts down by itself in between). Sounds and moods travel as indexes into `SoundCatalog.all` and
`AmbienceCatalog.all`, so **only append to those lists**. Change `RemoteLink.version` when the message
format changes; a remote with another version shows "Update Game Clock".

**Testing:** the simulator has no Bluetooth, so the remote only shows "Bluetooth isn't available" there.
The unit tests cover everything above the radio. The link itself has to be tried on two real devices
(both signed with your team in Xcode).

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
`CODE_SIGNING_ALLOWED=NO` StoreKit returns no products and those tests fail. The first test run after the
app's Info.plist changes can also fail them once (no products yet); run the tests again.

(Use `xcrun simctl list devices` to see which iPad simulators you have.)

## Notes

- To add or replace a sound, put the `.m4a` file in the repo's top-level `sounds/` folder with the same
  name. Both the web app and this app pick it up.
- The web app (PWA) is the main deliverable. This native app is optional.
