import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BENCHMARK_CASES,
  buildReport,
  collectEnvironment,
  runBenchmarks,
} from '@graphforge/benchmarks';
import type { BenchmarkReport } from '@graphforge/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../app';
import type { DatabaseConnection } from '../../db/client';
import { createTestDatabase } from '../../db/test-database';

const specGraph = {
  nodes: [
    { id: 'DB', duration: 5 },
    { id: 'AUTH', duration: 8 },
    { id: 'DASH', duration: 10 },
    { id: 'ANALYTICS', duration: 12 },
    { id: 'REPORT', duration: 6 },
  ],
  edges: [
    { from: 'DB', to: 'AUTH' },
    { from: 'DB', to: 'ANALYTICS' },
    { from: 'AUTH', to: 'DASH' },
    { from: 'ANALYTICS', to: 'REPORT' },
  ],
};

const cyclicGraph = {
  nodes: ['A', 'B', 'C'].map((id) => ({ id, duration: 1 })),
  edges: [
    { from: 'A', to: 'B' },
    { from: 'B', to: 'C' },
    { from: 'C', to: 'A' },
  ],
};

const MISSING_ID = '00000000-0000-4000-8000-000000000000';
const CORS = 'http://localhost:3000';

/** A small real report, produced by the runner (never written by hand). */
function makeReport(): BenchmarkReport {
  const settings = {
    shapes: ['chain' as const, 'cyclic' as const],
    sizes: [30],
    warmupRuns: 0,
    measuredRuns: 1,
    seed: 1,
    workers: 8,
    memoryMeasured: false,
  };
  const outcome = runBenchmarks({ ...settings, algorithms: ['bfs', 'critical-path'] });
  return buildReport(settings, outcome, {
    environment: collectEnvironment(),
    generatedAt: new Date('2026-12-19T10:00:00.000Z'),
    totalSeconds: 1,
  });
}

let folder: string;
let reportPath: string;
let report: BenchmarkReport;
let database: DatabaseConnection;
let app: FastifyInstance;
let specId: string;
let cyclicId: string;
let emptyId: string;

async function post(url: string, payload?: unknown) {
  return app.inject({ method: 'POST', url, payload: payload as object | undefined });
}

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), 'graphforge-benchmarks-'));
  reportPath = join(folder, 'report.json');
  report = makeReport();
  writeFileSync(reportPath, JSON.stringify(report), 'utf8');

  database = await createTestDatabase();
  app = await buildApp({ corsOrigin: CORS, db: database.db, benchmarkResultsPath: reportPath });
  await app.ready();
  const project = (await post('/api/projects', { name: 'Benchmarks' })).json().data;
  const create = async (graph: unknown) =>
    (await post(`/api/projects/${project.id}/graphs`, graph)).json().data.id as string;
  specId = await create(specGraph);
  cyclicId = await create(cyclicGraph);
  emptyId = await create({ nodes: [], edges: [] });
});

afterAll(async () => {
  await app.close();
  await database.close();
  rmSync(folder, { recursive: true, force: true });
});

describe('GET /api/benchmarks', () => {
  it('serves the report file unchanged', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/benchmarks' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ success: true, data: JSON.parse(JSON.stringify(report)) });
    expect(response.json().data.rows).toHaveLength(3);
    expect(response.json().data.scheduling).toHaveLength(4);
  });

  it('says so when no results have been published, instead of inventing any', async () => {
    const other = await buildApp({
      corsOrigin: CORS,
      benchmarkResultsPath: join(folder, 'missing.json'),
    });
    const response = await other.inject({ method: 'GET', url: '/api/benchmarks' });
    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe('BENCHMARKS_NOT_AVAILABLE');
    const csv = await other.inject({ method: 'GET', url: '/api/benchmarks/csv' });
    expect(csv.statusCode).toBe(404);
    await other.close();
  });

  it.each([
    ['not json', '{ this is not json'],
    ['another document', JSON.stringify({ schemaVersion: 1, rows: 'none' })],
    ['a future version', JSON.stringify({ ...makeReport(), schemaVersion: 2 })],
  ])('rejects a file that is %s', async (_name, content) => {
    const path = join(folder, 'broken.json');
    writeFileSync(path, content, 'utf8');
    const other = await buildApp({ corsOrigin: CORS, benchmarkResultsPath: path });
    const response = await other.inject({ method: 'GET', url: '/api/benchmarks' });
    expect(response.statusCode).toBe(500);
    expect(response.json().error.code).toBe('BENCHMARKS_UNREADABLE');
    await other.close();
  });
});

describe('GET /api/benchmarks/csv', () => {
  it('downloads the timings by default', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/benchmarks/csv' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(response.headers['content-disposition']).toBe(
      'attachment; filename="graphforge-benchmark-timings.csv"',
    );
    const lines = response.body.trimEnd().split('\r\n');
    expect(lines).toHaveLength(1 + report.rows.length);
    expect(lines[0]!.startsWith('algorithm,expected_complexity,shape,nodes,edges,runs,')).toBe(
      true,
    );
    expect(lines[1]!.startsWith('bfs,O(V + E),chain,30,29,1,')).toBe(true);
  });

  it('downloads the scheduling comparison', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/benchmarks/csv?table=scheduling',
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-disposition']).toContain(
      'graphforge-benchmark-scheduling.csv',
    );
    const lines = response.body.trimEnd().split('\r\n');
    expect(lines).toHaveLength(1 + report.scheduling.length);
    expect(lines[1]!.startsWith('chain,30,29,sequential,1,')).toBe(true);
  });

  it('rejects an unknown table', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/benchmarks/csv?table=secrets' });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION_ERROR');
  });
});

describe('POST /api/graphs/:id/benchmark', () => {
  it('times every algorithm on a stored graph with the default settings', async () => {
    const response = await post(`/api/graphs/${specId}/benchmark`, {});
    expect(response.statusCode).toBe(200);
    const { data } = response.json();
    expect(data).toMatchObject({
      nodeCount: 5,
      edgeCount: 4,
      cyclic: false,
      warmupRuns: 2,
      measuredRuns: 10,
      skipped: [],
    });
    expect(data.rows.map((row: { algorithm: string }) => row.algorithm)).toEqual(
      BENCHMARK_CASES.map((benchmarkCase) => benchmarkCase.id),
    );
    for (const row of data.rows) {
      expect(row).toMatchObject({ nodeCount: 5, edgeCount: 4, runs: 10, retainedHeapKb: null });
      expect(row.minMs).toBeGreaterThanOrEqual(0);
      expect(row.minMs).toBeLessThanOrEqual(row.medianMs);
      expect(row.medianMs).toBeLessThanOrEqual(row.maxMs);
    }
    expect(data.environment.node).toBe(process.version);
  });

  it('accepts a request without a body', async () => {
    const response = await app.inject({ method: 'POST', url: `/api/graphs/${specId}/benchmark` });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.measuredRuns).toBe(10);
  });

  it('measures only what was asked for', async () => {
    const response = await post(`/api/graphs/${specId}/benchmark`, {
      runs: 3,
      warmup: 0,
      algorithms: ['dfs', 'bfs'],
    });
    const { data } = response.json();
    expect(
      data.rows.map((row: { algorithm: string; runs: number }) => [row.algorithm, row.runs]),
    ).toEqual([
      ['dfs', 3],
      ['bfs', 3],
    ]);
    expect(data.warmupRuns).toBe(0);
  });

  it('skips the algorithms that need an acyclic graph, and names them', async () => {
    const response = await post(`/api/graphs/${cyclicId}/benchmark`, { runs: 1, warmup: 0 });
    expect(response.statusCode).toBe(200);
    const { data } = response.json();
    expect(data.cyclic).toBe(true);
    expect(data.skipped).toEqual(BENCHMARK_CASES.filter((c) => !c.acceptsCyclic).map((c) => c.id));
    expect(data.rows).toHaveLength(BENCHMARK_CASES.filter((c) => c.acceptsCyclic).length);
  });

  it('rejects an unknown algorithm and out-of-range counts', async () => {
    const unknown = await post(`/api/graphs/${specId}/benchmark`, { algorithms: ['quicksort'] });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json().error.details[0].message).toContain('Unknown algorithm: quicksort');
    for (const body of [
      { runs: 31 },
      { runs: 0 },
      { warmup: 11 },
      { runs: 2.5 },
      { algorithms: [] },
    ]) {
      const response = await post(`/api/graphs/${specId}/benchmark`, body);
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('refuses an empty graph: there is nothing to measure', async () => {
    const response = await post(`/api/graphs/${emptyId}/benchmark`, {});
    expect(response.statusCode).toBe(422);
    expect(response.json().error.code).toBe('EMPTY_GRAPH');
  });

  it('returns 404 for a graph that does not exist', async () => {
    const response = await post(`/api/graphs/${MISSING_ID}/benchmark`, {});
    expect(response.statusCode).toBe(404);
  });
});
