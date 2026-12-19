import { describe, expect, it } from 'vitest';
import { Graph } from '../graph/graph';
import { criticalPathAnalysis } from '../optimization/critical-path';
import { chainGraph, graphOf, randomGraph } from '../test-utils';
import { compareStrategies, simulateSchedule, workerScaling } from './simulation';
import { SCHEDULING_STRATEGIES } from './types';

function weighted(
  nodes: readonly (readonly [string, number])[],
  edges: readonly (readonly [string, string])[],
): Graph {
  const graph = new Graph();
  for (const [id, duration] of nodes) graph.addVertex(id, duration);
  for (const [from, to] of edges) graph.addEdge(from, to);
  return graph;
}

const specGraph = () =>
  weighted(
    [
      ['DB', 5],
      ['AUTH', 8],
      ['DASH', 10],
      ['ANALYTICS', 12],
      ['REPORT', 6],
    ],
    [
      ['DB', 'AUTH'],
      ['DB', 'ANALYTICS'],
      ['AUTH', 'DASH'],
      ['ANALYTICS', 'REPORT'],
    ],
  );

const hiddenLongChain = () =>
  weighted(
    [
      ['S1', 2],
      ['S2', 2],
      ['X', 1],
      ['Y', 10],
    ],
    [['X', 'Y']],
  );

function randomWeightedDag(vertexTotal: number, edgeTotal: number, seed: number): Graph {
  const graph = randomGraph(vertexTotal, edgeTotal, seed, { acyclic: true });
  graph.vertices().forEach((vertex, index) => {
    graph.setDuration(vertex, ((index * 7 + seed) % 9) + 1);
  });
  return graph;
}

describe('simulateSchedule: hand-calculated metrics', () => {
  it('specification example on 2 workers', () => {
    // w0: DB 0-5, AUTH 5-13, DASH 13-23 (busy 23). w1: ANALYTICS 5-17, REPORT 17-23 (busy 18).
    const { metrics, workerUsage } = simulateSchedule(specGraph(), {
      strategy: 'fifo',
      workers: 2,
    });
    expect(metrics).toEqual({
      makespan: 23,
      totalWork: 41,
      criticalPathLength: 23,
      lowerBound: 23,
      gapToLowerBound: 0,
      speedup: 41 / 23,
      utilization: 41 / 46,
      totalIdleTime: 5,
      averageWaitTime: 0,
      maxWaitTime: 0,
      peakParallelism: 2,
    });
    expect(workerUsage).toEqual([
      { worker: 0, taskCount: 3, busyTime: 23, idleTime: 0, utilization: 1 },
      { worker: 1, taskCount: 2, busyTime: 18, idleTime: 5, utilization: 18 / 23 },
    ]);
  });

  it('sequential: speedup 1, full utilisation, tasks wait for the single worker', () => {
    // Order DB, AUTH, ANALYTICS, DASH, REPORT.
    // ANALYTICS is ready at 5 and starts at 13 (wait 8); DASH ready 13, starts 25 (wait 12);
    // REPORT ready 25, starts 35 (wait 10). Total wait 30 over 5 tasks.
    const { metrics, workerUsage } = simulateSchedule(specGraph(), {
      strategy: 'sequential',
      workers: 4,
    });
    expect(metrics.makespan).toBe(41);
    expect(metrics.speedup).toBe(1);
    expect(metrics.utilization).toBe(1);
    expect(metrics.totalIdleTime).toBe(0);
    expect(metrics.lowerBound).toBe(41);
    expect(metrics.averageWaitTime).toBe(6);
    expect(metrics.maxWaitTime).toBe(12);
    expect(metrics.peakParallelism).toBe(1);
    expect(workerUsage).toHaveLength(1);
  });

  it('reports the gap to the lower bound when a schedule is above it', () => {
    // FIFO: makespan 13. Bound: max(critical 11, work 15 / 2) = 11. Gap 2/11.
    const fifo = simulateSchedule(hiddenLongChain(), { strategy: 'fifo', workers: 2 }).metrics;
    expect(fifo.lowerBound).toBe(11);
    expect(fifo.gapToLowerBound).toBeCloseTo(2 / 11, 12);
    // Y became ready at 3 in FIFO only after X waited from 0 to 2.
    expect(fifo.maxWaitTime).toBe(2);
    const cpf = simulateSchedule(hiddenLongChain(), {
      strategy: 'critical-path-first',
      workers: 2,
    }).metrics;
    expect(cpf.gapToLowerBound).toBe(0);
  });

  it('lists only workers that could be used', () => {
    const { workerUsage, metrics } = simulateSchedule(specGraph(), {
      strategy: 'fifo',
      workers: 50,
    });
    expect(workerUsage).toHaveLength(5);
    expect(workerUsage.slice(2).every((usage) => usage.taskCount === 0)).toBe(true);
    // Utilisation still accounts for all 50 workers.
    expect(metrics.utilization).toBeCloseTo(41 / (50 * 23), 12);
  });

  it('empty graph and all-zero durations give zeros, not NaN', () => {
    const empty = simulateSchedule(new Graph(), { strategy: 'fifo', workers: 3 });
    expect(empty.workerUsage).toEqual([]);
    expect(empty.metrics).toEqual({
      makespan: 0,
      totalWork: 0,
      criticalPathLength: 0,
      lowerBound: 0,
      gapToLowerBound: 0,
      speedup: 1,
      utilization: 0,
      totalIdleTime: 0,
      averageWaitTime: 0,
      maxWaitTime: 0,
      peakParallelism: 0,
    });
    const zero = simulateSchedule(
      weighted(
        [
          ['a', 0],
          ['b', 0],
        ],
        [['a', 'b']],
      ),
      {
        strategy: 'fifo',
        workers: 2,
      },
    );
    expect(Object.values(zero.metrics).every((value) => Number.isFinite(value))).toBe(true);
    expect(zero.workerUsage.every((usage) => usage.utilization === 0)).toBe(true);
  });

  it('peak parallelism does not count a task that starts when another finishes', () => {
    const { metrics } = simulateSchedule(chainGraph(10), { strategy: 'fifo', workers: 4 });
    expect(metrics.peakParallelism).toBe(1);
    const wide = simulateSchedule(graphOf(['a', 'b', 'c', 'd', 'e'], []), {
      strategy: 'fifo',
      workers: 3,
    });
    expect(wide.metrics.peakParallelism).toBe(3);
  });
});

describe('simulateSchedule: consistency on random graphs', () => {
  it('metrics agree with each other and with the critical path analysis', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const graph = randomWeightedDag(40 + seed * 3, 80 + seed * 10, seed);
      const critical = criticalPathAnalysis(graph).projectDuration;
      for (const strategy of SCHEDULING_STRATEGIES) {
        for (const workers of [1, 2, 3, 5]) {
          const { metrics, workerUsage, schedule } = simulateSchedule(graph, { strategy, workers });
          const m = schedule.workers;
          expect(metrics.criticalPathLength).toBeCloseTo(critical, 9);
          expect(metrics.makespan).toBeGreaterThanOrEqual(metrics.lowerBound - 1e-9);
          expect(metrics.speedup).toBeLessThanOrEqual(m + 1e-9);
          expect(metrics.utilization).toBeGreaterThan(0);
          expect(metrics.utilization).toBeLessThanOrEqual(1 + 1e-12);
          expect(metrics.utilization).toBeCloseTo(metrics.speedup / m, 12);
          expect(metrics.peakParallelism).toBeLessThanOrEqual(m);
          expect(metrics.maxWaitTime).toBeGreaterThanOrEqual(metrics.averageWaitTime);
          // Per-worker figures add up to the totals.
          const busy = workerUsage.reduce((sum, usage) => sum + usage.busyTime, 0);
          const idle = workerUsage.reduce((sum, usage) => sum + usage.idleTime, 0);
          const count = workerUsage.reduce((sum, usage) => sum + usage.taskCount, 0);
          expect(busy).toBeCloseTo(metrics.totalWork, 9);
          expect(idle).toBeCloseTo(metrics.totalIdleTime, 9);
          expect(count).toBe(graph.vertexCount);
        }
      }
    }
  });
});

describe('compareStrategies', () => {
  it('runs every strategy and picks the smallest makespan', () => {
    const comparison = compareStrategies(hiddenLongChain(), 2);
    expect(comparison.results.map((r) => [r.schedule.strategy, r.metrics.makespan])).toEqual([
      ['sequential', 15],
      ['fifo', 13],
      ['critical-path-first', 11],
      ['longest-processing-time', 13],
    ]);
    expect(comparison.best).toBe('critical-path-first');
  });

  it('on a tie, prefers the strategy listed first', () => {
    const comparison = compareStrategies(specGraph(), 2, [
      'longest-processing-time',
      'fifo',
      'critical-path-first',
    ]);
    expect(comparison.results.every((r) => r.metrics.makespan === 23)).toBe(true);
    expect(comparison.best).toBe('longest-processing-time');
  });

  it('honours the requested subset and handles none', () => {
    expect(compareStrategies(specGraph(), 2, ['fifo']).results).toHaveLength(1);
    expect(compareStrategies(specGraph(), 2, [])).toEqual({ results: [], best: null });
  });

  it('propagates a cycle error', () => {
    const cyclic = graphOf(
      ['A', 'B'],
      [
        ['A', 'B'],
        ['B', 'A'],
      ],
    );
    expect(() => compareStrategies(cyclic, 2)).toThrow(
      expect.objectContaining({ code: 'CYCLE_DETECTED' }),
    );
  });
});

describe('workerScaling', () => {
  it('specification example: one worker 41, two or more 23', () => {
    expect(workerScaling(specGraph(), 'fifo', 4)).toEqual([
      { workers: 1, makespan: 41, speedup: 1 },
      { workers: 2, makespan: 23, speedup: 41 / 23 },
      { workers: 3, makespan: 23, speedup: 41 / 23 },
      { workers: 4, makespan: 23, speedup: 41 / 23 },
    ]);
  });

  it('independent equal tasks scale linearly until the tasks run out', () => {
    const graph = graphOf(
      Array.from({ length: 12 }, (_, i) => `T${i}`),
      [],
    );
    expect(workerScaling(graph, 'fifo', 4).map((point) => point.makespan)).toEqual([12, 6, 4, 3]);
  });

  it('never drops below the critical path length and reaches it with enough workers', () => {
    const graph = randomWeightedDag(60, 120, 7);
    const critical = criticalPathAnalysis(graph).projectDuration;
    const points = workerScaling(graph, 'critical-path-first', 60);
    expect(points).toHaveLength(60);
    expect(points.every((point) => point.makespan >= critical - 1e-9)).toBe(true);
    expect(points.at(-1)!.makespan).toBeCloseTo(critical, 9);
  });

  it('returns no points for maxWorkers 0', () => {
    expect(workerScaling(specGraph(), 'fifo', 0)).toEqual([]);
  });
});
