import { test, expect } from '@playwright/test';
import { expectDisplay, expectState, openTab, closePanel, tapFace } from './helpers.js';

const amb = (page) => page.evaluate(() => {
  const a = window.gameClock.ambience;
  return { playing: a.playing, scenario: a.scenarioId, nodes: a.session ? a.session.nodes.size : 0 };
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

  await openTab(page, 'sound');
  await expect(page.locator('#amb-on')).toBeChecked();
  await expect(page.locator('#amb-list [data-id="aggressive"]')).toHaveAttribute('aria-checked', 'true');
  await page.locator('#amb-on').uncheck();
  await expect.poll(async () => (await amb(page)).playing).toBe(false);
  await page.reload();
  await expectDisplay(page, '12:00');
  await openTab(page, 'sound');
  await expect(page.locator('#amb-on')).not.toBeChecked();
});

test('"only while the clock is running" follows start/stop', async ({ page }) => {
  await openTab(page, 'sound');
  await page.locator('#amb-on').check();
  await page.locator('#amb-running').check();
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
