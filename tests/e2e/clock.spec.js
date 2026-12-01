import { test, expect } from '@playwright/test';
import { expectDisplay, expectState, openPanel, closePanel, setCustom, tapFace, display } from './helpers.js';

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await expectDisplay(page, '12:00');
});

test('starts idle at 12:00 with only the gear visible', async ({ page }) => {
  await expectState(page, 'idle');
  await expect(page.locator('#panel')).toBeHidden();
  await expect(page.locator('#gear')).toBeVisible();
  await expect(page.locator('#clock svg')).toBeVisible();
});

test('custom time entry', async ({ page }) => {
  await setCustom(page, 3, 25);
  await expectDisplay(page, '3:25');
  await setCustom(page, 0, 45);
  await expectDisplay(page, '45.0');
  await setCustom(page, 150, 0); // clamped to 99:00
  await expectDisplay(page, '99:00');
});

test('preset buttons set the period length and persist', async ({ page }) => {
  await openPanel(page);
  await page.getByRole('button', { name: '8 min' }).click();
  await expectDisplay(page, '8:00');
  await expect(page.getByRole('button', { name: '8 min' })).toHaveClass(/active/);
  await page.getByRole('button', { name: '20 min' }).click();
  await expectDisplay(page, '20:00');
  await page.reload();
  await expectDisplay(page, '20:00');
});

test('tapping the face starts and stops the clock', async ({ page }) => {
  await tapFace(page);
  await expectState(page, 'running');
  await expectDisplay(page, '11:59');
  await page.waitForTimeout(1200);
  await tapFace(page);
  await expectState(page, 'paused');
  const frozen = await display(page).getAttribute('data-display');
  expect(['11:58', '11:57']).toContain(frozen);
  await page.waitForTimeout(1200);
  await expectDisplay(page, frozen); // paused clock does not move
  const remaining = await page.evaluate(() => window.gameClock.timer.getRemaining());
  expect(remaining).toBeLessThan(720_000 - 1000);
  expect(remaining).toBeGreaterThan(720_000 - 3000);
});

test('panel closes and gear dims when the clock starts', async ({ page }) => {
  await openPanel(page);
  await page.locator('#startstop').click();
  await expect(page.locator('#panel')).toBeHidden();
  await expectState(page, 'running');
  await expect.poll(async () => Number(await page.locator('#gear').evaluate((el) => getComputedStyle(el).opacity)))
    .toBeLessThan(0.1);
  // gear is still tappable while running
  await page.locator('#gear').click();
  await expect(page.locator('#panel')).toBeVisible();
  await expectState(page, 'running');
});

test('long-press resets, a short tap never does', async ({ page }) => {
  await tapFace(page);
  await page.waitForTimeout(1500);
  await tapFace(page, 150); // short tap → stop, not reset
  await expectState(page, 'paused');
  const paused = await display(page).getAttribute('data-display');
  expect(paused).not.toBe('12:00');
  await tapFace(page, 1300); // long press → reset
  await expectDisplay(page, '12:00');
  await expectState(page, 'idle');
});

test('reset button in the panel', async ({ page }) => {
  await tapFace(page);
  await page.waitForTimeout(1100);
  await openPanel(page);
  await page.locator('#reset').click();
  await expectDisplay(page, '12:00');
  await expectState(page, 'idle');
});

test('digit color persists after reload', async ({ page }) => {
  await openPanel(page);
  await page.getByRole('button', { name: 'LED green' }).click();
  const color = () => page.evaluate(() => getComputedStyle(document.getElementById('clock')).color);
  expect(await color()).toBe('rgb(43, 255, 74)');
  await page.reload();
  await expectDisplay(page, '12:00');
  expect(await color()).toBe('rgb(43, 255, 74)');
});

test('reaches exactly 0.0, buzzes once and flashes', async ({ page }) => {
  await page.evaluate(() => {
    window.__plays = [];
    const orig = window.gameClock.audio.play.bind(window.gameClock.audio);
    window.gameClock.audio.play = (id) => { window.__plays.push(id); return orig(id); };
  });
  await setCustom(page, 0, 2);
  await expectDisplay(page, '2.0');
  await closePanel(page);
  await tapFace(page);
  await expectState(page, 'expired', { timeout: 5000 });
  await expectDisplay(page, '0.0');
  await expect(page.locator('#clock')).toHaveClass(/flash/);
  await page.waitForTimeout(800);
  await tapFace(page); // cannot restart from zero
  await expectDisplay(page, '0.0');
  expect(await page.evaluate(() => window.__plays)).toEqual(['buzzer']);
});

test('service worker registers and caches the app', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    for (let i = 0; i < 50; i++) {
      const keys = await caches.keys();
      if (keys.length) {
        const cache = await caches.open(keys[0]);
        if (await cache.match('sounds/buzzer.m4a')) return { scope: reg.scope, active: !!reg.active, keys };
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    return { scope: reg.scope, active: !!reg.active, keys: await caches.keys() };
  });
  expect(result.active).toBe(true);
  expect(result.scope).toBe(new URL('./', page.url()).href);
  expect(result.keys[0]).toMatch(/^gameclock-/);
});
