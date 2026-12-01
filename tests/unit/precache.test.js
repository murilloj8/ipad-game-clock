import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { SOUNDS } from '../../js/audio.js';
import { validate, DEFAULTS } from '../../js/settings.js';

const sw = readFileSync(new URL('../../service-worker.js', import.meta.url), 'utf8');
const list = JSON.parse(sw.match(/const PRECACHE = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"').replace(/,\s*]/, ']'));

describe('service worker precache', () => {
  it('lists every app file, icon and sound', () => {
    const dirs = ['js', 'css', 'icons', 'sounds'];
    for (const d of dirs) {
      for (const f of readdirSync(new URL(`../../${d}/`, import.meta.url))) {
        if (f.startsWith('.')) continue;
        expect(list, `${d}/${f}`).toContain(`${d}/${f}`);
      }
    }
    for (const f of ['./', 'index.html', 'manifest.webmanifest']) expect(list).toContain(f);
  });

  it('uses only relative paths', () => {
    for (const p of list) expect(p.startsWith('/')).toBe(false);
  });

  it('has a file for each of the 11 sounds, default buzzer first', () => {
    expect(SOUNDS).toHaveLength(11);
    expect(SOUNDS[0].id).toBe('buzzer');
    for (const s of SOUNDS) if (s.file) expect(list).toContain(s.file);
  });
});

describe('settings validation', () => {
  it('falls back to defaults on garbage', () => {
    expect(validate(null)).toEqual(DEFAULTS);
    expect(validate({ color: 'red', volume: 7, durationMs: -1, sound: 3 })).toEqual(DEFAULTS);
  });
  it('keeps valid values', () => {
    const v = validate({ color: '#00FF00', volume: 0.5, durationMs: 480000, sound: 'goat' }, ['buzzer', 'goat']);
    expect(v).toEqual({ color: '#00ff00', volume: 0.5, durationMs: 480000, sound: 'goat' });
  });
  it('rejects unknown sounds', () => {
    expect(validate({ sound: 'kazoo' }, ['buzzer']).sound).toBe('buzzer');
  });
});
