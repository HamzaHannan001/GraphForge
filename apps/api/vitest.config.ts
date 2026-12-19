import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Each integration test file starts its own in-process PostgreSQL (PGlite)
    // and applies the migrations. That takes about a second on a fast machine
    // but several on a busy one or a CI runner, so the defaults (10 s for
    // hooks, 5 s for tests) are too tight.
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
});
