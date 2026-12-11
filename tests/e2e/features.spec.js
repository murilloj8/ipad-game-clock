import { test, expect } from '@playwright/test';
import { expectDisplay, expectState, openTab, closePanel, setCustom, tapFace } from './helpers.js';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
});

const period = (page) => page.locator('#period');

test('the period digit shows under the time; 4 quarters by default', async ({ page }) => {
  await expect(period(page)).toHaveAttribute('data-period', '1');
  await openTab(page, 'game');
  await expect(page.locator('#periods [data-n="4"]')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#periods button')).toHaveCount(4);
});

test('tapping the period digit picks the next one, and wraps after the last', async ({ page }) => {
  await openTab(page, 'game');
  await page.locator('#periods [data-n="2"]').click();
  await closePanel(page);
  await period(page).click();
  await expect(period(page)).toHaveAttribute('data-period', '2');
  await expectState(page, 'idle'); // tapping the period doesn't start the clock
  await period(page).click();
  await expect(period(page)).toHaveAttribute('data-period', '1');
  await page.reload();
  await expect(period(page)).toHaveAttribute('data-period', '1');
});

test('reset after the buzzer moves on to the next period; a reset mid-period does not', async ({ page }) => {
  // 3 s, not 1 s: a slow CI runner could reach 0.0 before the pause click lands
  await setCustom(page, 0, 3);
  await closePanel(page);
  await tapFace(page);
  await page.locator('#ctl-play').click(); // pause
  await expectState(page, 'paused');
  await page.locator('#ctl-reset').click();
  await expect(period(page)).toHaveAttribute('data-period', '1');
  await tapFace(page);
  await expectState(page, 'expired', { timeout: 6000 });
  await page.locator('#ctl-reset').click();
  await expect(period(page)).toHaveAttribute('data-period', '2');
  await expectDisplay(page, '3.0');
});

test('icon controls on the clock: play/pause, and reset only while paused', async ({ page }) => {
  const play = page.locator('#ctl-play');
  const reset = page.locator('#ctl-reset');
  await expect(play).toHaveAttribute('aria-label', 'Start');
  await expect(play).toHaveText(''); // icons only
  // both in the bottom-right corner, play/pause just left of reset, in one row
  const vw = page.viewportSize().width;
  const pb = await play.boundingBox();
  const rb = await reset.boundingBox();
  expect(pb.x).toBeGreaterThan(vw / 2);
  expect(pb.x + pb.width).toBeLessThanOrEqual(rb.x);
  expect(rb.x - (pb.x + pb.width)).toBeLessThan(24);
  expect(Math.abs(pb.y - rb.y)).toBeLessThan(1);
  expect(rb.x + rb.width).toBeGreaterThan(vw - 40);
  await play.click();
  await expectState(page, 'running');
  await expect(play).toHaveAttribute('aria-label', 'Pause');
  await expect(reset).toBeDisabled();
  await page.waitForTimeout(1100);
  await play.click();
  await expectState(page, 'paused');
  await reset.click();
  await expectState(page, 'idle');
  await expectDisplay(page, '12:00');
  // the Game tab uses the same icons
  await openTab(page, 'game');
  await expect(page.locator('#startstop')).toHaveText('');
  await expect(page.locator('#startstop svg').first()).toBeVisible();
  await expect(page.locator('#startstop')).toHaveAttribute('aria-label', 'Start');
});

test('the notes in small text are gone from settings', async ({ page }) => {
  await openTab(page, 'display');
  await expect(page.locator('.hint')).toHaveCount(0);
  await expect(page.locator('#awake-status')).toBeHidden(); // it lives on the Game tab now
});

test('background color: presets apply; the digit color is refused with a warning', async ({ page }) => {
  await openTab(page, 'display');
  await page.locator('#bg-swatches .swatch[data-color="#0b1f4d"]').click();
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(11, 31, 77)');

  // Same color as the digits: refused, with a pop-up explaining why
  await page.locator('#custom-bg').evaluate((el) => {
    el.value = '#ff2a1f';
    el.dispatchEvent(new Event('input'));
    el.dispatchEvent(new Event('change'));
  });
  await expect(page.locator('#color-warning')).toBeVisible();
  await expect(page.locator('#color-warning')).toContainText("can't be the same color");
  await page.locator('#color-warning button').click();
  await expect(page.locator('#color-warning')).toBeHidden();
  expect(await page.evaluate(() => window.gameClock.settings.background)).toBe('#0b1f4d');

  // and the other way: white digits on a white background
  await page.locator('#custom-bg').evaluate((el) => {
    el.value = '#ffffff';
    el.dispatchEvent(new Event('change'));
  });
  await page.locator('#swatches .swatch[aria-label="White"]').click();
  await expect(page.locator('#color-warning')).toBeVisible();
  await page.locator('#color-warning button').click();
  expect(await page.evaluate(() => window.gameClock.settings.color)).toBe('#ff2a1f');
  // the icons turn dark on a light background
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--chrome').trim())).toBe('#000000');
});

test('record your own buzzer: saved, picked as the buzzer, and deletable', async ({ page }) => {
  // A stand-in microphone: the recorder hands back one of the bundled sounds.
  await page.evaluate(async () => {
    const data = await (await fetch('sounds/duck.m4a')).blob();
    Object.defineProperty(MediaDevices.prototype, 'getUserMedia', {
      configurable: true, value: async () => ({ getTracks: () => [{ stop() {} }] }),
    });
    window.MediaRecorder = class {
      constructor() { this.state = 'inactive'; this.mimeType = 'audio/mp4'; }
      start() { this.state = 'recording'; }
      stop() {
        this.state = 'inactive';
        this.ondataavailable({ data });
        setTimeout(() => this.onstop(), 0);
      }
    };
  });
  await openTab(page, 'sound');
  await expect(page.locator('#sound option[value="recording"]')).toHaveCount(0);
  await page.locator('#rec').click();
  await expect(page.locator('#rec-msg')).toBeHidden();
  await expect(page.locator('#rec')).toContainText('Stop');
  await page.waitForTimeout(600);
  await page.locator('#rec').click(); // stop early
  await expect(page.locator('#sound')).toHaveValue('recording');
  await expect(page.locator('#rec')).toContainText('Record again');
  await expect.poll(() => page.evaluate(() => window.gameClock.audio.buffers.has('recording'))).toBe(true);

  await page.reload();
  await openTab(page, 'sound');
  await expect(page.locator('#sound')).toHaveValue('recording');
  await page.locator('#rec-delete').click();
  await expect(page.locator('#sound')).toHaveValue('buzzer');
  await expect(page.locator('#sound option[value="recording"]')).toHaveCount(0);
});

test('recording stops by itself at 5 seconds', async ({ page }) => {
  await page.evaluate(async () => {
    const data = await (await fetch('sounds/duck.m4a')).blob();
    Object.defineProperty(MediaDevices.prototype, 'getUserMedia', {
      configurable: true, value: async () => ({ getTracks: () => [{ stop() {} }] }),
    });
    window.MediaRecorder = class {
      constructor() { this.state = 'inactive'; this.mimeType = 'audio/mp4'; }
      start() { this.state = 'recording'; window.__recStart = performance.now(); }
      stop() {
        window.__recSeconds = (performance.now() - window.__recStart) / 1000;
        this.state = 'inactive';
        this.ondataavailable({ data });
        setTimeout(() => this.onstop(), 0);
      }
    };
  });
  await openTab(page, 'sound');
  await page.locator('#rec').click();
  await expect(page.locator('#sound')).toHaveValue('recording', { timeout: 7000 });
  const seconds = await page.evaluate(() => window.__recSeconds);
  expect(seconds).toBeGreaterThan(4.8);
  expect(seconds).toBeLessThan(5.5);
});
