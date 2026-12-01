# Sound credits

All 11 sounds are real recordings released under **CC0 1.0 (public domain)** on
[Freesound.org](https://freesound.org). The license was checked on each sound's own page.
CC0 does not require attribution; it is given here anyway as a courtesy.

Each file was taken from Freesound's public high-quality preview, then trimmed (leading/trailing
silence removed, ≤ 3 s except the sad trombone), mixed to mono, peak-normalized and encoded as
AAC-LC ~96 kbps `.m4a` (see DECISIONS.md).

Every sound also has a synthesized Web Audio / AVAudioEngine stand-in that is used automatically if the
file fails to load, so the clock is never silent at 0.0.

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
| Synthesized fallbacks | `js/audio.js`, `ios/…/SynthPlayer.swift` | — | this project | synthesized |
