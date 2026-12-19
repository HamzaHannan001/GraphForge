import { defineConfig } from 'vitest/config';

// Unit tests for the web app's plain TypeScript (utils and composables).
// Pages and components are exercised in a real browser by the Playwright
// suite in tests/e2e.
export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
    setupFiles: ['tests/unit/setup.ts'],
  },
});
