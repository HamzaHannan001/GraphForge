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

// S1 and S2 are independent; X is short but unlocks the long task Y.
const hiddenChain = {
  nodes: [
    { id: 'S1', duration: 2 },
    { id: 'S2', duration: 2 },
    { id: 'X', duration: 1 },
    { id: 'Y', duration: 10 },
  ],
  edges: [{ from: 'X', to: 'Y' }],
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

let database: DatabaseConnection;
let app: FastifyInstance;
let specId: string;
let chainId: string;
let cyclicId: string;
let emptyId: string;

async function post(url: string, payload?: unknown) {
  return app.inject({ method: 'POST', url, payload: payload as object | undefined });
}

beforeAll(async () => {
  database = await createTestDatabase();
  app = await buildApp({ corsOrigin: 'http://localhost:3000', db: database.db });
  await app.ready();
  const project = (await post('/api/projects', { name: 'Optimizer' })).json().data;
  const create = async (graph: unknown) =>
    (await post(`/api/projects/${project.id}/graphs`, graph)).json().data.id as string;
  specId = await create(specGraph);
  chainId = await create(hiddenChain);
  cyclicId = await create(cyclicGraph);
  emptyId = await create({ nodes: [], edges: [] });
});

afterAll(async () => {
  await app.close();
  await database.close();
});

describe('POST /api/graphs/:id/simulate', () => {
  it('compares all strategies by default', async () => {
    const response = await post(`/api/graphs/${chainId}/simulate`, { workers: 2 });
    expect(response.statusCode).toBe(200);
    const { data } = response.json();
    expect(data.workers).toBe(2);
    expect(data.scaling).toBeNull();
    expect(
      data.results.map((r: { strategy: string; metrics: { makespan: number } }) => [
        r.strategy,
        r.metrics.makespan,
      ]),
    ).toEqual([
      ['sequential', 15],
      ['fifo', 13],
      ['critical-path-first', 11],
      ['longest-processing-time', 13],
    ]);
    expect(data.best).toBe('critical-path-first');
    expect(data.results[0].workers).toBe(1);
  });

  it('returns the timeline and metrics of a schedule', async () => {
    const response = await post(`/api/graphs/${specId}/simulate`, {
      workers: 2,
      strategies: ['fifo'],
    });
    const result = response.json().data.results[0];
    expect(result.tasks).toEqual([
      { id: 'DB', worker: 0, duration: 5, readyAt: 0, start: 0, finish: 5 },
      { id: 'AUTH', worker: 0, duration: 8, readyAt: 5, start: 5, finish: 13 },
      { id: 'ANALYTICS', worker: 1, duration: 12, readyAt: 5, start: 5, finish: 17 },
      { id: 'DASH', worker: 0, duration: 10, readyAt: 13, start: 13, finish: 23 },
      { id: 'REPORT', worker: 1, duration: 6, readyAt: 17, start: 17, finish: 23 },
    ]);
    expect(result.metrics).toMatchObject({
      makespan: 23,
      totalWork: 41,
      criticalPathLength: 23,
      lowerBound: 23,
      gapToLowerBound: 0,
      totalIdleTime: 5,
      peakParallelism: 2,
    });
    expect(result.workerUsage).toEqual([
      { worker: 0, taskCount: 3, busyTime: 23, idleTime: 0, utilization: 1 },
      { worker: 1, taskCount: 2, busyTime: 18, idleTime: 5, utilization: 18 / 23 },
    ]);
  });

  it('adds worker scaling when asked', async () => {
    const response = await post(`/api/graphs/${specId}/simulate`, {
      workers: 2,
      strategies: ['fifo', 'critical-path-first'],
      scalingUpTo: 3,
    });
    expect(response.json().data.scaling).toEqual([
      { strategy: 'fifo', makespans: [41, 23, 23] },
      { strategy: 'critical-path-first', makespans: [41, 23, 23] },
    ]);
  });

  it('handles an empty graph', async () => {
    const response = await post(`/api/graphs/${emptyId}/simulate`, { workers: 4 });
    expect(response.statusCode).toBe(200);
    const { data } = response.json();
    expect(data.results).toHaveLength(4);
    expect(data.results[1].tasks).toEqual([]);
    expect(data.results[1].metrics.makespan).toBe(0);
  });

  it('returns 409 for a cyclic graph', async () => {
    const response = await post(`/api/graphs/${cyclicId}/simulate`, { workers: 2 });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe('CYCLE_DETECTED');
    expect(response.json().error.details).toEqual({ unprocessed: ['A', 'B', 'C'] });
  });

  it('returns 400 for an invalid request', async () => {
    const invalid = [
      {},
      { workers: 0 },
      { workers: 2.5 },
      { workers: 65 },
      { workers: '2' },
      { workers: 2, strategies: [] },
      { workers: 2, strategies: ['fastest'] },
      { workers: 2, strategies: ['fifo', 'fifo'] },
      { workers: 2, scalingUpTo: 0 },
      { workers: 2, scalingUpTo: 100 },
    ];
    for (const body of invalid) {
      const response = await post(`/api/graphs/${specId}/simulate`, body);
      expect(response.statusCode, JSON.stringify(body)).toBe(400);
      expect(response.json().error.code).toBe('VALIDATION_ERROR');
    }
    expect((await post(`/api/graphs/${specId}/simulate`)).statusCode).toBe(400);
  });

  it('returns 404 for an unknown graph and 400 for a malformed id', async () => {
    expect((await post(`/api/graphs/${MISSING_ID}/simulate`, { workers: 2 })).statusCode).toBe(404);
    expect((await post('/api/graphs/nope/simulate', { workers: 2 })).statusCode).toBe(400);
  });
});

describe('POST /api/graphs/:id/incremental', () => {
  it('reports what a change invalidates and what it saves', async () => {
    const response = await post(`/api/graphs/${specId}/incremental`, {
      changed: ['AUTH'],
      workers: 2,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data).toEqual({
      changed: ['AUTH'],
      affected: [
        { id: 'AUTH', duration: 8, reason: 'changed', distance: 0 },
        { id: 'DASH', duration: 10, reason: 'downstream', distance: 1 },
      ],
      unaffected: ['DB', 'ANALYTICS', 'REPORT'],
      full: { taskCount: 5, totalWork: 41, makespan: 23 },
      incremental: { taskCount: 2, totalWork: 18, makespan: 18, criticalPathLength: 18 },
      savings: { tasksSkipped: 3, workSaved: 23, timeSaved: 5, timeSavedFraction: 5 / 23 },
      workers: 2,
      strategy: 'critical-path-first',
      tasks: [
        { id: 'AUTH', worker: 0, duration: 8, readyAt: 0, start: 0, finish: 8 },
        { id: 'DASH', worker: 0, duration: 10, readyAt: 8, start: 8, finish: 18 },
      ],
      highlight: { nodes: ['AUTH', 'DASH'], edges: [{ from: 'AUTH', to: 'DASH' }] },
    });
  });

  it('defaults to one worker, and accepts several changed nodes and duplicates', async () => {
    const response = await post(`/api/graphs/${specId}/incremental`, {
      changed: ['ANALYTICS', 'AUTH', 'AUTH'],
    });
    const { data } = response.json();
    expect(data.workers).toBe(1);
    expect(data.changed).toEqual(['AUTH', 'ANALYTICS']);
    expect(data.affected.map((node: { id: string }) => node.id)).toEqual([
      'AUTH',
      'ANALYTICS',
      'DASH',
      'REPORT',
    ]);
    expect(data.full.makespan).toBe(41);
    expect(data.incremental.makespan).toBe(36);
    expect(data.savings.timeSaved).toBe(5);
  });

  it('returns 404 for an unknown node and 409 for a cyclic graph', async () => {
    const unknown = await post(`/api/graphs/${specId}/incremental`, { changed: ['GHOST'] });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json().error.code).toBe('VERTEX_NOT_FOUND');
    const cyclic = await post(`/api/graphs/${cyclicId}/incremental`, { changed: ['A'] });
    expect(cyclic.statusCode).toBe(409);
    expect(cyclic.json().error.code).toBe('CYCLE_DETECTED');
  });

  it('returns 400 for an invalid request', async () => {
    const invalid = [
      {},
      { changed: [] },
      { changed: 'AUTH' },
      { changed: ['  '] },
      { changed: ['AUTH'], workers: 0 },
      { changed: ['AUTH'], strategy: 'magic' },
    ];
    for (const body of invalid) {
      const response = await post(`/api/graphs/${specId}/incremental`, body);
      expect(response.statusCode, JSON.stringify(body)).toBe(400);
    }
  });

  it('returns 404 for an unknown graph', async () => {
    const response = await post(`/api/graphs/${MISSING_ID}/incremental`, { changed: ['A'] });
    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe('NOT_FOUND');
  });
});

describe('POST /api/graphs/:id/what-if', () => {
  const cpf2 = { workers: 2, strategy: 'critical-path-first' };

  it('compares a slower task against the stored graph', async () => {
    const response = await post(`/api/graphs/${specId}/what-if`, {
      baseline: cpf2,
      scenario: { ...cpf2, durations: [{ id: 'ANALYTICS', duration: 20 }] },
    });
    expect(response.statusCode).toBe(200);
    const { data } = response.json();
    expect(data.baseline.metrics.makespan).toBe(23);
    expect(data.modified.metrics.makespan).toBe(31);
    expect(data.delta).toMatchObject({ makespan: 8, totalWork: 8, criticalPathLength: 8 });
    expect(data.criticalPath).toEqual({
      before: ['DB', 'AUTH', 'DASH'],
      after: ['DB', 'ANALYTICS', 'REPORT'],
      changed: true,
    });
    expect(data.changedDurations).toEqual(['ANALYTICS']);
    expect(data.differenceCount).toBe(data.differences.length);
    // Largest finish shift first.
    expect(
      data.differences
        .slice(0, 2)
        .map((d: { id: string }) => d.id)
        .sort(),
    ).toEqual(['ANALYTICS', 'REPORT']);
    expect(data.differences[0].finishShift).toBe(8);
    expect(
      data.modified.tasks.find((task: { id: string }) => task.id === 'ANALYTICS').duration,
    ).toBe(20);
  });

  it('does not change the stored graph', async () => {
    const stored = (await app.inject({ method: 'GET', url: `/api/graphs/${specId}` })).json().data;
    expect(
      stored.graph.nodes.find((node: { id: string }) => node.id === 'ANALYTICS').duration,
    ).toBe(12);
  });

  it('compares worker counts and strategies without duration changes', async () => {
    const response = await post(`/api/graphs/${chainId}/what-if`, {
      baseline: { workers: 2, strategy: 'fifo' },
      scenario: { workers: 2, strategy: 'critical-path-first' },
    });
    const { data } = response.json();
    expect(data.baseline.strategy).toBe('fifo');
    expect(data.modified.strategy).toBe('critical-path-first');
    expect(data.delta.makespan).toBe(-2);
    expect(data.changedDurations).toEqual([]);
    expect(data.criticalPath.changed).toBe(false);
  });

  it('reports no differences for identical configurations', async () => {
    const response = await post(`/api/graphs/${specId}/what-if`, {
      baseline: cpf2,
      scenario: cpf2,
    });
    const { data } = response.json();
    expect(data.delta.makespan).toBe(0);
    expect(data.differenceCount).toBe(0);
    expect(data.differences).toEqual([]);
  });

  it('works on an empty graph', async () => {
    const response = await post(`/api/graphs/${emptyId}/what-if`, {
      baseline: cpf2,
      scenario: cpf2,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.modified.metrics.makespan).toBe(0);
  });

  it('returns 404 for an unknown node and 409 for a cyclic graph', async () => {
    const unknown = await post(`/api/graphs/${specId}/what-if`, {
      baseline: cpf2,
      scenario: { ...cpf2, durations: [{ id: 'GHOST', duration: 1 }] },
    });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json().error.code).toBe('VERTEX_NOT_FOUND');
    const cyclic = await post(`/api/graphs/${cyclicId}/what-if`, {
      baseline: cpf2,
      scenario: cpf2,
    });
    expect(cyclic.statusCode).toBe(409);
    expect(cyclic.json().error.code).toBe('CYCLE_DETECTED');
  });

  it('returns 400 for an invalid request', async () => {
    const invalid = [
      {},
      { baseline: cpf2 },
      { baseline: cpf2, scenario: { workers: 0, strategy: 'fifo' } },
      { baseline: cpf2, scenario: { workers: 65, strategy: 'fifo' } },
      { baseline: { workers: 2, strategy: 'magic' }, scenario: cpf2 },
      { baseline: cpf2, scenario: { ...cpf2, durations: [{ id: 'DB', duration: -1 }] } },
      { baseline: cpf2, scenario: { ...cpf2, durations: [{ id: 'DB', duration: '5' }] } },
      { baseline: cpf2, scenario: { ...cpf2, durations: [{ id: '  ', duration: 1 }] } },
      {
        baseline: cpf2,
        scenario: {
          ...cpf2,
          durations: [
            { id: 'DB', duration: 1 },
            { id: 'DB', duration: 2 },
          ],
        },
      },
    ];
    for (const body of invalid) {
      const response = await post(`/api/graphs/${specId}/what-if`, body);
      expect(response.statusCode, JSON.stringify(body)).toBe(400);
      expect(response.json().error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('returns 404 for an unknown graph', async () => {
    const response = await post(`/api/graphs/${MISSING_ID}/what-if`, {
      baseline: cpf2,
      scenario: cpf2,
    });
    expect(response.statusCode).toBe(404);
  });
});

describe('POST /api/graphs/:id/scaling', () => {
  it('reports the parallel strategies for 1 to 16 workers by default', async () => {
    const response = await app.inject({ method: 'POST', url: `/api/graphs/${chainId}/scaling` });
    expect(response.statusCode).toBe(200);
    const { data } = response.json();
    expect(data.upTo).toBe(16);
    expect(data.criticalPathLength).toBe(11);
    expect(data.series.map((s: { strategy: string }) => s.strategy)).toEqual([
      'fifo',
      'critical-path-first',
      'longest-processing-time',
    ]);
    for (const series of data.series) {
      expect(series.makespans).toHaveLength(16);
      // One worker: the total work. Four or more: everything starts at once.
      expect(series.makespans[0]).toBe(15);
      expect(series.makespans[3]).toBe(11);
      expect(series.makespans[15]).toBe(11);
    }
    // Two workers is where the strategies differ.
    expect(data.series.map((s: { makespans: number[] }) => s.makespans[1])).toEqual([13, 11, 13]);
  });

  it('agrees with the scaling part of a simulation', async () => {
    const strategies = ['fifo', 'longest-processing-time'];
    const simulated = (
      await post(`/api/graphs/${specId}/simulate`, { workers: 2, strategies, scalingUpTo: 6 })
    ).json().data.scaling;
    const scaled = (await post(`/api/graphs/${specId}/scaling`, { upTo: 6, strategies })).json()
      .data;
    expect(scaled.series).toEqual(simulated);
    expect(scaled.criticalPathLength).toBe(23);
  });

  it('accepts the sequential strategy when asked: a flat line', async () => {
    const { data } = (
      await post(`/api/graphs/${chainId}/scaling`, { upTo: 3, strategies: ['sequential'] })
    ).json();
    expect(data.series).toEqual([{ strategy: 'sequential', makespans: [15, 15, 15] }]);
  });

  it('handles an empty graph', async () => {
    const { data } = (await post(`/api/graphs/${emptyId}/scaling`, { upTo: 2 })).json();
    expect(data.criticalPathLength).toBe(0);
    expect(data.series.every((s: { makespans: number[] }) => s.makespans.join() === '0,0')).toBe(
      true,
    );
  });

  it('returns 409 for a cyclic graph, 400 for bad input and 404 for an unknown graph', async () => {
    expect((await post(`/api/graphs/${cyclicId}/scaling`, {})).statusCode).toBe(409);
    for (const body of [
      { upTo: 0 },
      { upTo: 65 },
      { upTo: 2.5 },
      { strategies: [] },
      { strategies: ['fifo', 'fifo'] },
      { strategies: ['magic'] },
    ]) {
      const response = await post(`/api/graphs/${specId}/scaling`, body);
      expect(response.statusCode, JSON.stringify(body)).toBe(400);
    }
    expect((await post(`/api/graphs/${MISSING_ID}/scaling`, {})).statusCode).toBe(404);
  });
});
