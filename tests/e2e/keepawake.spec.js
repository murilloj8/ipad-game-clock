import { test, expect } from '@playwright/test';
import { expectDisplay, expectState, openPanel, closePanel, tapFace } from './helpers.js';

// Fake Wake Lock API and media playback, so the tests can see (and break) both mechanisms.
function installFakes({ rejectLock = false } = {}) {
  window.__locks = [];
  const fake = {
    async request() {
      if (window.__rejectLock) throw new DOMException('denied', 'NotAllowedError');
      const handlers = [];
      const lock = {
        released: false,
        addEventListener: (t, fn) => { if (t === 'release') handlers.push(fn); },
        async release() { lock.released = true; handlers.forEach((fn) => fn()); },
      };
      window.__locks.push(lock);
      return lock;
    },
  };
  window.__rejectLock = rejectLock;
  Object.defineProperty(Navigator.prototype, 'wakeLock', { configurable: true, get: () => fake });
  const state = new WeakMap();
  Object.defineProperty(HTMLMediaElement.prototype, 'paused', { configurable: true, get() { return state.get(this) !== 'playing'; } });
  HTMLMediaElement.prototype.play = function play() { state.set(this, 'playing'); this.dispatchEvent(new Event('playing')); return Promise.resolve(); };
  HTMLMediaElement.prototype.pause = function pause() { state.set(this, 'paused'); this.dispatchEvent(new Event('pause')); };
}

const ka = (page) => page.evaluate(() => {
  const s = window.gameClock.keepAwake.status;
  return { ...s, error: !!s.error, locks: window.__locks.length };
});

test('wake lock is held while a game is on, re-acquired when the system drops it', async ({ page }) => {
  await page.addInitScript(installFakes);
  await page.goto('./');
  await expectDisplay(page, '12:00');
  expect((await ka(page)).wanted).toBe(false);

  await tapFace(page);
  await expectState(page, 'running');
  await expect.poll(async () => (await ka(page)).wakeLock).toBe(true);

  // iOS silently releases the lock (this is what turned the screen off): it comes straight back.
  await page.evaluate(() => window.__locks.at(-1).release());
  await expect.poll(async () => (await ka(page)).locks).toBe(2);
  expect((await ka(page)).wakeLock).toBe(true);

  // Paused mid-game (timeout): still on.
  await tapFace(page);
  await expectState(page, 'paused');
  expect((await ka(page)).active).toBe(true);
  await openPanel(page);
  await expect(page.locator('#awake-status')).toHaveAttribute('data-level', 'ok');
  await expect(page.locator('#awake-status')).toContainText('Screen stays on');

  // Reset: released.
  await page.locator('#reset').click();
  await expectState(page, 'idle');
  await expect.poll(async () => (await ka(page)).active).toBe(false);
  expect(await page.evaluate(() => window.__locks.every((l) => l.released))).toBe(true);
});

test('falls back to the keep-awake video when the wake lock fails', async ({ page }) => {
  await page.addInitScript(installFakes, { rejectLock: true });
  await page.goto('./');
  await expectDisplay(page, '12:00');

  const video = page.locator('video.keepawake');
  await expect(video).toHaveCount(1);
  // WebKit only blocks display sleep for unmuted, non-looping, inline, on-screen video.
  expect(await video.evaluate((v) => ({ muted: v.muted, loop: v.loop, inline: v.hasAttribute('playsinline') })))
    .toEqual({ muted: false, loop: false, inline: true });
  expect(await video.boundingBox()).toMatchObject({ width: 4, height: 4 });

  await tapFace(page);
  await expectState(page, 'running');
  await expect.poll(async () => (await ka(page)).video).toBe(true);
  expect((await ka(page)).wakeLock).toBe(false);
  // The wake lock failed, so the Auto-Lock tip appears (once).
  await expect(page.locator('#tip')).toBeVisible();
  await page.locator('#tip-ok').click();
  await expect(page.locator('#tip')).toBeHidden();

  // Taps on the clock still work with the video in place.
  await tapFace(page);
  await expectState(page, 'paused');
  await page.locator('#reset').evaluate((b) => b.click());
  await expectState(page, 'idle');
  await expect.poll(async () => (await ka(page)).video).toBe(false);
});

test('status warns when nothing can keep the screen on', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'wakeLock', { configurable: true, get: () => undefined });
    HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
  });
  await page.goto('./');
  await expectDisplay(page, '12:00');
  await tapFace(page);
  await expectState(page, 'running');
  await expect(page.locator('#tip')).toBeVisible();
  await tapFace(page);
  await expectState(page, 'paused');
  await openPanel(page);
  await expect(page.locator('#awake-status')).toHaveAttribute('data-level', 'warn');
  await expect(page.locator('#awake-status')).toContainText('Auto-Lock');
  await closePanel(page);
});
