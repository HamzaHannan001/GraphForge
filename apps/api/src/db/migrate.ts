import { loadEnv } from '../config/env';
import { runMigrations } from './client';

// CLI entry point: `pnpm db:migrate`
const env = loadEnv();
if (env.DATABASE_URL === undefined) {
  console.error('DATABASE_URL is not set. Copy .env.example to .env first.');
  process.exit(1);
}
await runMigrations(env.DATABASE_URL);
console.log('Migrations applied.');
