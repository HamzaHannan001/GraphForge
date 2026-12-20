import { WorkerPool } from './analysis/runner';
import { buildApp } from './app';
import { loadEnv } from './config/env';
import { connectDatabase } from './db/client';

const env = loadEnv();

if (env.DATABASE_URL === undefined) {
  console.error(
    'DATABASE_URL is not set. Copy .env.example to .env, then run `pnpm db:up` and `pnpm db:migrate`.',
  );
  process.exit(1);
}

const database = connectDatabase(env.DATABASE_URL);
// Analyses run on worker threads so a large graph does not block other requests.
const analysis = new WorkerPool();
const app = await buildApp({
  analysis,
  corsOrigin: env.CORS_ORIGIN,
  db: database.db,
  logger: env.NODE_ENV !== 'test',
});

try {
  await app.listen({ host: env.API_HOST, port: env.API_PORT });
} catch (error) {
  app.log.error(error);
  await database.close();
  process.exit(1);
}

// Finish in-flight requests and release database connections before exiting.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void app
      .close()
      .then(() => analysis.close())
      .then(() => database.close())
      .then(() => process.exit(0));
  });
}
