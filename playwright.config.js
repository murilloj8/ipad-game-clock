import { defineConfig } from '@playwright/test';

// BASE_URL lets the suite run against a deployed site, e.g.
// BASE_URL=https://murilloj8.github.io/ipad-game-clock/ npm run test:e2e
const baseURL = process.env.BASE_URL ?? 'http://127.0.0.1:4173/';

const ipad = {
  browserName: 'webkit',
  viewport: { width: 1180, height: 820 }, // iPad Air / iPad 10th gen, landscape
  deviceScaleFactor: 2,
  hasTouch: true,
  baseURL,
};

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'webkit-ipad', use: ipad, testIgnore: /screenshots\.spec/ },
    { name: 'screenshots', use: ipad, testMatch: /screenshots\.spec/ },
  ],
  webServer: process.env.BASE_URL ? undefined : {
    command: 'node scripts/serve.mjs 4173',
    url: 'http://127.0.0.1:4173/',
    reuseExistingServer: !process.env.CI,
  },
});
