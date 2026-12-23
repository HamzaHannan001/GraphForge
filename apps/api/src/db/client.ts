import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import pg from 'pg';
import * as schema from './schema';

/**
 * Driver-independent database type. Repositories depend on this, so the same
 * code runs on PostgreSQL in production and on an in-process PostgreSQL
 * (PGlite) in tests.
 */
export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;

/** Folder containing the generated SQL migrations. */
// From import.meta.url rather than import.meta.dirname, which is undefined once
// a bundler (the Nuxt server on Vercel) inlines this module.
export const MIGRATIONS_FOLDER = fileURLToPath(new URL('../../drizzle', import.meta.url));

export interface DatabaseConnection {
  db: Database;
  close: () => Promise<void>;
}

export function connectDatabase(connectionString: string): DatabaseConnection {
  const pool = new pg.Pool({ connectionString });
  // The pool emits 'error' when an idle connection is lost (the database
  // restarted, a network drop). Without a listener Node treats that as an
  // uncaught exception and the API process exits. The pool has already
  // discarded the connection and opens a new one for the next query.
  pool.on('error', (error) => {
    console.error('Lost an idle database connection:', error.message);
  });
  const db = drizzle(pool, { schema });
  return { db, close: () => pool.end() };
}

/** Applies any migrations that have not been run yet. */
export async function runMigrations(connectionString: string): Promise<void> {
  const pool = new pg.Pool({ connectionString, max: 1 });
  try {
    await migrate(drizzle(pool), { migrationsFolder: MIGRATIONS_FOLDER });
  } finally {
    await pool.end();
  }
}
