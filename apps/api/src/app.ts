import compress from '@fastify/compress';
import cors from '@fastify/cors';
import Fastify, { type FastifyInstance } from 'fastify';
import type { ApiFailure } from '@graphforge/shared';
import { inlineRunner, type AnalysisRunner } from './analysis/runner';
import type { Database } from './db/client';
import { toErrorResponse } from './errors';
import { benchmarkRoutes } from './modules/benchmarks/benchmarks.routes';
import { DEFAULT_RESULTS_PATH } from './modules/benchmarks/benchmarks.service';
import { graphRoutes } from './modules/graphs/graphs.routes';
import { healthRoutes } from './modules/health/health.routes';
import { projectRoutes } from './modules/projects/projects.routes';
import { versionRoutes } from './modules/versions/versions.routes';
import { dashboardRoutes } from './modules/reports/dashboard.routes';

export interface BuildAppOptions {
  /** Origin allowed to call the API from a browser. */
  corsOrigin: string;
  /**
   * Database to serve project and graph routes from. When omitted, only the
   * routes that need no storage (health) are registered.
   */
  db?: Database;
  /** Benchmark report to serve. Defaults to the file `pnpm benchmark` writes. */
  benchmarkResultsPath?: string;
  /**
   * Where graph analyses run. Servers pass a `WorkerPool` so long analyses do
   * not block other requests; defaults to the calling thread (tests).
   */
  analysis?: AnalysisRunner;
  /** Enable request logging (off in tests to keep output readable). */
  logger?: boolean;
}

/**
 * Builds the Fastify application without starting a network listener.
 * Keeping construction separate from `listen()` lets tests exercise the
 * real app in-process through `app.inject()`.
 */
export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? false,
    // A 25,000-node graph document is a few megabytes of JSON.
    bodyLimit: 10 * 1024 * 1024,
  });

  // Analysis answers on large graphs are big JSON documents (a simulation of a
  // 25,000-node graph is ~8.5 MB, every task of four schedules); compressed
  // they shrink by roughly 90%. Small answers are left as they are.
  await app.register(compress, { threshold: 4096, encodings: ['br', 'gzip', 'deflate'] });

  // PATCH and DELETE are not CORS-safelisted, so they must be allowed explicitly.
  await app.register(cors, {
    origin: options.corsOrigin,
    methods: ['GET', 'HEAD', 'POST', 'PATCH', 'DELETE'],
    exposedHeaders: ['x-total-count'],
  });

  // Every error leaves the API in the same JSON envelope.
  app.setNotFoundHandler((request, reply) => {
    const body: ApiFailure = {
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: `Route ${request.method} ${request.url} not found`,
      },
    };
    return reply.status(404).send(body);
  });

  app.setErrorHandler((error, request, reply) => {
    const { statusCode, body } = toErrorResponse(error);
    if (statusCode >= 500) {
      request.log.error(error);
    }
    return reply.status(statusCode).send(body);
  });

  await app.register(healthRoutes);
  await app.register(benchmarkRoutes, {
    resultsPath: options.benchmarkResultsPath ?? DEFAULT_RESULTS_PATH,
  });
  if (options.db !== undefined) {
    await app.register(projectRoutes, { db: options.db });
    await app.register(graphRoutes, { db: options.db, analysis: options.analysis ?? inlineRunner });
    await app.register(dashboardRoutes, { db: options.db });
    await app.register(versionRoutes, {
      db: options.db,
      analysis: options.analysis ?? inlineRunner,
    });
  }

  return app;
}
