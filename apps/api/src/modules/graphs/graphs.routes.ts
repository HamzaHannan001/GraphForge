import { buildGraph, type Graph } from '@graphforge/algorithms';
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
import type { Database } from '../../db/client';
import { AppError } from '../../errors';
import { ok, parseInput } from '../../http';
import {
  analyseCriticalPath,
  analyseCycles,
  analyseTopologicalSort,
  analyseTraversal,
  analyseOverview,
  analyseValidation,
} from '../analysis/analysis.service';
import { benchmarkGraph } from '../benchmarks/benchmarks.service';
import {
  analyseIncremental,
  analyseScaling,
  analyseSimulation,
  analyseWhatIf,
} from '../optimizer/optimizer.service';
import { getGraphVersion } from './graphs.repository';

export async function graphRoutes(app: FastifyInstance, options: { db: Database }) {
  const { db } = options;

  async function loadVersion(params: unknown): Promise<GraphVersionDetail> {
    const { id } = parseInput(idParamSchema, params);
    const version = await getGraphVersion(db, id);
    if (version === null) {
      throw AppError.notFound('Graph');
    }
    return version;
  }

  /** Loads a stored graph and hands it to the algorithm engine. */
  async function loadGraph(params: unknown): Promise<Graph> {
    return buildGraph((await loadVersion(params)).graph);
  }

  // Retrieve a graph version. Its `graph` field is the export document.
  app.get('/api/graphs/:id', async (request) => ok(await loadVersion(request.params)));

  app.post('/api/graphs/:id/validate', async (request) => {
    const version = await loadVersion(request.params);
    const validation = analyseValidation(version.graph);
    const overview = validation.valid ? analyseOverview(buildGraph(version.graph)) : null;
    return ok({
      ...validation,
      statistics: overview?.statistics ?? null,
      levels: overview?.levels ?? null,
    });
  });

  app.post('/api/graphs/:id/traverse', async (request) => {
    const { algorithm, start } = parseInput(traverseRequestSchema, request.body);
    const graph = await loadGraph(request.params);
    return ok(analyseTraversal(graph, algorithm, start));
  });

  app.post('/api/graphs/:id/topological-sort', async (request) =>
    ok(analyseTopologicalSort(await loadGraph(request.params))),
  );

  app.post('/api/graphs/:id/cycles', async (request) =>
    ok(analyseCycles(await loadGraph(request.params))),
  );

  app.post('/api/graphs/:id/critical-path', async (request) =>
    ok(analyseCriticalPath(await loadGraph(request.params))),
  );

  // Schedule the graph on a number of workers with one or more strategies.
  app.post('/api/graphs/:id/simulate', async (request) => {
    const body = parseInput(simulateRequestSchema, request.body);
    const graph = await loadGraph(request.params);
    return ok(analyseSimulation(graph, body));
  });

  // Makespan against worker count. Many schedules, so it is requested separately.
  app.post('/api/graphs/:id/scaling', async (request) => {
    const body = parseInput(scalingRequestSchema, request.body);
    const graph = await loadGraph(request.params);
    return ok(analyseScaling(graph, body));
  });

  // What must be rebuilt after some nodes change, and how much time that saves.
  app.post('/api/graphs/:id/incremental', async (request) => {
    const body = parseInput(incrementalRequestSchema, request.body);
    const graph = await loadGraph(request.params);
    return ok(analyseIncremental(graph, body));
  });

  // Compare the schedule under two configurations; the stored graph is not changed.
  app.post('/api/graphs/:id/what-if', async (request) => {
    const body = parseInput(whatIfRequestSchema, request.body);
    const graph = await loadGraph(request.params);
    return ok(analyseWhatIf(graph, body));
  });

  // Time the algorithms on this graph, inside the server process (no HTTP or database time).
  app.post('/api/graphs/:id/benchmark', async (request) => {
    const body = parseInput(graphBenchmarkRequestSchema, request.body);
    const version = await loadVersion(request.params);
    return ok(benchmarkGraph(version.graph, body));
  });
}
