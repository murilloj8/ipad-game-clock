// Crowd ambience for practice: a looping crowd "bed" plus randomly timed
// one-shot events (cheers, boos, sneakers, the D-Fence chant ...) so it
// never sounds like an obvious loop.

const A = (name) => `sounds/ambience/${name}.m4a`;

/**
 * Each scenario: one looping bed + event tracks. For each track, after an
 * event finishes the next one starts `every` [min, max] seconds later, using
 * a random file from `files`.
 */
export const AMBIENCE_SCENARIOS = [
  {
    id: 'excited',
    short: 'Excited',
    name: 'Excited crowd',
    description: 'Loud fans, cheers, whistles, applause',
    bed: { file: A('bed-excited'), gain: 0.85 },
    tracks: [
      { files: [A('cheer-1'), A('cheer-2'), A('cheer-3')], gain: 0.75, every: [5, 12] },
      { files: [A('whistle-wolf')], gain: 0.5, every: [9, 22] },
      { files: [A('applause')], gain: 0.55, every: [10, 25] },
      { files: [A('sneakers'), A('dribble')], gain: 0.3, every: [6, 14] },
    ],
  },
  {
    id: 'bored',
    short: 'Bored',
    name: 'Bored crowd',
    description: 'Quiet chatter, squeaks, the odd clap',
    bed: { file: A('bed-bored'), gain: 0.55 },
    tracks: [
      { files: [A('sneakers'), A('dribble')], gain: 0.35, every: [5, 12] },
      { files: [A('applause')], gain: 0.18, every: [30, 60] },
    ],
  },
  {
    id: 'defense',
    short: 'D-Fence',
    name: '“D-Fence” chant',
    description: 'Opposing fans chanting De-fense! with claps',
    bed: { file: A('bed-defense'), gain: 0.55 },
    tracks: [
      { files: [A('defense-chant')], gain: 0.9, every: [3, 9] },
      { files: [A('cheer-2'), A('cheer-3')], gain: 0.45, every: [15, 30] },
      { files: [A('sneakers')], gain: 0.3, every: [7, 15] },
    ],
  },
  {
    id: 'aggressive',
    short: 'Aggressive',
    name: 'Aggressive crowd',
    description: 'Booing, yelling at the refs, loud whistles',
    bed: { file: A('bed-aggressive'), gain: 0.85 },
    tracks: [
      { files: [A('boo-1'), A('boo-2'), A('boo-3')], gain: 0.75, every: [4, 10] },
      { files: [A('shout')], gain: 0.6, every: [7, 15] },
      { files: [A('whistle-wolf')], gain: 0.5, every: [10, 22] },
    ],
  },
];

export const AMBIENCE_IDS = AMBIENCE_SCENARIOS.map((s) => s.id);

/** Every ambience file used by any scenario (for precache checks). */
export function ambienceFiles() {
  const set = new Set();
  for (const s of AMBIENCE_SCENARIOS) {
    set.add(s.bed.file);
    for (const t of s.tracks) t.files.forEach((f) => set.add(f));
  }
  return [...set];
}

/** Random delay in ms within [min, max] seconds. Pure; rng injectable for tests. */
export function nextDelayMs([min, max], rng = Math.random) {
  return Math.round((min + (max - min) * rng()) * 1000);
}

const FADE = 0.8; // seconds
/** Mood previews in settings last at most this many seconds. */
export const AMBIENCE_PREVIEW_SECONDS = 5;

export class AmbienceEngine {
  /** @param {() => AudioContext|null} getContext shared context from AudioEngine */
  constructor(getContext) {
    this.getContext = getContext;
    this.buffers = new Map(); // file → AudioBuffer | null (failed)
    this.loading = new Map(); // file → Promise
    this.scenarioId = AMBIENCE_IDS[0];
    this.volume = 0.5;
    this.playing = false;
    this.session = null; // { gain, nodes:Set, timers:Set, id }
    this.previewSession = null; // same shape, for a settings preview
    this.output = null;
  }

  get scenario() {
    return AMBIENCE_SCENARIOS.find((s) => s.id === this.scenarioId) ?? AMBIENCE_SCENARIOS[0];
  }

  #ensureOutput(ctx) {
    if (!this.output || this.output.context !== ctx) {
      this.output = ctx.createGain();
      this.output.gain.value = this.volume * this.volume;
      this.output.connect(ctx.destination);
    }
    return this.output;
  }

  setVolume(v) {
    this.volume = Math.min(1, Math.max(0, v));
    const ctx = this.getContext();
    if (this.output && ctx) this.output.gain.setTargetAtTime(this.volume * this.volume, ctx.currentTime, 0.05);
  }

  /** Change scenario; crossfades if currently playing. */
  setScenario(id) {
    if (!AMBIENCE_IDS.includes(id) || id === this.scenarioId) return;
    this.scenarioId = id;
    if (this.playing) {
      this.#endSession();
      this.#startSession();
    }
  }

  start() {
    this.stopPreview();
    if (this.playing) return;
    this.playing = true;
    this.#startSession();
  }

  stop() {
    if (!this.playing) return;
    this.playing = false;
    this.#endSession();
  }

  get previewing() { return !!this.previewSession; }

  /**
   * Play a mood for up to 5 s: its crowd bed plus one typical event (a cheer, a boo…), fading out
   * at the end. Skipped while the live crowd plays, which already switches mood when picked.
   */
  preview(id) {
    const ctx = this.getContext();
    const sc = AMBIENCE_SCENARIOS.find((s) => s.id === id);
    if (!ctx || !sc || this.playing) return false;
    this.stopPreview();
    const t = ctx.currentTime;
    const end = t + AMBIENCE_PREVIEW_SECONDS;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(1, t + 0.3);
    gain.gain.setValueAtTime(1, end - 0.6);
    gain.gain.linearRampToValueAtTime(0, end);
    gain.connect(this.#ensureOutput(ctx));
    const session = { gain, nodes: new Set(), timers: new Set(), id };
    this.previewSession = session;
    const live = () => this.previewSession === session;
    const play = (buf, level, delay = 0, offset = 0) => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      g.gain.value = level;
      src.connect(g); g.connect(gain);
      src.start(ctx.currentTime + delay, offset);
      src.stop(end);
      session.nodes.add(src);
      return src;
    };
    this.#load(sc.bed.file).then((buf) => {
      if (!live()) return;
      const b = buf ?? murmurBuffer(ctx);
      const bed = play(b, sc.bed.gain, 0, Math.random() * Math.max(0, b.duration - AMBIENCE_PREVIEW_SECONDS));
      bed.loop = true;
    });
    const track = sc.tracks[0];
    const file = track.files[Math.floor(Math.random() * track.files.length)];
    this.#load(file).then((buf) => {
      if (!live() || !buf) return;
      // one typical event about 0.7 s in, under the same fade as the bed
      play(buf, track.gain, Math.max(0, t + 0.7 - ctx.currentTime));
    });
    const timer = setTimeout(() => { if (live()) this.stopPreview(); }, AMBIENCE_PREVIEW_SECONDS * 1000 + 100);
    session.timers.add(timer);
    return true;
  }

  stopPreview() {
    const session = this.previewSession;
    this.previewSession = null;
    if (!session) return;
    session.timers.forEach(clearTimeout);
    const ctx = this.getContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    session.gain.gain.cancelScheduledValues(t);
    session.gain.gain.setValueAtTime(session.gain.gain.value, t);
    session.gain.gain.linearRampToValueAtTime(0, t + 0.15);
    for (const n of session.nodes) { try { n.stop(t + 0.2); } catch { /* already stopped */ } }
    setTimeout(() => session.gain.disconnect(), 400);
  }

  /** Temporarily lower the crowd (e.g. so the buzzer cuts through). */
  duck(seconds = 2.5, level = 0.3) {
    const ctx = this.getContext();
    const g = this.session?.gain;
    if (!ctx || !g) return;
    const t = ctx.currentTime;
    g.gain.cancelScheduledValues(t);
    g.gain.setTargetAtTime(level, t, 0.05);
    g.gain.setTargetAtTime(1, t + seconds, 0.6);
  }

  async #load(file) {
    if (this.buffers.has(file)) return this.buffers.get(file);
    if (!this.loading.has(file)) {
      this.loading.set(file, (async () => {
        const ctx = this.getContext();
        try {
          const res = await fetch(file);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = await res.arrayBuffer();
          const buf = await new Promise((resolve, reject) => {
            const p = ctx.decodeAudioData(data, resolve, reject);
            if (p && p.then) p.then(resolve, reject);
          });
          this.buffers.set(file, buf);
        } catch (err) {
          console.warn(`Ambience file ${file} failed, using fallback`, err);
          this.buffers.set(file, null);
        }
        return this.buffers.get(file);
      })());
    }
    return this.loading.get(file);
  }

  #startSession() {
    const ctx = this.getContext();
    if (!ctx) return;
    const out = this.#ensureOutput(ctx);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(1, ctx.currentTime + FADE);
    gain.connect(out);
    const session = { gain, nodes: new Set(), timers: new Set(), id: this.scenarioId };
    this.session = session;
    const sc = this.scenario;

    // Bed: loop the recording, or a synthesized murmur if it can't load.
    this.#load(sc.bed.file).then((buf) => {
      if (this.session !== session) return;
      const src = ctx.createBufferSource();
      src.buffer = buf ?? murmurBuffer(ctx);
      src.loop = true;
      const g = ctx.createGain();
      g.gain.value = sc.bed.gain;
      src.connect(g); g.connect(gain);
      // random start offset so repeated starts don't sound identical
      src.start(ctx.currentTime, Math.random() * src.buffer.duration);
      session.nodes.add(src);
    });

    // Event tracks: preload, then schedule with random gaps.
    for (const track of sc.tracks) {
      track.files.forEach((f) => this.#load(f));
      const schedule = (delay) => {
        const id = setTimeout(async () => {
          session.timers.delete(id);
          if (this.session !== session) return;
          const file = track.files[Math.floor(Math.random() * track.files.length)];
          const buf = await this.#load(file);
          if (this.session !== session) return;
          let duration = 1;
          if (buf) {
            const src = ctx.createBufferSource();
            src.buffer = buf;
            src.playbackRate.value = 0.96 + Math.random() * 0.08; // subtle variation
            const g = ctx.createGain();
            g.gain.value = track.gain * (0.75 + Math.random() * 0.25);
            src.connect(g); g.connect(gain);
            src.start();
            session.nodes.add(src);
            src.onended = () => session.nodes.delete(src);
            duration = buf.duration / src.playbackRate.value;
          }
          schedule(duration * 1000 + nextDelayMs(track.every));
        }, delay);
        session.timers.add(id);
      };
      schedule(nextDelayMs([track.every[0] * 0.3, track.every[1] * 0.6]));
    }
  }

  #endSession() {
    const session = this.session;
    this.session = null;
    if (!session) return;
    session.timers.forEach(clearTimeout);
    const ctx = this.getContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    session.gain.gain.cancelScheduledValues(t);
    session.gain.gain.setValueAtTime(session.gain.gain.value, t);
    session.gain.gain.linearRampToValueAtTime(0, t + FADE);
    for (const n of session.nodes) { try { n.stop(t + FADE + 0.05); } catch { /* already stopped */ } }
    setTimeout(() => session.gain.disconnect(), (FADE + 0.2) * 1000);
  }
}

/** Synthesized crowd murmur (filtered, slowly modulated noise), 8 s loop. */
function murmurBuffer(ctx) {
  const sr = ctx.sampleRate, n = sr * 8, xf = sr;
  const tmp = new Float32Array(n + xf);
  let b0 = 0, b1 = 0, lp = 0;
  for (let i = 0; i < tmp.length; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; // pinkish
    lp += 0.08 * (b0 + b1 - lp);
    const t = i / sr;
    // 0.25 Hz and 0.625 Hz both complete whole cycles in 8 s, so the swell loops cleanly
    const mod = 0.6 + 0.25 * Math.sin(2 * Math.PI * 0.25 * t) + 0.15 * Math.sin(2 * Math.PI * 0.625 * t);
    tmp[i] = lp * mod * 0.9;
  }
  const buf = ctx.createBuffer(1, n, sr);
  const d = buf.getChannelData(0);
  // Blend the extra tail into the head, so sample n-1 flows into sample 0.
  for (let i = 0; i < n; i++) {
    if (i < xf) { const a = i / xf; d[i] = tmp[i] * a + tmp[n + i] * (1 - a); } else d[i] = tmp[i];
  }
  return buf;
}
