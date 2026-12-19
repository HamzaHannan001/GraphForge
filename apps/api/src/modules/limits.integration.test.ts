import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app';
import type { DatabaseConnection } from '../db/client';
import { createTestDatabase } from '../db/test-database';
import { AppError } from '../errors';
import { benchmarkGraph } from './benchmarks/benchmarks.service';

// Limits that protect the server from oversized work. Found by sending large
// graphs through the running API: benchmarking a 50,000-node graph with the
// default settings kept the server busy, and unable to answer anything else,
// for 51 seconds.

const independent = (count: number) => ({
  nodes: Array.from({ length: count }, (_, index) => ({ id: `n${index}`, duration: 1 })),
  edges: [],
});

function catchError(run: () => unknown): AppError {
  try {
    run();
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
  throw new Error('Expected an AppError');
}

describe('benchmark size limit (service)', () => {
  // The limit is 400,000 runs x (nodes + edges).

  it('allows exactly the budget and refuses one run more', () => {
    const graph = independent(40_000); // 400,000 / 40,000 = 10 runs in total
    const allowed = benchmarkGraph(graph, { runs: 9, warmup: 1, algorithms: ['bfs'] });
    expect(allowed.rows).toHaveLength(1);
    expect(allowed.rows[0]).toMatchObject({ algorithm: 'bfs', runs: 9, nodeCount: 40_000 });

    const error = catchError(() =>
      benchmarkGraph(graph, { runs: 10, warmup: 1, algorithms: ['bfs'] }),
    );
    expect(error.statusCode).toBe(422);
    expect(error.code).toBe('BENCHMARK_TOO_LARGE');
    expect(error.details).toEqual({ maxTotalRuns: 10, requestedRuns: 11 });
    expect(error.message).toContain('at most 10 runs in total');
  });

  it('counts edges as well as nodes', () => {
    const nodes = Array.from({ length: 20_000 }, (_, index) => ({ id: `n${index}`, duration: 1 }));
    const edges = nodes.slice(1).map((node, index) => ({ from: nodes[index]!.id, to: node.id }));
    // 20,000 nodes + 19,999 edges: floor(400,000 / 39,999) = 10.
    const error = catchError(() => benchmarkGraph({ nodes, edges }, { runs: 11, warmup: 0 }));
    expect(error.details).toEqual({ maxTotalRuns: 10, requestedRuns: 11 });
  });

  it('refuses a graph too large for even one run, before doing any work', () => {
    const started = performance.now();
    const error = catchError(() => benchmarkGraph(independent(400_001), { runs: 1, warmup: 0 }));
    expect(error.code).toBe('BENCHMARK_TOO_LARGE');
    expect(error.details).toEqual({ maxTotalRuns: 0, requestedRuns: 1 });
    expect(error.message).toContain('too large to benchmark through the API');
    // Refused from the counts alone: the graph was not built or measured.
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('does not restrict small graphs', () => {
    const result = benchmarkGraph(independent(50), { runs: 30, warmup: 10, algorithms: ['dfs'] });
    expect(result.rows[0]!.runs).toBe(30);
  });
});

describe('limits over HTTP', () => {
  let database: DatabaseConnection;
  let app: FastifyInstance;
  let projectId: string;

  beforeAll(async () => {
    database = await createTestDatabase();
    app = await buildApp({ corsOrigin: 'http://localhost:3000', db: database.db });
    await app.ready();
    const created = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: { name: 'Limits' },
    });
    projectId = created.json().data.id;
  });

  afterAll(async () => {
    await app.close();
    await database.close();
  });

  it('answers 422 with the allowed number of runs when a benchmark is too large', async () => {
    // 10,001 nodes: floor(400,000 / 10,001) = 39 runs; the largest request is 30 + 10 = 40.
    const imported = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/graphs`,
      payload: independent(10_001),
    });
    expect(imported.statusCode).toBe(201);
    const graphId = imported.json().data.id;

    const refused = await app.inject({
      method: 'POST',
      url: `/api/graphs/${graphId}/benchmark`,
      payload: { runs: 30, warmup: 10 },
    });
    expect(refused.statusCode).toBe(422);
    expect(refused.json()).toMatchObject({
      success: false,
      error: {
        code: 'BENCHMARK_TOO_LARGE',
        details: { maxTotalRuns: 39, requestedRuns: 40 },
      },
    });

    const accepted = await app.inject({
      method: 'POST',
      url: `/api/graphs/${graphId}/benchmark`,
      payload: { runs: 2, warmup: 0, algorithms: ['bfs'] },
    });
    expect(accepted.statusCode).toBe(200);
  }, 60_000);

  it('refuses a request body above 10 MB with 413, in the usual envelope', async () => {
    const response = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/graphs`,
      headers: { 'content-type': 'application/json' },
      payload: `{"nodes":[{"id":"${'x'.repeat(10 * 1024 * 1024)}","duration":1}],"edges":[]}`,
    });
    expect(response.statusCode).toBe(413);
    expect(response.json()).toMatchObject({
      success: false,
      error: { code: 'FST_ERR_CTP_BODY_TOO_LARGE' },
    });
  });

  it('refuses a node id longer than 200 characters with 400, not a database error', async () => {
    // Ids are in a unique index, which cannot store very long values: before
    // this limit existed, such an import failed inside the database with 500.
    const importWithId = (id: string) =>
      app.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/graphs`,
        payload: { nodes: [{ id, duration: 1 }], edges: [] },
      });

    const refused = await importWithId('x'.repeat(201));
    expect(refused.statusCode).toBe(400);
    expect(refused.json().error.code).toBe('VALIDATION_ERROR');
    expect(JSON.stringify(refused.json().error)).toContain('at most 200 characters');

    // The longest allowed id, in characters that take 4 bytes each in UTF-8.
    const longest = '😀'.repeat(100);
    expect(longest).toHaveLength(200);
    const accepted = await importWithId(longest);
    expect(accepted.statusCode).toBe(201);
    const stored = await app.inject({
      method: 'GET',
      url: `/api/graphs/${accepted.json().data.id}`,
    });
    expect(stored.json().data.graph.nodes[0].id).toBe(longest);
  });
});

describe('input the database cannot store is refused with 400, not 500', () => {
  let database: DatabaseConnection;
  let app: FastifyInstance;
  let projectId: string;
  const NUL = String.fromCharCode(0);
  const HALF = String.fromCharCode(0xd83d);

  beforeAll(async () => {
    database = await createTestDatabase();
    app = await buildApp({ corsOrigin: 'http://localhost:3000', db: database.db });
    await app.ready();
    const created = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: { name: 'Text' },
    });
    projectId = created.json().data.id;
  });
  afterAll(async () => {
    await app.close();
    await database.close();
  });

  const importGraph = (node: object) =>
    app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/graphs`,
      payload: { nodes: [{ id: 'A', duration: 1, ...node }], edges: [] },
    });

  it.each([
    [
      'a NUL in a project name',
      () =>
        app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'a' + NUL + 'b' } }),
    ],
    ['a NUL in a node id', () => importGraph({ id: 'A' + NUL })],
    ['half an emoji as a node id', () => importGraph({ id: HALF })],
    ['a NUL in metadata', () => importGraph({ metadata: { note: NUL } })],
    ['half an emoji in a metadata key', () => importGraph({ metadata: { [HALF]: 1 } })],
    ['a duration above one billion', () => importGraph({ duration: 1e308 })],
  ])('%s', async (_name, send) => {
    const response = await send();
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION_ERROR');
  });

  it('stores ordinary Unicode and metadata unchanged', async () => {
    const id = 'mödule 😀';
    const metadata = { owner: 'team é', nested: { tags: ['a', 'b'], n: 1.5, none: null } };
    const imported = await importGraph({ id, metadata });
    expect(imported.statusCode).toBe(201);
    const stored = await app.inject({
      method: 'GET',
      url: `/api/graphs/${imported.json().data.id}`,
    });
    expect(stored.json().data.graph.nodes).toEqual([{ id, duration: 1, metadata }]);
  });
});
