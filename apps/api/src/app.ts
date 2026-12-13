import cors from '@fastify/cors';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import type { ApiFailure } from '@graphforge/shared';
import { healthRoutes } from './modules/health/health.routes';

export interface BuildAppOptions {
  /** Origin allowed to call the API from a browser. */
  corsOrigin: string;
  /** Enable request logging (off in tests to keep output readable). */
  logger?: boolean;
}

/**
 * Builds the Fastify application without starting a network listener.
 * Keeping construction separate from `listen()` lets tests exercise the
 * real app in-process through `app.inject()`.
 */
export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.logger ?? false });

  await app.register(cors, { origin: options.corsOrigin });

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

  app.setErrorHandler((error: FastifyError, request, reply) => {
    const statusCode =
      error.statusCode !== undefined && error.statusCode >= 400 ? error.statusCode : 500;
    if (statusCode >= 500) {
      request.log.error(error);
    }
    const body: ApiFailure = {
      success: false,
      error: {
        code: statusCode >= 500 ? 'INTERNAL_ERROR' : (error.code ?? 'BAD_REQUEST'),
        // Never leak internal error details to clients.
        message: statusCode >= 500 ? 'Internal server error' : error.message,
      },
    };
    return reply.status(statusCode).send(body);
  });

  await app.register(healthRoutes);

  return app;
}
