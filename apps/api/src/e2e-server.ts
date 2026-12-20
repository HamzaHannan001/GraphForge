import { WorkerPool } from './analysis/runner';
import { buildApp } from './app';
import { loadEnv } from './config/env';
import { createTestDatabase } from './db/test-database';

// The real API on an empty in-process PostgreSQL (PGlite), for end-to-end
// tests of the web app. Same routes, schema and SQL as production; nothing is
// stored on disk and no Docker container is needed. Not for production use:
// every restart begins with an empty database.

const env = loadEnv();
const database = await createTestDatabase();
// Analyses run on worker threads so a large graph does not block other requests.
const analysis = new WorkerPool();
const app = await buildApp({
  analysis,
  corsOrigin: env.CORS_ORIGIN,
  db: database.db,
  logger: false,
});

await app.listen({ host: env.API_HOST, port: env.API_PORT });
console.log(`E2E API listening on http://${env.API_HOST}:${env.API_PORT} (in-memory database)`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void app
      .close()
      .then(() => analysis.close())
      .then(() => database.close())
      .then(() => process.exit(0));
  });
}
