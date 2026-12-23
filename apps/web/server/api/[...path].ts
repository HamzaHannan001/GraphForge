import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '@graphforge/api/app';
import { connectDatabase } from '@graphforge/api/db';

/**
 * Serves the GraphForge REST API (the Fastify app in apps/api) from this
 * Nuxt server, so a single deployment, such as one Vercel project, holds both
 * the interface and the API. Every API route already starts with /api.
 *
 * Locally the API usually runs on its own (`pnpm dev:api`) and the browser
 * calls it there; this route only answers when DATABASE_URL is set for the
 * Nuxt server.
 */

type ApiApp = Awaited<ReturnType<typeof buildApp>>;

let app: Promise<ApiApp> | undefined;

/** Writes the bundled benchmark report to a file, the form the API reads. */
async function benchmarkReportPath(): Promise<string | undefined> {
  const report = await useStorage('assets:benchmarks').getItem('benchmark-results.json');
  if (report === null) return undefined;
  const path = join(tmpdir(), 'graphforge-benchmark-results.json');
  await writeFile(path, typeof report === 'string' ? report : JSON.stringify(report));
  return path;
}

async function createApp(databaseUrl: string): Promise<ApiApp> {
  const instance = await buildApp({
    // Same origin as the interface, so CORS only matters for other callers.
    corsOrigin: process.env.CORS_ORIGIN ?? '*',
    db: connectDatabase(databaseUrl).db,
    benchmarkResultsPath: await benchmarkReportPath(),
    // Analyses run inline: a serverless function has no long-lived worker pool.
    logger: false,
  });
  await instance.ready();
  return instance;
}

export default defineEventHandler(async (event) => {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    setResponseStatus(event, 503);
    return {
      success: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: 'The API is not configured: set DATABASE_URL for this deployment.',
      },
    };
  }

  // Built once per server instance and reused by later requests.
  app ??= createApp(databaseUrl).catch((error: unknown) => {
    app = undefined;
    throw error;
  });
  const fastify = await app;

  const { req, res } = event.node;
  await new Promise<void>((resolve, reject) => {
    res.once('finish', resolve);
    res.once('close', resolve);
    res.once('error', reject);
    fastify.routing(req, res);
  });
});
