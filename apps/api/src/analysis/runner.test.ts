import { GraphError } from '@graphforge/algorithms';
import {
  graphBenchmarkRequestSchema,
  scalingRequestSchema,
  simulateRequestSchema,
} from '@graphforge/shared';
import { afterAll, describe, expect, it } from 'vitest';
import { AppError } from '../errors';
import { WorkerPool, inlineRunner } from './runner';
import type { AnalysisTask } from './tasks';

const graph = {
  nodes: [
    { id: 'DB', duration: 5 },
    { id: 'AUTH', duration: 8 },
    { id: 'DASH', duration: 10 },
  ],
  edges: [
    { from: 'DB', to: 'AUTH' },
    { from: 'AUTH', to: 'DASH' },
  ],
};
const cyclic = {
  nodes: [
    { id: 'A', duration: 1 },
    { id: 'B', duration: 1 },
  ],
  edges: [
    { from: 'A', to: 'B' },
    { from: 'B', to: 'A' },
  ],
};

/** A chain long enough that scheduling it takes a noticeable time. */
function chain(length: number) {
  return {
    nodes: Array.from({ length }, (_, i) => ({ id: `t${i}`, duration: 1 + (i % 5) })),
    edges: Array.from({ length: length - 1 }, (_, i) => ({ from: `t${i}`, to: `t${i + 1}` })),
  };
}

describe('WorkerPool', () => {
  const pool = new WorkerPool(2);
  afterAll(() => pool.close());

  it('returns the same answer as running inline', async () => {
    const tasks: AnalysisTask[] = [
      { kind: 'critical-path', graph },
      { kind: 'validate', graph },
      { kind: 'traverse', graph, algorithm: 'bfs', start: 'DB' },
      { kind: 'simulate', graph, request: simulateRequestSchema.parse({ workers: 2 }) },
    ];
    for (const task of tasks) {
      expect(await pool.run(task)).toEqual(await inlineRunner.run(task));
    }
  });

  it('rebuilds GraphError and AppError, so HTTP statuses are unchanged', async () => {
    const cycle = pool.run({ kind: 'critical-path', graph: cyclic });
    await expect(cycle).rejects.toBeInstanceOf(GraphError);
    await expect(cycle).rejects.toMatchObject({ code: 'CYCLE_DETECTED' });

    const missing = pool.run({ kind: 'traverse', graph, algorithm: 'dfs', start: 'NOPE' });
    await expect(missing).rejects.toMatchObject({ code: 'VERTEX_NOT_FOUND' });

    // Benchmarking an empty graph is refused with an AppError (422).
    const empty = { nodes: [], edges: [] };
    const benchmark = pool.run({
      kind: 'benchmark',
      graph: empty,
      request: graphBenchmarkRequestSchema.parse({}),
    });
    await expect(benchmark).rejects.toMatchObject({ code: 'EMPTY_GRAPH', statusCode: 422 });
    await expect(benchmark).rejects.toBeInstanceOf(AppError);
  });

  it('runs tasks in parallel and queues the rest', async () => {
    const big = chain(20_000);
    const runs = Array.from({ length: 5 }, () =>
      pool.run<{ criticalPathLength: number }>({
        kind: 'scaling',
        graph: big,
        request: scalingRequestSchema.parse({ upTo: 4 }),
      }),
    );
    // Two run, three wait.
    expect(pool.waiting).toBe(3);
    const results = await Promise.all(runs);
    expect(new Set(results.map((r) => r.criticalPathLength)).size).toBe(1);
    expect(pool.waiting).toBe(0);
  });

  it('keeps the event loop free while a long analysis runs', async () => {
    const big = chain(20_000);
    const analysis = pool.run({
      kind: 'scaling',
      graph: big,
      request: scalingRequestSchema.parse({ upTo: 16 }),
    });
    let ticks = 0;
    const timer = setInterval(() => ticks++, 5);
    await analysis;
    clearInterval(timer);
    // Inline, the event loop would not tick at all until the analysis ended.
    expect(ticks).toBeGreaterThan(2);
  });

  it('refuses work after closing', async () => {
    const closing = new WorkerPool(1);
    await closing.close();
    await expect(closing.run({ kind: 'cycles', graph })).rejects.toThrow('closed');
  });
});
