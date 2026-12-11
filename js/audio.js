// Audio engine: Web Audio playback of decoded sound files, with synthesized
// stand-ins for every sound so the clock is never silent at 0.0.

export const SOUNDS = [
  { id: 'buzzer', name: 'Arena buzzer', file: 'sounds/buzzer.m4a' },
  { id: 'airhorn', name: 'Air horn', file: 'sounds/airhorn.m4a' },
  { id: 'whistle', name: 'Referee whistle', file: 'sounds/whistle.m4a' },
  { id: 'foghorn', name: 'Ship fog horn', file: 'sounds/foghorn.m4a' },
  { id: 'trombone', name: 'Sad trombone', file: 'sounds/trombone.m4a' },
  { id: 'boing', name: 'Cartoon boing', file: 'sounds/boing.m4a' },
  { id: 'clownhorn', name: 'Clown horn', file: 'sounds/clownhorn.m4a' },
  { id: 'duck', name: 'Rubber duck squeak', file: 'sounds/duck.m4a' },
  { id: 'rooster', name: 'Rooster crow', file: 'sounds/rooster.m4a' },
  { id: 'goat', name: 'Goat scream', file: 'sounds/goat.m4a' },
  { id: 'slidewhistle', name: 'Slide whistle', file: 'sounds/slidewhistle.m4a' },
];

export const SOUND_IDS = SOUNDS.map((s) => s.id);

const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;

/** Previews in settings stop after this many seconds (with a short fade). */
export const PREVIEW_SECONDS = 5;

export class AudioEngine {
  constructor(sounds = SOUNDS) {
    this.sounds = sounds;
    this.ctx = null;
    this.master = null;
    this.buffers = new Map();
    this.failed = new Set();
    this.volume = 0.9;
    this.loading = null;
    this.current = [];
  }

  /** Call from a user gesture (first tap). Safe to call repeatedly. */
  unlock() {
    try {
      // Let the buzzer play even with the iPad's silent switch on.
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
    } catch { /* unsupported */ }
    if (!Ctx) return;
    if (!this.ctx) {
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.#gain();
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    // A one-sample silent buffer fully unlocks iOS audio output.
    try {
      const b = this.ctx.createBuffer(1, 1, 22050);
      const s = this.ctx.createBufferSource();
      s.buffer = b; s.connect(this.ctx.destination); s.start(0);
    } catch { /* ignore */ }
    if (!this.loading) this.loading = this.loadAll();
  }

  async loadAll() {
    await Promise.all(this.sounds.map(async (s) => {
      if (!s.file) return;
      try {
        const res = await fetch(s.file);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.arrayBuffer();
        const buf = await new Promise((resolve, reject) => {
          const p = this.ctx.decodeAudioData(data, resolve, reject);
          if (p && p.then) p.then(resolve, reject);
        });
        this.buffers.set(s.id, buf);
      } catch (err) {
        this.failed.add(s.id);
        console.warn(`Sound "${s.id}" failed to load, using synthesized fallback`, err);
      }
    }));
  }

  /** The user's recorded buzzer (encoded audio), or null to forget it. */
  async setRecording(data, id = 'recording') {
    this.buffers.get(id) && this.stopAll();
    this.buffers.delete(id);
    if (!data || !this.ctx) return false;
    try {
      const buf = await new Promise((resolve, reject) => {
        const p = this.ctx.decodeAudioData(data.slice(0), resolve, reject);
        if (p && p.then) p.then(resolve, reject);
      });
      this.buffers.set(id, buf);
      return true;
    } catch (err) {
      console.warn('The recorded buzzer could not be decoded', err);
      return false;
    }
  }

  setVolume(v) {
    this.volume = Math.min(1, Math.max(0, v));
    if (this.master) this.master.gain.setTargetAtTime(this.#gain(), this.ctx.currentTime, 0.01);
  }

  #gain() { return this.volume * this.volume; } // perceptual curve

  stopAll() {
    for (const n of this.current) { try { n.stop(); } catch { /* already stopped */ } }
    this.current = [];
  }

  /** Play a sound by id. Falls back to synthesis if the file is unavailable. */
  play(id) {
    return this.#play(id, null);
  }

  /** A settings preview: the sound, cut to at most PREVIEW_SECONDS with a short fade. */
  preview(id) {
    return this.#play(id, PREVIEW_SECONDS);
  }

  #play(id, maxSeconds) {
    if (!this.ctx) this.unlock();
    if (!this.ctx) return 'none';
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    this.stopAll();
    const t0 = this.ctx.currentTime + 0.01;
    let out = this.master;
    if (maxSeconds) {
      out = this.ctx.createGain();
      const fade = 0.4;
      out.gain.setValueAtTime(1, t0 + maxSeconds - fade);
      out.gain.linearRampToValueAtTime(0, t0 + maxSeconds);
      out.connect(this.master);
    }
    let kind;
    const buf = this.buffers.get(id);
    if (buf) {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.connect(out);
      src.start(t0);
      this.current.push(src);
      kind = 'file';
    } else {
      const synth = SYNTHS[id] ?? SYNTHS.buzzer;
      this.current.push(...synth(this.ctx, out, t0));
      kind = 'synth';
    }
    if (maxSeconds) {
      for (const n of this.current) { try { n.stop(t0 + maxSeconds); } catch { /* already scheduled */ } }
    }
    return kind;
  }
}

// ---------------------------------------------------------------------------
// Synthesizers. Each returns the scheduled source nodes so they can be stopped.

function env(ctx, out, t0, { a = 0.01, hold, r = 0.08, peak = 1 }) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(peak, t0 + a);
  g.gain.setValueAtTime(peak, t0 + a + hold);
  g.gain.linearRampToValueAtTime(0, t0 + a + hold + r);
  g.connect(out);
  return g;
}

function osc(ctx, type, freq, dest, t0, t1, detune = 0) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  o.detune.value = detune;
  o.connect(dest);
  o.start(t0); o.stop(t1);
  return o;
}

function lowpass(ctx, freq, dest, q = 0.7) {
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass'; f.frequency.value = freq; f.Q.value = q; f.connect(dest);
  return f;
}

function bandpass(ctx, freq, dest, q = 1) {
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; f.connect(dest);
  return f;
}

function vibrato(ctx, param, rate, depth, t0, t1) {
  const l = ctx.createOscillator();
  const g = ctx.createGain();
  l.frequency.value = rate; g.gain.value = depth;
  l.connect(g); g.connect(param);
  l.start(t0); l.stop(t1);
  return l;
}

function noise(ctx, dest, t0, t1) {
  const len = Math.ceil(ctx.sampleRate * (t1 - t0));
  const b = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const s = ctx.createBufferSource();
  s.buffer = b; s.connect(dest); s.start(t0); s.stop(t1);
  return s;
}

export const SYNTHS = {
  // Harsh arena horn: detuned square + saw stack, ~1.6 s.
  buzzer(ctx, out, t) {
    const e = env(ctx, out, t, { a: 0.01, hold: 1.5, r: 0.06, peak: 0.5 });
    const f = lowpass(ctx, 2600, e);
    return [
      osc(ctx, 'square', 220, f, t, t + 1.6),
      osc(ctx, 'sawtooth', 223, f, t, t + 1.6),
      osc(ctx, 'sawtooth', 110, f, t, t + 1.6, 8),
    ];
  },
  airhorn(ctx, out, t) {
    const nodes = [];
    [[0, 0.25], [0.35, 1.2]].forEach(([s, d]) => {
      const e = env(ctx, out, t + s, { a: 0.02, hold: d, r: 0.1, peak: 0.35 });
      const f = lowpass(ctx, 3200, e);
      for (const det of [-12, 0, 9]) nodes.push(osc(ctx, 'sawtooth', 466, f, t + s, t + s + d + 0.15, det));
      nodes.push(osc(ctx, 'sawtooth', 370, f, t + s, t + s + d + 0.15));
    });
    return nodes;
  },
  whistle(ctx, out, t) {
    const nodes = [];
    [[0, 0.35], [0.5, 0.9]].forEach(([s, d]) => {
      const e = env(ctx, out, t + s, { a: 0.01, hold: d, r: 0.04, peak: 0.35 });
      const o = osc(ctx, 'sine', 2900, e, t + s, t + s + d + 0.05);
      nodes.push(o, vibrato(ctx, o.frequency, 28, 180, t + s, t + s + d + 0.05));
      const ng = ctx.createGain(); ng.gain.value = 0.08; ng.connect(e);
      nodes.push(noise(ctx, bandpass(ctx, 2900, ng, 8), t + s, t + s + d));
    });
    return nodes;
  },
  foghorn(ctx, out, t) {
    const e = env(ctx, out, t, { a: 0.35, hold: 2.0, r: 0.5, peak: 0.7 });
    const f = lowpass(ctx, 500, e, 2);
    return [
      osc(ctx, 'sawtooth', 73, f, t, t + 2.9),
      osc(ctx, 'sawtooth', 73.6, f, t, t + 2.9),
      osc(ctx, 'square', 146, f, t, t + 2.9),
    ];
  },
  trombone(ctx, out, t) {
    const nodes = [];
    const notes = [[233, 0, 0.35], [220, 0.42, 0.35], [208, 0.84, 0.35], [196, 1.26, 1.3]];
    for (const [hz, s, d] of notes) {
      const e = env(ctx, out, t + s, { a: 0.04, hold: d, r: 0.12, peak: 0.45 });
      const f = lowpass(ctx, 1200, e, 3);
      const o = osc(ctx, 'sawtooth', hz, f, t + s, t + s + d + 0.15);
      nodes.push(o);
      if (d > 1) nodes.push(vibrato(ctx, o.frequency, 5.5, 6, t + s + 0.2, t + s + d + 0.15));
      f.frequency.setValueAtTime(500, t + s);
      f.frequency.linearRampToValueAtTime(1400, t + s + 0.12);
    }
    return nodes;
  },
  boing(ctx, out, t) {
    const e = env(ctx, out, t, { a: 0.005, hold: 0.05, r: 0.9, peak: 0.6 });
    const o = osc(ctx, 'sine', 90, e, t, t + 1.0);
    o.frequency.exponentialRampToValueAtTime(420, t + 0.12);
    o.frequency.exponentialRampToValueAtTime(260, t + 1.0);
    const l = ctx.createOscillator(); const lg = ctx.createGain();
    l.frequency.value = 14; lg.gain.setValueAtTime(70, t); lg.gain.exponentialRampToValueAtTime(1, t + 1.0);
    l.connect(lg); lg.connect(o.frequency); l.start(t); l.stop(t + 1.0);
    return [o, l];
  },
  clownhorn(ctx, out, t) {
    const nodes = [];
    for (const s of [0, 0.32]) {
      const e = env(ctx, out, t + s, { a: 0.01, hold: 0.18, r: 0.05, peak: 0.5 });
      const f = bandpass(ctx, 1100, e, 1.2);
      const o = osc(ctx, 'square', 400, f, t + s, t + s + 0.25);
      o.frequency.linearRampToValueAtTime(360, t + s + 0.22);
      nodes.push(o, osc(ctx, 'sawtooth', 404, f, t + s, t + s + 0.25));
    }
    return nodes;
  },
  duck(ctx, out, t) {
    const nodes = [];
    for (const s of [0, 0.28]) {
      const e = env(ctx, out, t + s, { a: 0.01, hold: 0.12, r: 0.04, peak: 0.4 });
      const f = bandpass(ctx, 1800, e, 2);
      const o = osc(ctx, 'triangle', 1100, f, t + s, t + s + 0.18);
      o.frequency.linearRampToValueAtTime(1900, t + s + 0.05);
      o.frequency.linearRampToValueAtTime(1300, t + s + 0.17);
      nodes.push(o);
    }
    return nodes;
  },
  rooster(ctx, out, t) {
    const e = env(ctx, out, t, { a: 0.03, hold: 1.5, r: 0.2, peak: 0.4 });
    const f = bandpass(ctx, 1400, e, 1.5);
    const o = osc(ctx, 'sawtooth', 520, f, t, t + 1.75);
    const p = o.frequency;
    p.linearRampToValueAtTime(700, t + 0.12); p.setValueAtTime(620, t + 0.2);
    p.linearRampToValueAtTime(880, t + 0.35); p.linearRampToValueAtTime(840, t + 1.1);
    p.linearRampToValueAtTime(520, t + 1.7);
    return [o, vibrato(ctx, p, 9, 25, t, t + 1.75)];
  },
  goat(ctx, out, t) {
    const e = env(ctx, out, t, { a: 0.03, hold: 1.1, r: 0.15, peak: 0.45 });
    const f = bandpass(ctx, 1500, e, 1.8);
    const o = osc(ctx, 'sawtooth', 480, f, t, t + 1.3);
    o.frequency.linearRampToValueAtTime(620, t + 0.4);
    o.frequency.linearRampToValueAtTime(430, t + 1.25);
    const ng = ctx.createGain(); ng.gain.value = 0.15; ng.connect(f);
    return [o, vibrato(ctx, o.frequency, 7.5, 45, t, t + 1.3), noise(ctx, ng, t, t + 1.25)];
  },
  slidewhistle(ctx, out, t) {
    const e = env(ctx, out, t, { a: 0.03, hold: 1.25, r: 0.08, peak: 0.4 });
    const o = osc(ctx, 'sine', 420, e, t, t + 1.4);
    o.frequency.exponentialRampToValueAtTime(1700, t + 0.7);
    o.frequency.exponentialRampToValueAtTime(480, t + 1.3);
    return [o, vibrato(ctx, o.frequency, 6, 8, t, t + 1.4)];
  },
};
