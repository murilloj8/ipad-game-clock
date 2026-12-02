import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { iosVersion, wakeLockReliable, KeepAwake } from '../../js/keepawake.js';

const IPAD_SAFARI_17 = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';
const IPAD_SAFARI_18_4 = IPAD_SAFARI_17.replace('17.5', '18.4');
const IPAD_HOME_SCREEN = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const IPHONE_17_4 = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const MAC_SAFARI = IPAD_SAFARI_17;

describe('iosVersion', () => {
  it('detects iPadOS from a Mac user agent with touch', () => {
    expect(iosVersion(IPAD_SAFARI_17, 5)).toEqual({ major: 17, minor: 5 });
  });
  it('treats a real Mac (no touch) as not iOS', () => {
    expect(iosVersion(MAC_SAFARI, 0)).toBeNull();
  });
  it('reads the OS version from an iPhone user agent', () => {
    expect(iosVersion(IPHONE_17_4, 5)).toEqual({ major: 17, minor: 4 });
  });
  it('returns version 0 for a Home Screen app (no Version/ in the UA)', () => {
    expect(iosVersion(IPAD_HOME_SCREEN, 5)).toEqual({ major: 0, minor: 0 });
  });
});

describe('wakeLockReliable', () => {
  it('is false in a Home Screen app before iPadOS 18.4', () => {
    expect(wakeLockReliable({ ua: IPAD_SAFARI_17, maxTouchPoints: 5, standalone: true })).toBe(false);
    expect(wakeLockReliable({ ua: IPAD_HOME_SCREEN, maxTouchPoints: 5, standalone: true })).toBe(false);
  });
  it('is true in a Home Screen app on 18.4+', () => {
    expect(wakeLockReliable({ ua: IPAD_SAFARI_18_4, maxTouchPoints: 5, standalone: true })).toBe(true);
  });
  it('is true in Safari 16.4+ and on non-Apple devices', () => {
    expect(wakeLockReliable({ ua: IPAD_SAFARI_17, maxTouchPoints: 5, standalone: false })).toBe(true);
    expect(wakeLockReliable({ ua: 'Mozilla/5.0 (Linux; Android 14) Chrome/130', maxTouchPoints: 5 })).toBe(true);
  });
});

// ---- KeepAwake with fake document / navigator / video
function fakeTarget() {
  const handlers = {};
  return {
    addEventListener(type, fn) { (handlers[type] ||= []).push(fn); },
    dispatch(type) { for (const fn of handlers[type] || []) fn(); },
  };
}
function fakeLock() {
  const l = fakeTarget();
  l.released = false;
  l.release = vi.fn(async () => { l.released = true; l.dispatch('release'); });
  return l;
}
function setup({ wakeLock = true, rejectLock = false, preferVideo = false } = {}) {
  const doc = Object.assign(fakeTarget(), { visibilityState: 'visible' });
  const locks = [];
  const nav = wakeLock ? {
    wakeLock: {
      request: vi.fn(async () => {
        if (rejectLock) throw new Error('NotAllowedError');
        const l = fakeLock(); locks.push(l); return l;
      }),
    },
  } : {};
  const video = Object.assign(fakeTarget(), {
    paused: true, ended: false, duration: 4, currentTime: 0,
    play: vi.fn(async () => { video.paused = false; }),
    pause: vi.fn(() => { video.paused = true; }),
  });
  const onChange = vi.fn();
  const ka = new KeepAwake({ video, preferVideo, onChange, nav, doc, watchdogMs: 10_000 });
  return { ka, doc, nav, video, locks, onChange };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('KeepAwake', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] }));
  afterEach(() => vi.useRealTimers());

  it('takes a wake lock when enabled and releases it when disabled', async () => {
    const { ka, locks, video } = setup();
    ka.set(true);
    await flush();
    expect(locks).toHaveLength(1);
    expect(ka.status).toMatchObject({ wanted: true, wakeLock: true, active: true });
    expect(video.play).not.toHaveBeenCalled(); // not iOS: no video needed
    ka.set(false);
    expect(locks[0].release).toHaveBeenCalled();
    expect(ka.status.active).toBe(false);
  });

  it('re-acquires the wake lock when the system releases it', async () => {
    const { ka, locks } = setup();
    ka.set(true);
    await flush();
    locks[0].dispatch('release'); // e.g. iOS dropped it
    await flush();
    expect(locks).toHaveLength(2);
    expect(ka.status.wakeLock).toBe(true);
  });

  it('re-acquires on return to the foreground, not while hidden', async () => {
    const { ka, doc, locks } = setup();
    ka.set(true);
    await flush();
    doc.visibilityState = 'hidden';
    locks[0].dispatch('release');
    await flush();
    expect(locks).toHaveLength(1);
    doc.visibilityState = 'visible';
    doc.dispatch('visibilitychange');
    await flush();
    expect(locks).toHaveLength(2);
  });

  it('the watchdog retries after a lost lock', async () => {
    const { ka, nav, locks } = setup();
    ka.set(true);
    await flush();
    ka.lock = null; // lost without a release event
    vi.advanceTimersByTime(10_000);
    await flush();
    expect(nav.wakeLock.request).toHaveBeenCalledTimes(2);
    expect(locks).toHaveLength(2);
  });

  it('plays the video synchronously on iOS together with the wake lock', async () => {
    const { ka, video, locks } = setup({ preferVideo: true });
    ka.set(true);
    expect(video.play).toHaveBeenCalledTimes(1); // inside the gesture, before any await
    await flush();
    expect(locks).toHaveLength(1);
    expect(ka.status).toMatchObject({ wakeLock: true, video: true });
    ka.set(false);
    expect(video.pause).toHaveBeenCalled();
  });

  it('falls back to the video when there is no Wake Lock API', async () => {
    const { ka, video } = setup({ wakeLock: false });
    ka.set(true);
    await flush();
    expect(video.play).toHaveBeenCalled();
    expect(ka.status).toMatchObject({ wakeLock: false, video: true, active: true });
  });

  it('falls back to the video when the wake lock request fails', async () => {
    const { ka, video } = setup({ rejectLock: true });
    ka.set(true);
    await flush();
    await flush();
    expect(video.play).toHaveBeenCalled();
    expect(ka.status.video).toBe(true);
  });

  it('reports an error when nothing works', async () => {
    const { ka, video } = setup({ rejectLock: true });
    video.play = vi.fn(async () => { throw new Error('NotAllowedError'); });
    ka.set(true);
    await flush();
    await flush();
    expect(ka.status.active).toBe(false);
    expect(ka.status.error).toBeTruthy();
  });

  it('loops the video by seeking, never with the loop attribute', () => {
    const { ka, video } = setup({ preferVideo: true });
    ka.set(true);
    video.currentTime = 3.8;
    video.dispatch('timeupdate');
    expect(video.currentTime).toBe(0);
  });

  it('does not keep a lock that resolves after being disabled', async () => {
    const { ka, locks } = setup();
    ka.set(true);
    ka.set(false);
    await flush();
    expect(locks[0].release).toHaveBeenCalled();
    expect(ka.lock).toBeNull();
  });
});
