# Sounds to review / replace

**No synthesized stand-ins are currently in use.** All 11 sounds are real CC0 recordings (see CREDITS.md).
The synthesized versions in `js/audio.js` only play if a file fails to load.

**Crowd ambience:** one item is a synthesized stand-in, the **“D-Fence” chant**
(`sounds/ambience/defense-chant.m4a`, made by `scripts/make-chant.mjs` from macOS voices). For a more
realistic chant:
- Record it yourself at a game or practice (iPhone Voice Memos is fine), with a few people chanting
  "De-fense!" with two claps. Export about 10–15 s, then convert to mono AAC, for example
  `afconvert -f m4af -d aac -b 64000 -c 1 in.m4a sounds/ambience/defense-chant.m4a`. Keep the
  same file name.
- Or search https://freesound.org/search/?q=defense+chant and https://pixabay.com/sound-effects/search/defense%20chant/
  and check the license (CC0 or Pixabay license).

Things you may still want to do:

1. **Listen to each sound on the iPad** (settings panel → ▶). I picked the sounds by title, length and
   popularity and checked the license, but I couldn't listen to them. Swap any you don't like.
2. **Pixabay** was not used: it returned HTTP 403 to automated requests, so its license pages couldn't be
   checked without a browser.
3. **Full-quality originals**: the files come from Freesound's public previews, because the
   "Download" button for the original requires a free Freesound login. If you want higher quality, log in
   yourself, download the originals from the links in CREDITS.md and re-export them (mono, ≤ 3 s).

To replace a sound, keep the same file name in `sounds/`, or change the path in `js/audio.js` (`SOUNDS`)
and `service-worker.js` (`PRECACHE`). The unit tests check that both lists match.

Other candidates found with the CC0 search filter, in case you want alternatives (re-check the license on the page before using one):

| Sound | Alternative |
|---|---|
| Arena buzzer | https://freesound.org/people/hypocore/sounds/164089/ |
| Ship fog horn | https://freesound.org/people/qubodup/sounds/181949/ |
| Goat scream | https://freesound.org/people/saha213131/sounds/683259/ |
| Rubber duck | https://freesound.org/people/samplecat/sounds/11571/ |
| Slide whistle | https://freesound.org/people/WalliumVA/sounds/672965/ |
