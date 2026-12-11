import { describe, it, expect } from 'vitest';
import {
  validate, DEFAULTS, COLOR_PRESETS, BACKGROUND_PRESETS, contrast, tooSimilar, isLight, MAX_DURATION_MS, RECORDING_ID,
} from '../../js/settings.js';
import { clampDuration, MAX_MS } from '../../js/timer.js';
import { RECORDING_MAX_SECONDS } from '../../js/recorder.js';

describe('period length', () => {
  it('is under an hour', () => {
    expect(MAX_MS).toBe((59 * 60 + 59) * 1000);
    expect(MAX_DURATION_MS).toBe(MAX_MS);
    expect(clampDuration(60 * 60_000)).toBe(MAX_MS);
    expect(validate({ durationMs: 60 * 60_000 }).durationMs).toBe(DEFAULTS.durationMs);
  });
});

describe('periods', () => {
  it('default to 4 quarters, starting in period 1', () => {
    expect(DEFAULTS.periods).toBe(4);
    expect(DEFAULTS.period).toBe(1);
  });
  it('allow 1–4 and keep the current period within them', () => {
    expect(validate({ periods: 3, period: 3 })).toMatchObject({ periods: 3, period: 3 });
    expect(validate({ periods: 5 }).periods).toBe(4);
    expect(validate({ periods: 0 }).periods).toBe(4);
    expect(validate({ periods: 2, period: 3 }).period).toBe(1);
    expect(validate({ period: 1.5 }).period).toBe(1);
  });
});

describe('digit and background colors', () => {
  it('refuse the same or a close color', () => {
    expect(contrast('#ff2a1f', '#ff2a1f')).toBe(1);
    expect(tooSimilar('#ff2a1f', '#ff2a1f')).toBe(true);
    expect(tooSimilar('#ffffff', '#f0f0f0')).toBe(true);
    expect(tooSimilar('#1c1c1e', '#000000')).toBe(true);
    expect(tooSimilar('#ff2a1f', '#000000')).toBe(false);
  });
  it('every digit preset works on every background preset', () => {
    for (const d of COLOR_PRESETS) {
      for (const b of BACKGROUND_PRESETS) expect(tooSimilar(d.value, b.value), `${d.name} on ${b.name}`).toBe(false);
    }
  });
  it('default to a black background, and an unreadable saved pair falls back to it', () => {
    expect(DEFAULTS.background).toBe('#000000');
    expect(validate({ color: '#ffffff', background: '#ffffff' }).background).toBe('#000000');
  });
  it('know a light background (icons turn dark on it)', () => {
    expect(isLight('#ffffff')).toBe(true);
    expect(isLight('#0b1f4d')).toBe(false);
  });
});

describe('recorded buzzer', () => {
  it('is capped at 5 seconds and can be the chosen sound', () => {
    expect(RECORDING_MAX_SECONDS).toBe(5);
    expect(validate({ sound: RECORDING_ID }, ['buzzer']).sound).toBe(RECORDING_ID);
  });
});
