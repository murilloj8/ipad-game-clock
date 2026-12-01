// Builds the "D-Fence" chant (sounds/ambience/defense-chant.m4a) on macOS.
//
// No CC0 recording of a youth "De-fense!" chant exists on Freesound, so this
// synthesizes one: 9 built-in macOS voices say "Dee!" and "Fense!", each is
// pitched up 8–22 % (younger voices), placed on a beat grid with human timing
// jitter, and mixed with synthesized group claps and a short gym echo.
//
// Usage (macOS only, needs `say` and `afconvert`):
//   node scripts/make-chant.mjs
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const VOICES = ['Samantha', 'Flo (English (US))', 'Sandy (English (US))', 'Shelley (English (US))',
  'Karen', 'Moira', 'Tessa', 'Tara', 'Kathy'];
const SR = 44100;
const BEAT = 0.55; // seconds per beat (~109 bpm)
const BARS = 6; // DE · FENSE · clap · clap, repeated
const OUT = 'sounds/ambience/defense-chant.m4a';

let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function readWav(file) {
  const b = readFileSync(file);
  let p = 12, data;
  while (p < b.length - 8) {
    const id = b.toString('ascii', p, p + 4), len = b.readUInt32LE(p + 4);
    if (id === 'data') { data = b.subarray(p + 8, p + 8 + len); break; }
    p += 8 + len + (len & 1);
  }
  const out = new Float32Array(data.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = data.readInt16LE(i * 2) / 32768;
  return out;
}

function writeWav(file, samples) {
  const o = Buffer.alloc(44 + samples.length * 2);
  o.write('RIFF', 0); o.writeUInt32LE(36 + samples.length * 2, 4); o.write('WAVE', 8); o.write('fmt ', 12);
  o.writeUInt32LE(16, 16); o.writeUInt16LE(1, 20); o.writeUInt16LE(1, 22); o.writeUInt32LE(SR, 24);
  o.writeUInt32LE(SR * 2, 28); o.writeUInt16LE(2, 32); o.writeUInt16LE(16, 34); o.write('data', 36);
  o.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) o.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  writeFileSync(file, o);
}

function trimSilence(x) {
  let peak = 0; for (const v of x) peak = Math.max(peak, Math.abs(v));
  let s = 0; while (s < x.length && Math.abs(x[s]) < peak * 0.04) s++;
  let e = x.length; while (e > s && Math.abs(x[e - 1]) < peak * 0.02) e--;
  return x.slice(Math.max(0, s - 40), e);
}

/** Resample by factor (>1 = higher pitch, shorter). Linear interpolation. */
function repitch(x, f) {
  const n = Math.floor(x.length / f), y = new Float32Array(n);
  for (let i = 0; i < n; i++) { const t = i * f, k = Math.floor(t), a = t - k; y[i] = (x[k] ?? 0) * (1 - a) + (x[k + 1] ?? 0) * a; }
  return y;
}

function addAt(dst, src, start, gain) {
  const o = Math.round(start * SR);
  for (let i = 0; i < src.length && o + i < dst.length; i++) if (o + i >= 0) dst[o + i] += src[i] * gain;
}

/** One hand clap: bandpassed noise burst with a fast decay. */
function clap() {
  const n = Math.round(SR * 0.09), y = new Float32Array(n);
  let lp = 0, prev = 0;
  for (let i = 0; i < n; i++) {
    const w = rand() * 2 - 1;
    lp += 0.35 * (w - lp); // crude lowpass
    const hp = lp - prev; prev = lp; // crude highpass → band
    y[i] = hp * 3 * Math.exp(-i / (SR * 0.018));
  }
  return y;
}

const work = mkdtempSync(join(tmpdir(), 'chant-'));
try {
  const syll = { dee: [], fense: [] };
  VOICES.forEach((voice, i) => {
    for (const [key, word] of [['dee', 'Dee!'], ['fense', 'Fense!']]) {
      const aiff = join(work, `${key}${i}.aiff`), wav = join(work, `${key}${i}.wav`);
      execFileSync('say', ['-v', voice, '-r', '170', '-o', aiff, word]);
      execFileSync('afconvert', ['-f', 'WAVE', '-d', `LEI16@${SR}`, '-c', '1', aiff, wav]);
      syll[key].push(trimSilence(readWav(wav)));
    }
  });

  const total = BARS * 4 * BEAT + 1.0;
  const mix = new Float32Array(Math.round(total * SR));
  for (let bar = 0; bar < BARS; bar++) {
    const t0 = 0.05 + bar * 4 * BEAT;
    VOICES.forEach((_, v) => {
      const pitch = 1.08 + (v / (VOICES.length - 1)) * 0.14 + (rand() - 0.5) * 0.02;
      const g = 0.55 + rand() * 0.3;
      addAt(mix, repitch(syll.dee[v], pitch), t0 + (rand() - 0.5) * 0.06, g);
      addAt(mix, repitch(syll.fense[v], pitch), t0 + BEAT + (rand() - 0.5) * 0.06, g * 1.1); // FENSE louder
    });
    for (const beat of [2, 3]) {
      for (let c = 0; c < 14; c++) addAt(mix, clap(), t0 + beat * BEAT + (rand() - 0.5) * 0.05, 0.35 + rand() * 0.3);
    }
  }
  // short gym slap-back echo
  const out = Float32Array.from(mix);
  for (const [d, g] of [[0.083, 0.28], [0.157, 0.18], [0.241, 0.1]]) addAt(out, mix, d, g);
  let peak = 0; for (const v of out) peak = Math.max(peak, Math.abs(v));
  for (let i = 0; i < out.length; i++) out[i] *= 0.89 / peak;
  const fade = Math.round(SR * 0.3);
  for (let i = 0; i < fade; i++) out[out.length - 1 - i] *= i / fade;

  const wavOut = join(work, 'chant.wav');
  writeWav(wavOut, out);
  execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '64000', '-c', '1', wavOut, OUT]);
  console.log(`${OUT}: ${(out.length / SR).toFixed(1)} s`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
