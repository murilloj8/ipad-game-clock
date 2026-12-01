import { expect } from '@playwright/test';

export const display = (page) => page.locator('#clock');
export const expectDisplay = (page, text) => expect(display(page)).toHaveAttribute('data-display', text);
export const expectState = (page, state) => expect(page.locator('body')).toHaveAttribute('data-state', state);

export async function openPanel(page) {
  // While open, the panel covers the gear, so only click it when closed.
  if (!(await page.locator('#panel').isVisible())) await page.locator('#gear').click();
  await expect(page.locator('#panel')).toBeVisible();
}

export async function setCustom(page, min, sec) {
  await openPanel(page);
  await page.locator('#min').fill(String(min));
  await page.locator('#sec').fill(String(sec));
  await page.locator('#set').click();
}

/** Tap the clock face (pointer down + up in the middle of the screen). */
export async function tapFace(page, holdMs = 0) {
  const { width, height } = page.viewportSize();
  await page.mouse.move(width / 2, height / 2);
  await page.mouse.down();
  if (holdMs) await page.waitForTimeout(holdMs);
  await page.mouse.up();
}

export async function closePanel(page) {
  await page.locator('#close').click();
  await expect(page.locator('#panel')).toBeHidden();
}
