# iPad Game Clock

A full-screen basketball game clock for iPad. It works offline as an installable web app (PWA), and
there's a native SwiftUI version for iPad and iPhone in [`ios/`](ios/README.md).

**Live app:** https://murilloj8.github.io/ipad-game-clock/ · **Repo:** https://github.com/murilloj8/ipad-game-clock

![Idle clock](docs/screenshots/1-idle.png)

## Features

- Huge seven-segment digits on a black (or chosen) background, in landscape or portrait
- `MM:SS`, switching to `SS.t` tenths in the final minute (59.9 … 0.0), up to 59:59 (under an hour)
- **Tap anywhere** to start/stop. **Hold 1 s** to reset (a single tap never resets)
- Dim icon-only **play/pause** and **reset** buttons side by side in the bottom-right corner, blending
  into the background; reset works once the clock is paused
- **Period digit** under the time, like a gym scoreboard: 1–4 periods (4 quarters by default). Tap it for
  the next period; resetting after the buzzer moves to the next period automatically
- Gear button (top-right) opens settings with three tabs:
  - **Game**: play/pause and reset icons, number of periods, 8/10/12/20 min presets plus your last custom time, and minute/second
    pickers that apply as soon as you choose (no Set button). The time is locked while the clock runs
  - **Sound**: buzzer (11 sounds in one dropdown, with a preview of up to 5 seconds, and volume) and
    crowd noise (picking a crowd plays a 5-second sample). **Record your own buzzer** (up to 5 s, kept
    on the device)
  - **Display**: digit color and background color (6 presets + custom each). A color the same as, or too
    close to, the other is refused with a warning (WCAG contrast below 3:1)
- Buzzer plays once at 0.0 and the digits flash. If a sound file can't load, a synthesized buzzer plays
  instead
- Accurate timing: remaining = end time − `performance.now()`, so pausing never loses or gains time
- **Crowd ambience** to simulate game pressure, with an on/off switch and its own volume: *Excited
  crowd*, *Bored crowd*, *“D-Fence” chant* (opposing fans chanting De-fense! with claps) and
  *Aggressive crowd* (booing, yelling). Each is a looping crowd bed plus randomly timed cheers, boos,
  whistles and sneaker squeaks, so it doesn't sound like a loop. It plays only while the clock runs
  (fading out in under a second when it stops) and ducks when the buzzer sounds
- Keeps the screen on while a game is running or paused (wake lock plus a keep-awake video on iPad),
  and works fully offline after the first visit
- Settings are saved on the device

## Install on iPad

1. Open the live URL above in **Safari**.
2. Tap **Share** (□↑).
3. Tap **Add to Home Screen**, then launch *Game Clock* from the Home Screen.

Open it once while online. After that it works without Wi-Fi.

## If the screen still turns off

Open settings: the line at the bottom says whether the screen is being kept on. If it shows a yellow
warning, tap the clock once (iPad may need a tap to restart keeping it on). To be completely sure, set
iPad **Settings → Display & Brightness → Auto-Lock → Never** during games and turn Low Power Mode off.
The cause and the fix are explained in [DECISIONS.md](DECISIONS.md#screen-turning-off-during-a-game-).

## Development

No build step: it's plain HTML, CSS and ES modules.

```bash
npm ci
npx playwright install webkit
npm start                 # http://127.0.0.1:4173/
npm test                  # Vitest unit tests (timer, precache, settings)
npm run test:e2e          # Playwright WebKit, iPad landscape 1180×820
npm run screenshots       # refresh docs/screenshots/
BASE_URL=https://murilloj8.github.io/ipad-game-clock/ npm run test:e2e   # test the live site
npm run icons             # regenerate icons/
npm run keepawake         # regenerate the keep-awake video (macOS)
```

| Path | Purpose |
|---|---|
| `js/timer.js` | Pure countdown logic (no DOM) |
| `js/segments.js` | Seven-segment SVG renderer |
| `js/audio.js` | Web Audio playback, sound list, synthesized fallbacks |
| `js/ambience.js` | Crowd ambience scenarios, looping beds + randomly scheduled events |
| `js/keepawake.js` | Keeps the display on: wake lock + keep-awake video |
| `js/settings.js` | localStorage settings with validation |
| `js/app.js` | UI wiring, gestures, service worker registration |
| `service-worker.js` | Offline cache (versioned per deploy) |
| `privacy.html`, `support.html`, `info.css` | Privacy policy and support pages (App Store URLs) |
| `sounds/` | 11 CC0 buzzer sounds, see [CREDITS.md](CREDITS.md) |
| `sounds/ambience/` | Crowd beds, one-shots and the D-Fence chant (`scripts/make-chant.mjs`) |

Pushing to `main` runs the unit and WebKit tests, then deploys to GitHub Pages (only if the tests pass).

See also [DECISIONS.md](DECISIONS.md) and [SOUNDS_TODO.md](SOUNDS_TODO.md).

## License

Code: MIT. Sounds: CC0 (see [CREDITS.md](CREDITS.md)).
