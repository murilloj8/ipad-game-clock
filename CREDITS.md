# Sound credits

All 11 sounds are real recordings released under **CC0 1.0 (public domain)** on
[Freesound.org](https://freesound.org). The license was checked on each sound's own page.
CC0 does not require attribution; it is given here anyway as a courtesy.

Each file was taken from Freesound's public high-quality preview, then trimmed (leading/trailing
silence removed, ≤ 3 s except the sad trombone), mixed to mono, peak-normalized and encoded as
AAC-LC ~96 kbps `.m4a` (see DECISIONS.md).

If a file fails to load, a synthesized stand-in plays instead, so the clock is never silent at 0.0: the web app
has one for every sound (Web Audio), the iOS app a single synthesized arena buzzer (AVAudioEngine).

| Sound | File | Source | Author | License |
|---|---|---|---|---|
| Arena buzzer (default) | `sounds/buzzer.m4a` | https://freesound.org/people/Na%C3%AFma/sounds/510026/ | Naïma | CC0 1.0 |
| Air horn | `sounds/airhorn.m4a` | https://freesound.org/people/jacksonacademyashmore/sounds/414208/ | jacksonacademyashmore | CC0 1.0 |
| Referee whistle | `sounds/whistle.m4a` | https://freesound.org/people/SpliceSound/sounds/218318/ | SpliceSound | CC0 1.0 |
| Ship fog horn | `sounds/foghorn.m4a` | https://freesound.org/people/SamsterBirdies/sounds/437687/ | SamsterBirdies | CC0 1.0 |
| Sad trombone | `sounds/trombone.m4a` | https://freesound.org/people/kirbydx/sounds/175409/ | kirbydx | CC0 1.0 |
| Cartoon boing | `sounds/boing.m4a` | https://freesound.org/people/magnuswaker/sounds/540790/ | magnuswaker | CC0 1.0 |
| Clown horn | `sounds/clownhorn.m4a` | https://freesound.org/people/inplay/sounds/251611/ | inplay | CC0 1.0 |
| Rubber duck squeak | `sounds/duck.m4a` | https://freesound.org/people/Slothfully_So/sounds/685067/ | Slothfully_So | CC0 1.0 |
| Rooster crow | `sounds/rooster.m4a` | https://freesound.org/people/BenjaminNelan/sounds/435508/ | BenjaminNelan | CC0 1.0 |
| Goat scream | `sounds/goat.m4a` | https://freesound.org/people/Kinoton/sounds/581240/ | Kinoton | CC0 1.0 |
| Slide whistle | `sounds/slidewhistle.m4a` | https://freesound.org/people/martian/sounds/403002/ | martian | CC0 1.0 |
| Synthesized fallbacks | `js/audio.js` (all 11), `ios/GameClock/AudioEngine.swift` (arena buzzer only) | — | this project | synthesized |

## Crowd ambience

Recordings: CC0 1.0 on Freesound (license checked on each sound's page), from the public preview.
Loops are 24 s cuts with a 1.5 s crossfade so they repeat seamlessly; one-shots have short fades. All are
mono AAC ~64 kbps, loudness-matched. The segment used is shown after each link.

| Sound | File | Source (segment) | Author | License |
|---|---|---|---|---|
| Excited crowd bed (24 s loop) | `sounds/ambience/bed-excited.m4a` | https://freesound.org/people/phillyfan972/sounds/412160/ (0–24 s) | phillyfan972 | CC0 1.0 |
| Bored crowd bed (24 s loop) | `sounds/ambience/bed-bored.m4a` | https://freesound.org/people/kyles/sounds/450499/ (4–28 s) | kyles | CC0 1.0 |
| D-Fence crowd bed (24 s loop) | `sounds/ambience/bed-defense.m4a` | https://freesound.org/people/phillyfan972/sounds/412161/ (0–24 s) | phillyfan972 | CC0 1.0 |
| Aggressive crowd bed (24 s loop) | `sounds/ambience/bed-aggressive.m4a` | https://freesound.org/people/BeeProductive/sounds/395583/ (0–24 s) | BeeProductive | CC0 1.0 |
| Cheer 1 | `sounds/ambience/cheer-1.m4a` | https://freesound.org/people/FoolBoyMedia/sounds/397434/ (0–5 s) | FoolBoyMedia | CC0 1.0 |
| Cheer 2 | `sounds/ambience/cheer-2.m4a` | https://freesound.org/people/AlaskaRobotics/sounds/221567/ (0–4.5 s) | AlaskaRobotics | CC0 1.0 |
| Cheer 3 | `sounds/ambience/cheer-3.m4a` | https://freesound.org/people/SoundsExciting/sounds/365132/ (0–4 s) | SoundsExciting | CC0 1.0 |
| Wolf whistle | `sounds/ambience/whistle-wolf.m4a` | https://freesound.org/people/fauxpress/sounds/42197/ (full) | fauxpress | CC0 1.0 |
| Applause in gym | `sounds/ambience/applause.m4a` | https://freesound.org/people/bvaudio/sounds/738152/ (1.5–6.5 s) | bvaudio | CC0 1.0 |
| Sneaker squeaks | `sounds/ambience/sneakers.m4a` | https://freesound.org/people/shakaharu/sounds/88502/ (2–7 s) | shakaharu | CC0 1.0 |
| Dribbling | `sounds/ambience/dribble.m4a` | https://freesound.org/people/OBXJohn/sounds/262507/ (30–35 s) | OBXJohn | CC0 1.0 |
| Boo 1 | `sounds/ambience/boo-1.m4a` | https://freesound.org/people/HowardV/sounds/264378/ (0–5 s) | HowardV | CC0 1.0 |
| Boo 2 | `sounds/ambience/boo-2.m4a` | https://freesound.org/people/deleted_user_2104797/sounds/324893/ (0–3.5 s) | (deleted user) | CC0 1.0 |
| Boo 3 | `sounds/ambience/boo-3.m4a` | https://freesound.org/people/mrrap4food/sounds/619047/ (0–5 s) | mrrap4food | CC0 1.0 |
| Crowd shouting | `sounds/ambience/shout.m4a` | https://freesound.org/people/DickBlox/sounds/101871/ (0–5 s) | DickBlox | CC0 1.0 |
| “D-Fence” chant | `sounds/ambience/defense-chant.m4a` | — | this project | synthesized (see below) |
| Crowd murmur fallback | `js/ambience.js` | — | this project | synthesized |

**The D-Fence chant is synthesized**, because no CC0 recording of a youth "De-fense!" chant was available.
`scripts/make-chant.mjs` makes it on macOS: 9 built-in macOS voices (Samantha, Flo, Sandy, Shelley,
Karen, Moira, Tessa, Tara, Kathy) say "Dee!" / "Fense!", pitched up 8–22 % and layered on a beat with
synthesized group claps. The voices come with macOS; Apple's license allows personal, non-commercial use
of their output. Replace it with a real recording if you plan any commercial use (see SOUNDS_TODO.md).
The iOS app never ships this file: a build phase strips it, and the app's D-Fence mood uses your own
recording (`ios/GameClock/chant-recording.m4a`) once you add it.
