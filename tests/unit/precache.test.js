import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { SOUNDS } from '../../js/audio.js';
import { validate, DEFAULTS } from '../../js/settings.js';

const sw = readFileSync(new URL('../../service-worker.js', import.meta.url), 'utf8');
const list = JSON.parse(sw.match(/const PRECACHE = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"').replace(/,\s*]/, ']'));

describe('service worker precache', () => {
  it('lists every app file, icon and sound', () => {
    const walk = (d) => readdirSync(new URL(`../../${d}/`, import.meta.url)).flatMap((f) => {
      if (f.startsWith('.')) return [];
      const path = `${d}/${f}`;
      return statSync(new URL(`../../${path}`, import.meta.url)).isDirectory() ? walk(path) : [path];
    });
    for (const d of ['js', 'css', 'icons', 'sounds']) {
      for (const path of walk(d)) expect(list, path).toContain(path);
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
    const v = validate({
      color: '#00FF00', background: '#0B1F4D', periods: 2, period: 2, volume: 0.5, durationMs: 480000,
      sound: 'goat', ambienceOn: true, ambience: 'defense', ambienceVolume: 0.3, lastCustomMs: null,
    }, ['buzzer', 'goat']);
    expect(v).toEqual({
      color: '#00ff00', background: '#0b1f4d', periods: 2, period: 2, volume: 0.5, durationMs: 480000,
      sound: 'goat', ambienceOn: true, ambience: 'defense', ambienceVolume: 0.3, lastCustomMs: null,
    });
  });
  it('rejects unknown sounds', () => {
    expect(validate({ sound: 'kazoo' }, ['buzzer']).sound).toBe('buzzer');
  });
});

describe('ambience settings', () => {
  it('defaults to off, excited crowd, 50 %', () => {
    expect(DEFAULTS).toMatchObject({ ambienceOn: false, ambience: 'excited', ambienceVolume: 0.5 });
  });
  it('rejects bad ambience values', () => {
    const v = validate({ ambienceOn: 'yes', ambience: 'riot', ambienceVolume: 2 });
    expect(v).toMatchObject({ ambienceOn: false, ambience: 'excited', ambienceVolume: 0.5 });
  });
  it('drops the old "only while running" setting (the crowd now always plays only while running)', () => {
    expect(DEFAULTS).not.toHaveProperty('ambienceOnlyRunning');
    expect(validate({ ambienceOn: true, ambienceOnlyRunning: false })).not.toHaveProperty('ambienceOnlyRunning');
  });
});
