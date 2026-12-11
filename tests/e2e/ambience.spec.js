import { test, expect } from '@playwright/test';
import { expectDisplay, expectState, openTab, closePanel, tapFace } from './helpers.js';

const amb = (page) => page.evaluate(() => {
  const a = window.gameClock.ambience;
  return {
    playing: a.playing, scenario: a.scenarioId, nodes: a.session ? a.session.nodes.size : 0,
    previewing: a.previewing, preview: a.previewSession ? a.previewSession.id : null,
  };
});

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await expectDisplay(page, '12:00');
});

test('crowd ambience is off by default', async ({ page }) => {
  await openTab(page, 'sound');
  await expect(page.locator('#amb-on')).not.toBeChecked();
  expect((await amb(page)).playing).toBe(false);
});

test('turn on, switch scenarios, turn off, and it persists', async ({ page }) => {
  await openTab(page, 'sound');
  await page.locator('#amb-on').check();
  expect((await amb(page)).playing).toBe(false); // only while the clock runs
  await expect(page.locator('#amb-running')).toHaveCount(0); // the checkbox is gone
  await closePanel(page);
  await tapFace(page);
  await expectState(page, 'running');
  await openTab(page, 'sound');
  await expect.poll(async () => (await amb(page)).playing).toBe(true);
  expect((await amb(page)).scenario).toBe('excited');
  // a looping bed is actually playing (recording, or synthesized fallback)
  await expect.poll(async () => (await amb(page)).nodes, { timeout: 8000 }).toBeGreaterThan(0);
  await expect(page.locator('#amb-list [data-id="excited"] .amb-live')).toBeVisible();
  await expect(page.locator('#amb-desc')).toContainText('cheers');

  for (const [name, id] of [['Bored', 'bored'], ['D-Fence', 'defense'], ['Aggressive', 'aggressive']]) {
    await page.locator('#amb-list button', { hasText: name }).click();
    await expect.poll(async () => (await amb(page)).scenario).toBe(id);
    expect((await amb(page)).playing).toBe(true);
    await expect(page.locator(`#amb-list [data-id="${id}"] .amb-live`)).toBeVisible();
    await expect(page.locator(`#amb-list [data-id="${id}"]`)).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#amb-list .amb-live:visible')).toHaveCount(1);
  }

  await page.reload();
  await expectDisplay(page, '12:00');
  // remembered, but audio can't start until the first tap (browser autoplay rules)
  expect(await amb(page)).toMatchObject({ playing: false, scenario: 'aggressive' });
  await tapFace(page); // starts the clock and unlocks audio
  await expect.poll(async () => (await amb(page)).playing).toBe(true);
  await tapFace(page);
  await expect.poll(async () => (await amb(page)).playing).toBe(false);

  await openTab(page, 'sound');
  await expect(page.locator('#amb-on')).toBeChecked();
  await expect(page.locator('#amb-list [data-id="aggressive"]')).toHaveAttribute('aria-checked', 'true');
  await page.locator('#amb-on').uncheck();
  await page.reload();
  await expectDisplay(page, '12:00');
  await openTab(page, 'sound');
  await expect(page.locator('#amb-on')).not.toBeChecked();
});

test('the crowd plays only while the clock is running', async ({ page }) => {
  await openTab(page, 'sound');
  await page.locator('#amb-on').check();
  await expect.poll(async () => (await amb(page)).playing).toBe(false);
  await closePanel(page);
  await tapFace(page);
  await expectState(page, 'running');
  await expect.poll(async () => (await amb(page)).playing).toBe(true);
  await tapFace(page);
  await expectState(page, 'paused');
  await expect.poll(async () => (await amb(page)).playing).toBe(false);
});

test('crowd volume is saved', async ({ page }) => {
  await openTab(page, 'sound');
  await page.locator('#amb-volume').fill('0.2');
  await expect(page.locator('#amb-volume-out')).toHaveText('20%');
  await page.reload();
  await expectDisplay(page, '12:00');
  await openTab(page, 'sound');
  await expect(page.locator('#amb-volume')).toHaveValue('0.2');
});

test('picking a crowd plays a sample that stops within 5 seconds', async ({ page }) => {
  await openTab(page, 'sound');
  await page.locator('#amb-list button', { hasText: 'Bored' }).click();
  await expect.poll(async () => (await amb(page)).preview).toBe('bored');
  expect((await amb(page)).playing).toBe(false); // a sample, not the live crowd
  await expect(page.locator('.amb-note')).toHaveCount(0); // the note under the crowd volume is gone
  await expect.poll(async () => (await amb(page)).previewing, { timeout: 6500 }).toBe(false);

  // picking another crowd replaces the sample; starting the clock ends it
  await page.locator('#amb-list button', { hasText: 'Aggressive' }).click();
  await expect.poll(async () => (await amb(page)).preview).toBe('aggressive');
  await page.locator('#amb-on').check();
  await closePanel(page);
  await tapFace(page);
  await expect.poll(async () => (await amb(page)).playing).toBe(true);
  expect((await amb(page)).previewing).toBe(false);
});

test('a buzzer preview is cut at 5 seconds', async ({ page }) => {
  await openTab(page, 'sound');
  await page.locator('#sound-play').click(); // unlocks audio
  await expect.poll(() => page.evaluate(() => !!window.gameClock.audio.ctx)).toBe(true);
  // record how far ahead each source is told to stop
  await page.evaluate(() => {
    window.__stops = [];
    const orig = AudioScheduledSourceNode.prototype.stop;
    AudioScheduledSourceNode.prototype.stop = function stop(when = 0) {
      window.__stops.push(when ? when - this.context.currentTime : 0);
      return orig.call(this, when);
    };
  });
  await page.locator('#sound-play').click();
  const stops = await page.evaluate(() => window.__stops);
  expect(stops.length).toBeGreaterThan(0);
  expect(Math.max(...stops)).toBeLessThanOrEqual(5.05);
  expect(Math.max(...stops)).toBeGreaterThan(4.9); // the 5-second cap is scheduled
});
