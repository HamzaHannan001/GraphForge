import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The stress tests build graphs of up to 200,000 nodes. They take a
    // fraction of a second each on an idle machine, but Vitest's default of
    // 5 s is too tight on a busy one or a CI runner. A test that really hangs
    // still fails.
    testTimeout: 60_000,
  },
});
