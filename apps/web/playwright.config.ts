import { defineConfig } from '@playwright/test';

// End-to-end tests: the built web app in a real browser, talking to the real
// API on an in-memory database. Run with `pnpm test:e2e` (builds first).

const API_PORT = 4100;
const WEB_PORT = 3100;
export const API_URL = `http://127.0.0.1:${API_PORT}`;
const WEB_URL = `http://127.0.0.1:${WEB_PORT}`;

// On Windows the installed Microsoft Edge is used, so no browser download is
// needed. Elsewhere (CI) Playwright's own Chromium is used:
// `pnpm exec playwright install chromium`. PLAYWRIGHT_CHANNEL overrides both.
const channel =
  process.env.PLAYWRIGHT_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined);

export default defineConfig({
  testDir: 'tests/e2e',
  // The tests share one database, and the dashboard shows totals across it.
  fullyParallel: false,
  workers: 1,
  forbidOnly: process.env.CI !== undefined,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  outputDir: 'test-results',
  use: {
    baseURL: WEB_URL,
    browserName: 'chromium',
    channel,
    viewport: { width: 1400, height: 1000 },
    testIdAttribute: 'data-test',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'pnpm --filter @graphforge/api start:e2e',
      url: `${API_URL}/api/health`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        API_HOST: '127.0.0.1',
        API_PORT: String(API_PORT),
        CORS_ORIGIN: WEB_URL,
        NODE_ENV: 'test',
      },
    },
    {
      command: 'node .output/server/index.mjs',
      url: WEB_URL,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        HOST: '127.0.0.1',
        PORT: String(WEB_PORT),
        NUXT_PUBLIC_API_BASE: API_URL,
      },
    },
  ],
});
