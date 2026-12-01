import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { AMBIENCE_SCENARIOS, AMBIENCE_IDS, ambienceFiles, nextDelayMs } from '../../js/ambience.js';

const sw = readFileSync(new URL('../../service-worker.js', import.meta.url), 'utf8');

describe('ambience scenarios', () => {
  it('has the four requested scenarios', () => {
    expect(AMBIENCE_IDS).toEqual(['excited', 'bored', 'defense', 'aggressive']);
    for (const s of AMBIENCE_SCENARIOS) {
      expect(s.name).toBeTruthy();
      expect(s.description).toBeTruthy();
      expect(s.tracks.length).toBeGreaterThan(0);
    }
  });

  it('every file exists and is precached by the service worker', () => {
    const files = ambienceFiles();
    expect(files.length).toBeGreaterThanOrEqual(10);
    for (const f of files) {
      expect(existsSync(new URL(`../../${f}`, import.meta.url)), f).toBe(true);
      expect(sw, f).toContain(`'${f}'`);
    }
  });

  it('has sane gains and gaps', () => {
    for (const s of AMBIENCE_SCENARIOS) {
      expect(s.bed.gain).toBeGreaterThan(0);
      expect(s.bed.gain).toBeLessThanOrEqual(1);
      for (const t of s.tracks) {
        expect(t.gain).toBeGreaterThan(0);
        expect(t.gain).toBeLessThanOrEqual(1);
        expect(t.every[0]).toBeGreaterThan(0);
        expect(t.every[1]).toBeGreaterThanOrEqual(t.every[0]);
        expect(t.files.length).toBeGreaterThan(0);
      }
    }
  });

  it('the D-Fence scenario includes the chant', () => {
    const d = AMBIENCE_SCENARIOS.find((s) => s.id === 'defense');
    expect(d.tracks.flatMap((t) => t.files)).toContain('sounds/ambience/defense-chant.m4a');
  });
});

describe('nextDelayMs', () => {
  it('stays within the range', () => {
    expect(nextDelayMs([5, 12], () => 0)).toBe(5000);
    expect(nextDelayMs([5, 12], () => 0.999999)).toBe(12000);
    for (let i = 0; i < 200; i++) {
      const d = nextDelayMs([3, 9]);
      expect(d).toBeGreaterThanOrEqual(3000);
      expect(d).toBeLessThanOrEqual(9000);
    }
  });
});
