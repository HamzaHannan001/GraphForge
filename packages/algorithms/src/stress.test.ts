import { describe, expect, it } from 'vitest';
import { detectCycle } from './cycle-detection/detect-cycle';
import { Graph } from './graph/graph';
import { buildGraph } from './graph/validation';
import { incrementalRebuild } from './incremental/incremental-rebuild';
import { criticalPathAnalysis } from './optimization/critical-path';
import { dependencyDepth } from './optimization/dependency-depth';
import { whatIf } from './scenario/what-if';
import { tarjanScc } from './scc/tarjan';
import { simulateSchedule } from './scheduling/simulation';
import { SCHEDULING_STRATEGIES } from './scheduling/types';
import { findScheduleViolations } from './scheduling/verify';
import { topologicalSortDfs } from './sorting/dfs-topological';
import { topologicalSortKahn } from './sorting/kahn';
import { isValidTopologicalOrder } from './sorting/verify';
import { chainGraph, randomGraph } from './test-utils';
import { bfsAll } from './traversal/bfs';
import { dfsAll } from './traversal/dfs';

// Case 12 of the required test cases: very large graphs. These check that
// results stay correct at size and that nothing overflows the call stack.
// They are correctness tests, not timings (those are in benchmarks/).

describe('Stress size from the specification: 25,000 nodes, 75,000 edges', () => {
  const graph = randomGraph(25_000, 75_000, 2026, { acyclic: true });
  graph.vertices().forEach((id, index) => graph.setDuration(id, 1 + (index % 20)));
  const totalWork = graph.vertices().reduce((sum, id) => sum + graph.getDuration(id), 0);

  it('has the intended size', () => {
    expect(graph.vertexCount).toBe(25_000);
    expect(graph.edgeCount).toBe(75_000);
  });

  it('traversals visit every node exactly once', () => {
    for (const order of [bfsAll(graph).order, dfsAll(graph).order]) {
      expect(order).toHaveLength(25_000);
      expect(new Set(order).size).toBe(25_000);
    }
  });

  it('both topological sorts are valid and no cycle is reported', () => {
    expect(isValidTopologicalOrder(graph, topologicalSortKahn(graph).order)).toBe(true);
    expect(isValidTopologicalOrder(graph, topologicalSortDfs(graph).order)).toBe(true);
    expect(detectCycle(graph).hasCycle).toBe(false);
    const scc = tarjanScc(graph);
    expect(scc.components).toHaveLength(25_000);
    expect(scc.cyclicComponents).toEqual([]);
  });

  it('the critical path is a real path whose durations add up to the project duration', () => {
    const result = criticalPathAnalysis(graph);
    const path = result.criticalPath;
    for (let i = 0; i + 1 < path.length; i++) {
      expect(graph.hasEdge(path[i]!, path[i + 1]!)).toBe(true);
    }
    expect(path.reduce((sum, id) => sum + graph.getDuration(id), 0)).toBe(result.projectDuration);
    expect(result.tasks.every((task) => task.slack >= 0)).toBe(true);
    expect(dependencyDepth(graph).depthOf.size).toBe(25_000);
  });

  it.each(SCHEDULING_STRATEGIES)(
    '%s produces a valid schedule within the proven bound',
    (strategy) => {
      const workers = 8;
      const { schedule, metrics } = simulateSchedule(graph, { strategy, workers });
      expect(findScheduleViolations(graph, schedule)).toEqual([]);
      expect(metrics.totalWork).toBe(totalWork);
      const m = schedule.workers;
      // Graham's bound: makespan <= W/m + (1 - 1/m) * C.
      expect(metrics.makespan).toBeLessThanOrEqual(
        totalWork / m + (1 - 1 / m) * metrics.criticalPathLength + 1e-6,
      );
      expect(metrics.makespan).toBeGreaterThanOrEqual(metrics.lowerBound - 1e-6);
    },
  );

  it('incremental rebuild and what-if stay consistent', () => {
    const first = graph.vertices()[0]!;
    const rebuild = incrementalRebuild(graph, [first], { strategy: 'fifo', workers: 8 });
    expect(rebuild.impact.affected.length + rebuild.impact.unaffected.length).toBe(25_000);
    expect(
      isValidTopologicalOrder(graph, rebuild.rebuildOrder) || rebuild.rebuildOrder.length < 25_000,
    ).toBe(true);
    expect(rebuild.incremental.metrics.makespan).toBeLessThanOrEqual(rebuild.full.metrics.makespan);

    const options = { strategy: 'critical-path-first', workers: 8 } as const;
    const result = whatIf(graph, options, { ...options, durations: new Map([[first, 500]]) });
    expect(result.delta.totalWork).toBe(500 - graph.getDuration(first));
    expect(result.delta.makespan).toBe(
      result.modified.metrics.makespan - result.baseline.metrics.makespan,
    );
  });

  it('survives a round trip through the JSON document format', () => {
    const copy = buildGraph(graph.toData());
    expect(copy.vertexCount).toBe(25_000);
    expect(copy.edgeCount).toBe(75_000);
    expect(criticalPathAnalysis(copy).projectDuration).toBe(
      criticalPathAnalysis(graph).projectDuration,
    );
  });
});

describe('Deep graphs do not overflow the call stack', () => {
  // A recursive DFS fails at a depth of roughly 10,000 calls in Node.js.
  // 200,000 is far beyond that.
  const DEPTH = 200_000;
  const chain = chainGraph(DEPTH);

  it('depth-first algorithms handle a 200,000-node chain', () => {
    expect(dfsAll(chain).order).toHaveLength(DEPTH);
    expect(topologicalSortDfs(chain).order).toHaveLength(DEPTH);
    expect(detectCycle(chain).hasCycle).toBe(false);
    expect(tarjanScc(chain).components).toHaveLength(DEPTH);
  });

  it('the other algorithms handle it too', () => {
    expect(bfsAll(chain).order).toHaveLength(DEPTH);
    expect(topologicalSortKahn(chain).order).toHaveLength(DEPTH);
    expect(dependencyDepth(chain).maxDepth).toBe(DEPTH - 1);
    // chainGraph gives every node duration 1.
    expect(criticalPathAnalysis(chain).projectDuration).toBe(DEPTH);
    expect(
      simulateSchedule(chain, { strategy: 'critical-path-first', workers: 4 }).metrics.makespan,
    ).toBe(DEPTH);
  });

  it('a 200,000-node cycle is found, not followed forever', () => {
    const ring = chainGraph(DEPTH);
    const vertices = ring.vertices();
    ring.addEdge(vertices[DEPTH - 1]!, vertices[0]!);
    const { cycle } = detectCycle(ring);
    expect(cycle).toHaveLength(DEPTH + 1);
    expect(tarjanScc(ring).cyclicComponents).toHaveLength(1);
    expect(tarjanScc(ring).cyclicComponents[0]).toHaveLength(DEPTH);
    expect(topologicalSortKahn(ring).unprocessed).toHaveLength(DEPTH);
  });
});

describe('Wide graphs', () => {
  it('one node with 100,000 dependents', () => {
    const graph = new Graph();
    graph.addVertex('root', 2);
    for (let i = 0; i < 100_000; i++) {
      graph.addVertex(`leaf${i}`, 1);
      graph.addEdge('root', `leaf${i}`);
    }
    expect(bfsAll(graph).order).toHaveLength(100_001);
    expect(dependencyDepth(graph).maxDepth).toBe(1);
    expect(criticalPathAnalysis(graph).projectDuration).toBe(3);
    const { schedule, metrics } = simulateSchedule(graph, { strategy: 'fifo', workers: 64 });
    expect(findScheduleViolations(graph, schedule)).toEqual([]);
    // root alone for 2, then 100,000 unit tasks on 64 workers: ceil(100000 / 64) = 1563.
    expect(metrics.makespan).toBe(2 + 1563);
  });

  it('100,000 independent tasks', () => {
    const graph = new Graph();
    for (let i = 0; i < 100_000; i++) graph.addVertex(`t${i}`, 1);
    expect(topologicalSortKahn(graph).order).toHaveLength(100_000);
    expect(tarjanScc(graph).components).toHaveLength(100_000);
    expect(
      simulateSchedule(graph, { strategy: 'longest-processing-time', workers: 10 }).metrics
        .makespan,
    ).toBe(10_000);
  });
});
