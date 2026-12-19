import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { MIGRATIONS_FOLDER, type DatabaseConnection } from './client';
import * as schema from './schema';

/**
 * A fresh, empty PostgreSQL database running inside the test process (PGlite).
 * The real migrations are applied to it, so tests exercise the same schema,
 * constraints and SQL as production without needing Docker.
 */
export async function createTestDatabase(): Promise<DatabaseConnection> {
  const client = new PGlite();
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  return { db, close: () => client.close() };
}
