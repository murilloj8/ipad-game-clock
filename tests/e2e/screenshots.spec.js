// Saves reference screenshots to docs/screenshots/. Run: npm run screenshots
import { test, expect } from '@playwright/test';
import { expectDisplay, expectState, openPanel, closePanel, setCustom, tapFace } from './helpers.js';

const out = (name) => `docs/screenshots/${name}.png`;

test('capture idle, running, panel, expired and portrait', async ({ page }) => {
  await page.goto('./');
  await expectDisplay(page, '12:00');
  await page.screenshot({ path: out('1-idle') });

  await openPanel(page);
  await page.getByRole('button', { name: '10 min' }).click();
  await closePanel(page);
  await tapFace(page);
  await page.waitForTimeout(1600);
  await expectState(page, 'running');
  await page.screenshot({ path: out('2-running') });
  await tapFace(page);

  await openPanel(page);
  await page.screenshot({ path: out('3-settings-panel') });
  await page.locator('#amb-on').check();
  await page.locator('#amb-list label', { hasText: 'D-Fence' }).click();
  await page.locator('#amb-on').scrollIntoViewIfNeeded();
  await page.locator('#panel').evaluate((el) => { el.scrollTop = document.getElementById('amb-on').closest('label').offsetTop - 60; });
  await page.screenshot({ path: out('3b-crowd-ambience') });
  await page.locator('#amb-on').uncheck();
  await page.locator('#panel').evaluate((el) => { el.scrollTop = 0; });

  await setCustom(page, 0, 1);
  await closePanel(page);
  await tapFace(page);
  await expectState(page, 'expired', { timeout: 4000 });
  await expect(page.locator('#clock')).toHaveClass(/flash/);
  // freeze the flash animation on its dim phase so the flash is visible
  await page.evaluate(() => document.getAnimations().forEach((a) => { a.pause(); a.currentTime = 150; }));
  await page.screenshot({ path: out('4-expired-flash-dim') });
  await page.evaluate(() => document.getAnimations().forEach((a) => { a.currentTime = 0; }));
  await page.screenshot({ path: out('4-expired-flash-lit') });

  await page.setViewportSize({ width: 820, height: 1180 });
  await tapFace(page, 1200); // reset
  await openPanel(page);
  await page.getByRole('button', { name: '8 min' }).click();
  await closePanel(page);
  await page.screenshot({ path: out('5-portrait') });
  await openPanel(page);
  await page.screenshot({ path: out('6-portrait-panel') });
});
