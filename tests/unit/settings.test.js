import { describe, it, expect } from 'vitest';
import { validate, isCustomDuration, DEFAULTS } from '../../js/settings.js';

describe('isCustomDuration', () => {
  it('accepts whole-second lengths that are not presets', () => {
    expect(isCustomDuration(450_000)).toBe(true); // 7:30
    expect(isCustomDuration(1000)).toBe(true);
    expect(isCustomDuration((59 * 60 + 59) * 1000)).toBe(true);
  });
  it('rejects presets, fractions, zero and out-of-range values', () => {
    for (const m of [8, 10, 12, 20]) expect(isCustomDuration(m * 60_000)).toBe(false);
    expect(isCustomDuration(450_500)).toBe(false);
    expect(isCustomDuration(0)).toBe(false);
    expect(isCustomDuration(60 * 60_000)).toBe(false); // an hour is over the 59:59 limit
    expect(isCustomDuration('450000')).toBe(false);
  });
});

describe('validate lastCustomMs', () => {
  it('defaults to none', () => {
    expect(DEFAULTS.lastCustomMs).toBeNull();
    expect(validate({}).lastCustomMs).toBeNull();
  });
  it('keeps a valid custom time and drops anything else', () => {
    expect(validate({ lastCustomMs: 450_000 }).lastCustomMs).toBe(450_000);
    expect(validate({ lastCustomMs: 600_000 }).lastCustomMs).toBeNull(); // 10 min is a preset
    expect(validate({ lastCustomMs: -5 }).lastCustomMs).toBeNull();
  });
});
