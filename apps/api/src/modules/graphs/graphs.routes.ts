import {
  graphBenchmarkRequestSchema,
  idParamSchema,
  scalingRequestSchema,
  incrementalRequestSchema,
  simulateRequestSchema,
  traverseRequestSchema,
  whatIfRequestSchema,
  type GraphVersionDetail,
} from '@graphforge/shared';
import type { FastifyInstance } from 'fastify';
import type { AnalysisRunner } from '../../analysis/runner';
import type { Database } from '../../db/client';
import { AppError } from '../../errors';
import { ok, parseInput } from '../../http';
import { getGraphVersion } from './graphs.repository';

export async function graphRoutes(
  app: FastifyInstance,
  options: { db: Database; analysis: AnalysisRunner },
) {
  const { db, analysis } = options;

  async function loadVersion(params: unknown): Promise<GraphVersionDetail> {
    const { id } = parseInput(idParamSchema, params);
    const version = await getGraphVersion(db, id);
    if (version === null) {
      throw AppError.notFound('Graph');
    }
    return version;
  }

  /** Loads a stored graph; its analysis runs on the analysis runner (a worker thread). */
  async function graphOf(params: unknown) {
    return (await loadVersion(params)).graph;
  }

  // Retrieve a graph version. Its `graph` field is the export document.
  app.get('/api/graphs/:id', async (request) => ok(await loadVersion(request.params)));

  app.post('/api/graphs/:id/validate', async (request) =>
    ok(await analysis.run({ kind: 'validate', graph: await graphOf(request.params) })),
  );

  app.post('/api/graphs/:id/traverse', async (request) => {
    const { algorithm, start } = parseInput(traverseRequestSchema, request.body);
    const graph = await graphOf(request.params);
    return ok(await analysis.run({ kind: 'traverse', graph, algorithm, start }));
  });

  app.post('/api/graphs/:id/topological-sort', async (request) =>
    ok(await analysis.run({ kind: 'topological-sort', graph: await graphOf(request.params) })),
  );

  app.post('/api/graphs/:id/cycles', async (request) =>
    ok(await analysis.run({ kind: 'cycles', graph: await graphOf(request.params) })),
  );

  app.post('/api/graphs/:id/critical-path', async (request) =>
    ok(await analysis.run({ kind: 'critical-path', graph: await graphOf(request.params) })),
  );

  // Schedule the graph on a number of workers with one or more strategies.
  app.post('/api/graphs/:id/simulate', async (request) => {
    const body = parseInput(simulateRequestSchema, request.body);
    const graph = await graphOf(request.params);
    return ok(await analysis.run({ kind: 'simulate', graph, request: body }));
  });

  // Makespan against worker count. Many schedules, so it is requested separately.
  app.post('/api/graphs/:id/scaling', async (request) => {
    const body = parseInput(scalingRequestSchema, request.body);
    const graph = await graphOf(request.params);
    return ok(await analysis.run({ kind: 'scaling', graph, request: body }));
  });

  // What must be rebuilt after some nodes change, and how much time that saves.
  app.post('/api/graphs/:id/incremental', async (request) => {
    const body = parseInput(incrementalRequestSchema, request.body);
    const graph = await graphOf(request.params);
    return ok(await analysis.run({ kind: 'incremental', graph, request: body }));
  });

  // Compare the schedule under two configurations; the stored graph is not changed.
  app.post('/api/graphs/:id/what-if', async (request) => {
    const body = parseInput(whatIfRequestSchema, request.body);
    const graph = await graphOf(request.params);
    return ok(await analysis.run({ kind: 'what-if', graph, request: body }));
  });

  // Time the algorithms on this graph, inside the server (no HTTP or database time).
  app.post('/api/graphs/:id/benchmark', async (request) => {
    const body = parseInput(graphBenchmarkRequestSchema, request.body);
    const graph = await graphOf(request.params);
    return ok(await analysis.run({ kind: 'benchmark', graph, request: body }));
  });
}
