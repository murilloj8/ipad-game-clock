import { describe, it, expect, vi } from 'vitest';
import { GameTimer, formatTime, isTenthsMode, clampDuration, MAX_MS } from '../../js/timer.js';

function mockClock(start = 1000) {
  let t = start;
  return { now: () => t, advance: (ms) => { t += ms; }, set: (v) => { t = v; } };
}

describe('formatTime', () => {
  it('uses MM:SS at and above one minute', () => {
    expect(formatTime(60_000)).toBe('1:00');
    expect(formatTime(12 * 60_000)).toBe('12:00');
    expect(formatTime(60_999)).toBe('1:00');
    expect(formatTime(61_000)).toBe('1:01');
    expect(formatTime(MAX_MS)).toBe('59:59'); // under an hour
    expect(formatTime(8 * 60_000 + 5_000)).toBe('8:05');
  });

  it('switches to SS.t just below one minute', () => {
    expect(formatTime(59_999)).toBe('59.9');
    expect(formatTime(59_900)).toBe('59.9');
    expect(formatTime(59_899)).toBe('59.8');
    expect(formatTime(10_000)).toBe('10.0');
    expect(formatTime(9_999)).toBe('9.9');
  });

  it('ends at exactly 0.0 and never shows a negative value', () => {
    expect(formatTime(99)).toBe('0.0');
    expect(formatTime(100)).toBe('0.1');
    expect(formatTime(0)).toBe('0.0');
    expect(formatTime(-1)).toBe('0.0');
    expect(formatTime(-5000)).toBe('0.0');
    expect(formatTime(NaN)).toBe('0.0');
  });

  it('reports the tenths mode boundary', () => {
    expect(isTenthsMode(60_000)).toBe(false);
    expect(isTenthsMode(59_999)).toBe(true);
    expect(isTenthsMode(0)).toBe(true);
  });

  it('clamps durations to 0 … 99:59', () => {
    expect(clampDuration(200 * 60_000)).toBe(MAX_MS);
    expect(clampDuration(-3)).toBe(0);
    expect(clampDuration(NaN)).toBe(0);
  });
});

describe('GameTimer', () => {
  it('computes remaining from the clock, not from ticks', () => {
    const c = mockClock();
    const t = new GameTimer({ now: c.now, durationMs: 60_000 });
    t.start();
    c.advance(12_345);
    expect(t.getRemaining()).toBe(60_000 - 12_345);
    c.advance(10_000); // no intermediate calls at all
    expect(t.getRemaining()).toBe(60_000 - 22_345);
  });

  it('pause/resume neither loses nor gains time', () => {
    const c = mockClock();
    const t = new GameTimer({ now: c.now, durationMs: 10 * 60_000 });
    t.start();
    c.advance(3_250);
    t.stop();
    expect(t.getRemaining()).toBe(600_000 - 3_250);
    c.advance(45_000); // paused for a while
    expect(t.getRemaining()).toBe(600_000 - 3_250);
    t.start();
    c.advance(1_750);
    expect(t.getRemaining()).toBe(600_000 - 5_000);
    // many quick toggles
    for (let i = 0; i < 50; i++) {
      t.stop(); c.advance(777); t.start(); c.advance(100);
    }
    expect(t.getRemaining()).toBe(600_000 - 5_000 - 50 * 100);
  });

  it('stops exactly at zero and never goes negative', () => {
    const c = mockClock();
    const t = new GameTimer({ now: c.now, durationMs: 2_000 });
    t.start();
    c.advance(5_000);
    expect(t.getRemaining()).toBe(0);
    expect(t.running).toBe(false);
    expect(formatTime(t.getRemaining())).toBe('0.0');
    expect(t.start()).toBe(false); // cannot start from zero
  });

  it('fires the buzzer callback exactly once', () => {
    const c = mockClock();
    const onExpire = vi.fn();
    const t = new GameTimer({ now: c.now, onExpire, durationMs: 1_000 });
    t.start();
    c.advance(999);
    t.getRemaining();
    expect(onExpire).not.toHaveBeenCalled();
    c.advance(1);
    t.getRemaining();
    t.getRemaining();
    c.advance(1000);
    t.getRemaining();
    t.stop();
    t.start();
    t.getRemaining();
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it('fires once when stopped right at zero', () => {
    const c = mockClock();
    const onExpire = vi.fn();
    const t = new GameTimer({ now: c.now, onExpire, durationMs: 1_000 });
    t.start();
    c.advance(1_200);
    t.stop();
    t.getRemaining();
    expect(t.getRemaining()).toBe(0);
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it('reset re-arms the buzzer and restores the duration', () => {
    const c = mockClock();
    const onExpire = vi.fn();
    const t = new GameTimer({ now: c.now, onExpire, durationMs: 500 });
    t.start(); c.advance(600); t.getRemaining();
    t.reset();
    expect(t.getRemaining()).toBe(500);
    expect(t.running).toBe(false);
    t.start(); c.advance(600); t.getRemaining();
    expect(onExpire).toHaveBeenCalledTimes(2);
  });

  it('setDuration stops the clock and clamps the value', () => {
    const c = mockClock();
    const t = new GameTimer({ now: c.now });
    t.start(); c.advance(1000);
    t.setDuration(150 * 60_000);
    expect(t.running).toBe(false);
    expect(t.getRemaining()).toBe(MAX_MS);
  });

  it('toggle starts and stops', () => {
    const c = mockClock();
    const t = new GameTimer({ now: c.now, durationMs: 5_000 });
    expect(t.toggle()).toBe(true);
    expect(t.running).toBe(true);
    c.advance(1_000);
    expect(t.toggle()).toBe(false);
    expect(t.getRemaining()).toBe(4_000);
  });

  it('shows the 60.0 → 59.9 transition while running', () => {
    const c = mockClock();
    const t = new GameTimer({ now: c.now, durationMs: 61_000 });
    t.start();
    c.advance(1_000);
    expect(formatTime(t.getRemaining())).toBe('1:00');
    c.advance(1);
    expect(formatTime(t.getRemaining())).toBe('59.9');
  });
});
