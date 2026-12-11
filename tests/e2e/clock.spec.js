import { test, expect } from '@playwright/test';
import { expectDisplay, expectState, openPanel, openTab, closePanel, setCustom, tapFace, display } from './helpers.js';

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

test('picking minutes 0 first (passing through 0:00) still works', async ({ page }) => {
  await setCustom(page, 0, 2); // 12:00 → 0:00 (not applied) → 0:02
  await expectDisplay(page, '2.0');
});

test('custom time applies as soon as it is picked, no Set button', async ({ page }) => {
  await openPanel(page);
  await expect(page.locator('#set')).toHaveCount(0);
  await page.locator('#min').selectOption('3');
  await expectDisplay(page, '3:00');
  await page.locator('#sec').selectOption('25');
  await expectDisplay(page, '3:25');
  await page.locator('#min').selectOption('0');
  await expectDisplay(page, '25.0');
  await page.locator('#sec').selectOption('0'); // 0:00 isn't applied...
  await expectDisplay(page, '25.0');
  await expect(page.locator('#sec')).toHaveValue('0'); // ...but the pickers keep your choice
  await page.locator('#sec').selectOption('45');
  await expectDisplay(page, '45.0');
  await page.locator('#min').selectOption('59');
  await page.locator('#sec').selectOption('59');
  await expectDisplay(page, '59:59');
  // under an hour: the minute picker stops at 59
  await expect(page.locator('#min option')).toHaveCount(60);
  await expect(page.locator('#min option').last()).toHaveText('59');
});

test('the last custom time becomes an extra preset and persists', async ({ page }) => {
  await setCustom(page, 7, 30);
  await expectDisplay(page, '7:30');
  await closePanel(page); // saved when settings close
  await openPanel(page);
  const chip = page.locator('#presets .custom-preset');
  await expect(chip).toHaveText('7:30');
  await expect(chip).toHaveClass(/active/);
  await page.getByRole('button', { name: '10 min' }).click();
  await expectDisplay(page, '10:00');
  await expect(chip).not.toHaveClass(/active/);
  // picking 8:00 with the pickers passes through 8:30; that must not replace 7:30
  await page.locator('#min').selectOption('8');
  await expectDisplay(page, '8:00');
  await page.locator('#sec').selectOption('30');
  await page.locator('#sec').selectOption('0');
  await expectDisplay(page, '8:00');
  await closePanel(page);
  await page.reload();
  await expectDisplay(page, '8:00');
  await openPanel(page);
  await expect(page.locator('#presets .custom-preset')).toHaveText('7:30');
  await page.locator('#presets .custom-preset').click();
  await expectDisplay(page, '7:30');
});

test('time is locked while the clock runs', async ({ page }) => {
  await tapFace(page);
  await expectState(page, 'running');
  await page.locator('#gear').click();
  await expect(page.locator('#panel')).toBeVisible();
  await expect(page.locator('#time-lock')).toBeVisible();
  await expect(page.locator('#sec')).toBeDisabled();
  await expect(page.locator('#min')).toBeDisabled();
  await expect(page.getByRole('button', { name: '8 min' })).toBeDisabled();
  await page.locator('#startstop').click(); // stop
  await expectState(page, 'paused');
  await expect(page.locator('#time-lock')).toBeHidden();
  await page.getByRole('button', { name: '8 min' }).click();
  await expectDisplay(page, '8:00');
});

test('settings open on the Game tab and the tabs switch sections', async ({ page }) => {
  await openTab(page, 'sound');
  await expect(page.locator('#pane-game')).toBeHidden();
  await expect(page.locator('#sound')).toBeVisible();
  await openTab(page, 'display');
  await expect(page.locator('#swatches')).toBeVisible();
  await closePanel(page);
  await openPanel(page);
  await expect(page.locator('#pane-game')).toBeVisible();
  await expect(page.locator('#tab-game')).toHaveAttribute('aria-selected', 'true');
});

test('buzzer chooser: dropdown, preview, and it is the sound that plays', async ({ page }) => {
  await page.evaluate(() => {
    window.__plays = [];
    // settings play a 5-second preview, not the full sound
    const orig = window.gameClock.audio.preview.bind(window.gameClock.audio);
    window.gameClock.audio.preview = (id) => { window.__plays.push(id); return orig(id); };
  });
  await openTab(page, 'sound');
  await expect(page.locator('#sound option')).toHaveCount(11);
  await page.locator('#sound').selectOption('airhorn');
  await page.locator('#sound-play').click();
  expect(await page.evaluate(() => window.__plays)).toEqual(['airhorn', 'airhorn']);
  await page.reload();
  await expectDisplay(page, '12:00');
  await openTab(page, 'sound');
  await expect(page.locator('#sound')).toHaveValue('airhorn');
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
  await openTab(page, 'display');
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
    // the buzzer at 0.0 plays in full (play), never as a 5-second preview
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
