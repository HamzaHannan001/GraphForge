import { describe, expect, it } from 'vitest';
import { GraphError } from '../graph/errors';
import { Graph } from '../graph/graph';
import type { VertexId } from '../graph/types';
import { bandGraph, chainGraph, randomGraph } from '../test-utils';
import { criticalPathAnalysis, type CriticalPathResult } from './critical-path';
import { dependencyDepth } from './dependency-depth';

function weightedGraph(
  nodes: readonly (readonly [VertexId, number])[],
  edges: readonly (readonly [VertexId, VertexId])[],
): Graph {
  const graph = new Graph();
  for (const [id, duration] of nodes) graph.addVertex(id, duration);
  for (const [from, to] of edges) graph.addEdge(from, to);
  return graph;
}

/** Compact view of one task: [ES, EF, LS, LF, slack]. */
function row(result: CriticalPathResult, id: VertexId): number[] {
  const t = result.timingOf.get(id)!;
  return [t.earliestStart, t.earliestFinish, t.latestStart, t.latestFinish, t.slack];
}

function expectCycleError(action: () => unknown): void {
  let caught: unknown;
  try {
    action();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(GraphError);
  expect((caught as GraphError).code).toBe('CYCLE_DETECTED');
}

/**
 * Independent oracle: enumerate every maximal path (from a task with no
 * prerequisites to a task with no dependents) and add up its durations.
 *   project duration      = the longest such path
 *   slack of a task       = project duration - longest path passing through it
 * Exponential, so only for small graphs.
 */
function bruteForce(graph: Graph): { projectDuration: number; slackOf: Map<VertexId, number> } {
  const hasPrerequisite = new Set(graph.edges().map((edge) => edge.to));
  const longestThrough = new Map<VertexId, number>();
  let projectDuration = 0;

  const walk = (path: VertexId[], total: number): void => {
    const last = path[path.length - 1]!;
    const dependents = graph.getNeighbours(last);
    if (dependents.length === 0) {
      projectDuration = Math.max(projectDuration, total);
      for (const vertex of path) {
        longestThrough.set(vertex, Math.max(longestThrough.get(vertex) ?? 0, total));
      }
      return;
    }
    for (const dependent of dependents) {
      path.push(dependent);
      walk(path, total + graph.getDuration(dependent));
      path.pop();
    }
  };

  for (const vertex of graph.vertices()) {
    if (!hasPrerequisite.has(vertex)) walk([vertex], graph.getDuration(vertex));
  }
  const slackOf = new Map<VertexId, number>();
  for (const vertex of graph.vertices()) {
    slackOf.set(vertex, projectDuration - longestThrough.get(vertex)!);
  }
  return { projectDuration, slackOf };
}

/** Invariants that must hold for the result on any acyclic graph. */
function expectConsistent(graph: Graph, result: CriticalPathResult): void {
  expect(result.tasks).toHaveLength(graph.vertexCount);
  for (const task of result.tasks) {
    expect(task.earliestFinish).toBeCloseTo(task.earliestStart + task.duration, 9);
    expect(task.latestFinish).toBeCloseTo(task.latestStart + task.duration, 9);
    expect(task.slack).toBeGreaterThanOrEqual(0);
    expect(task.earliestStart).toBeGreaterThanOrEqual(0);
    expect(task.latestFinish).toBeLessThanOrEqual(result.projectDuration + 1e-9);
    expect(task.isCritical).toBe(task.slack === 0);
  }
  // No task starts before a prerequisite finishes, in either schedule.
  for (const { from, to } of graph.edges()) {
    const a = result.timingOf.get(from)!;
    const b = result.timingOf.get(to)!;
    expect(b.earliestStart).toBeGreaterThanOrEqual(a.earliestFinish - 1e-9);
    expect(b.latestStart).toBeGreaterThanOrEqual(a.latestFinish - 1e-9);
  }
  // The critical path is a real chain of critical tasks whose durations add up to the project.
  const path = result.criticalPath;
  if (graph.vertexCount > 0) {
    expect(path.length).toBeGreaterThan(0);
    const total = path.reduce((sum, id) => sum + graph.getDuration(id), 0);
    expect(total).toBeCloseTo(result.projectDuration, 9);
    for (let i = 0; i + 1 < path.length; i++) {
      expect(graph.hasEdge(path[i]!, path[i + 1]!)).toBe(true);
    }
    for (const id of path) expect(result.timingOf.get(id)!.isCritical).toBe(true);
  }
}

describe('criticalPathAnalysis - hand-calculated examples', () => {
  it('example 1: one clear critical path (A -> C -> E)', () => {
    //   A(3) -> C(4) -> E(3)
    //   B(2) -> C
    //   A    -> D(2) -> E
    const graph = weightedGraph(
      [
        ['A', 3],
        ['B', 2],
        ['C', 4],
        ['D', 2],
        ['E', 3],
      ],
      [
        ['A', 'C'],
        ['B', 'C'],
        ['A', 'D'],
        ['C', 'E'],
        ['D', 'E'],
      ],
    );
    const result = criticalPathAnalysis(graph);
    expect(result.projectDuration).toBe(10);
    //                       ES  EF  LS  LF  slack
    expect(row(result, 'A')).toEqual([0, 3, 0, 3, 0]);
    expect(row(result, 'B')).toEqual([0, 2, 1, 3, 1]);
    expect(row(result, 'C')).toEqual([3, 7, 3, 7, 0]);
    expect(row(result, 'D')).toEqual([3, 5, 5, 7, 2]);
    expect(row(result, 'E')).toEqual([7, 10, 7, 10, 0]);
    expect(result.criticalTasks).toEqual(['A', 'C', 'E']);
    expect(result.criticalPath).toEqual(['A', 'C', 'E']);
    expectConsistent(graph, result);
  });

  it('example 2: the specification graph, where both branches tie at 23', () => {
    //   DB(5) -> AUTH(8)       -> DASH(10)    : 5 + 8 + 10 = 23
    //   DB    -> ANALYTICS(12) -> REPORT(6)   : 5 + 12 + 6 = 23
    const graph = weightedGraph(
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
    const result = criticalPathAnalysis(graph);
    expect(result.projectDuration).toBe(23);
    expect(row(result, 'DB')).toEqual([0, 5, 0, 5, 0]);
    expect(row(result, 'AUTH')).toEqual([5, 13, 5, 13, 0]);
    expect(row(result, 'DASH')).toEqual([13, 23, 13, 23, 0]);
    expect(row(result, 'ANALYTICS')).toEqual([5, 17, 5, 17, 0]);
    expect(row(result, 'REPORT')).toEqual([17, 23, 17, 23, 0]);
    // Every task is critical; one of the two tied paths is reported.
    expect(result.criticalTasks).toEqual(['DB', 'AUTH', 'ANALYTICS', 'DASH', 'REPORT']);
    expect(result.criticalPath).toEqual(['DB', 'AUTH', 'DASH']);
    expectConsistent(graph, result);
  });

  it('example 2b: lengthening one branch breaks the tie and gives the other slack', () => {
    const graph = weightedGraph(
      [
        ['DB', 5],
        ['AUTH', 8],
        ['DASH', 10],
        ['ANALYTICS', 12],
        ['REPORT', 9],
      ],
      [
        ['DB', 'AUTH'],
        ['DB', 'ANALYTICS'],
        ['AUTH', 'DASH'],
        ['ANALYTICS', 'REPORT'],
      ],
    );
    const result = criticalPathAnalysis(graph);
    expect(result.projectDuration).toBe(26);
    expect(row(result, 'AUTH')).toEqual([5, 13, 8, 16, 3]);
    expect(row(result, 'DASH')).toEqual([13, 23, 16, 26, 3]);
    expect(row(result, 'REPORT')).toEqual([17, 26, 17, 26, 0]);
    expect(result.criticalPath).toEqual(['DB', 'ANALYTICS', 'REPORT']);
  });

  it('example 3: zero-duration milestones and an unrelated task', () => {
    //   START(0) -> X(4) -> END(0)
    //   START    -> Y(6) -> END
    //   LONE(3) is independent of everything.
    const graph = weightedGraph(
      [
        ['START', 0],
        ['X', 4],
        ['Y', 6],
        ['END', 0],
        ['LONE', 3],
      ],
      [
        ['START', 'X'],
        ['START', 'Y'],
        ['X', 'END'],
        ['Y', 'END'],
      ],
    );
    const result = criticalPathAnalysis(graph);
    expect(result.projectDuration).toBe(6);
    expect(row(result, 'START')).toEqual([0, 0, 0, 0, 0]);
    expect(row(result, 'X')).toEqual([0, 4, 2, 6, 2]);
    expect(row(result, 'Y')).toEqual([0, 6, 0, 6, 0]);
    expect(row(result, 'END')).toEqual([6, 6, 6, 6, 0]);
    expect(row(result, 'LONE')).toEqual([0, 3, 3, 6, 3]);
    expect(result.criticalPath).toEqual(['START', 'Y', 'END']);
    expectConsistent(graph, result);
  });
});

describe('criticalPathAnalysis - edge cases', () => {
  it('returns a zero-length project for an empty graph', () => {
    const result = criticalPathAnalysis(new Graph());
    expect(result.projectDuration).toBe(0);
    expect(result.tasks).toEqual([]);
    expect(result.criticalTasks).toEqual([]);
    expect(result.criticalPath).toEqual([]);
  });

  it('handles a single task', () => {
    const result = criticalPathAnalysis(weightedGraph([['A', 7]], []));
    expect(result.projectDuration).toBe(7);
    expect(row(result, 'A')).toEqual([0, 7, 0, 7, 0]);
    expect(result.criticalPath).toEqual(['A']);
  });

  it('for independent tasks, only the longest is critical', () => {
    const result = criticalPathAnalysis(
      weightedGraph(
        [
          ['T1', 2],
          ['T2', 9],
          ['T3', 4],
        ],
        [],
      ),
    );
    expect(result.projectDuration).toBe(9);
    expect(result.criticalTasks).toEqual(['T2']);
    expect(result.criticalPath).toEqual(['T2']);
    expect(row(result, 'T1')).toEqual([0, 2, 7, 9, 7]);
  });

  it('for a linear chain, everything is critical and the duration is the sum', () => {
    const graph = weightedGraph(
      [
        ['A', 1],
        ['B', 2],
        ['C', 3],
        ['D', 4],
      ],
      [
        ['A', 'B'],
        ['B', 'C'],
        ['C', 'D'],
      ],
    );
    const result = criticalPathAnalysis(graph);
    expect(result.projectDuration).toBe(10);
    expect(result.criticalPath).toEqual(['A', 'B', 'C', 'D']);
    expect(row(result, 'C')).toEqual([3, 6, 3, 6, 0]);
  });

  it('when every duration is zero, the project takes no time and all tasks are critical', () => {
    const graph = weightedGraph(
      [
        ['A', 0],
        ['B', 0],
        ['C', 0],
      ],
      [['A', 'B']],
    );
    const result = criticalPathAnalysis(graph);
    expect(result.projectDuration).toBe(0);
    expect(result.criticalTasks).toEqual(['A', 'C', 'B']);
    expect(result.criticalPath).toEqual(['A', 'B']);
  });

  it('starts the critical path at a task without prerequisites even behind a zero-duration task', () => {
    const graph = weightedGraph(
      [
        ['SETUP', 0],
        ['BUILD', 5],
      ],
      [['SETUP', 'BUILD']],
    );
    expect(criticalPathAnalysis(graph).criticalPath).toEqual(['SETUP', 'BUILD']);
  });

  it('copes with fractional durations despite floating-point rounding', () => {
    // 0.1 + 0.2 + 0.3 is 0.6000000000000001 in floating point.
    const graph = weightedGraph(
      [
        ['A', 0.1],
        ['B', 0.2],
        ['C', 0.3],
        ['SIDE', 0.25],
      ],
      [
        ['A', 'B'],
        ['B', 'C'],
        ['A', 'SIDE'],
      ],
    );
    const result = criticalPathAnalysis(graph);
    expect(result.projectDuration).toBeCloseTo(0.6, 12);
    expect(result.criticalPath).toEqual(['A', 'B', 'C']);
    expect(result.timingOf.get('C')!.slack).toBe(0);
    expect(result.timingOf.get('SIDE')!.slack).toBeCloseTo(0.25, 12);
    expect(result.timingOf.get('SIDE')!.isCritical).toBe(false);
  });

  it('lists tasks in a valid execution order', () => {
    const graph = weightedGraph(
      [
        ['C', 1],
        ['B', 1],
        ['A', 1],
      ],
      [
        ['A', 'B'],
        ['B', 'C'],
      ],
    );
    expect(criticalPathAnalysis(graph).tasks.map((t) => t.id)).toEqual(['A', 'B', 'C']);
  });

  it('rejects cyclic graphs, including self-loops', () => {
    const cyclic = weightedGraph(
      [
        ['A', 1],
        ['B', 1],
      ],
      [
        ['A', 'B'],
        ['B', 'A'],
      ],
    );
    expectCycleError(() => criticalPathAnalysis(cyclic));
    expectCycleError(() => criticalPathAnalysis(weightedGraph([['A', 1]], [['A', 'A']])));
  });

  it('does not modify the graph', () => {
    const graph = weightedGraph(
      [
        ['A', 3],
        ['B', 2],
      ],
      [['A', 'B']],
    );
    const before = graph.toData();
    criticalPathAnalysis(graph);
    expect(graph.toData()).toEqual(before);
  });
});

describe('criticalPathAnalysis - checked against path enumeration', () => {
  /** Random DAG with deterministic integer durations 0..9. */
  function weightedRandomDag(vertexTotal: number, edgeTotal: number, seed: number): Graph {
    const graph = randomGraph(vertexTotal, edgeTotal, seed, { acyclic: true });
    graph.vertices().forEach((id, i) => graph.setDuration(id, (i * 7 + seed * 3) % 10));
    return graph;
  }

  const cases = [
    { vertexTotal: 5, edgeTotal: 5, seed: 1 },
    { vertexTotal: 8, edgeTotal: 10, seed: 2 },
    { vertexTotal: 10, edgeTotal: 14, seed: 3 },
    { vertexTotal: 12, edgeTotal: 12, seed: 4 },
    { vertexTotal: 12, edgeTotal: 22, seed: 5 },
    { vertexTotal: 14, edgeTotal: 20, seed: 6 },
    { vertexTotal: 14, edgeTotal: 6, seed: 7 },
    { vertexTotal: 16, edgeTotal: 30, seed: 8 },
  ];

  it.each(cases)(
    'duration and every slack match brute force ($vertexTotal tasks, $edgeTotal edges, seed $seed)',
    ({ vertexTotal, edgeTotal, seed }) => {
      const graph = weightedRandomDag(vertexTotal, edgeTotal, seed);
      const result = criticalPathAnalysis(graph);
      const expected = bruteForce(graph);
      expect(result.projectDuration).toBe(expected.projectDuration);
      for (const task of result.tasks) {
        expect(task.slack).toBe(expected.slackOf.get(task.id));
      }
      expectConsistent(graph, result);
    },
  );
});

describe('criticalPathAnalysis - very large graphs', () => {
  it('handles a 25,000-task chain', () => {
    const result = criticalPathAnalysis(chainGraph(25_000));
    expect(result.projectDuration).toBe(25_000);
    expect(result.criticalPath).toHaveLength(25_000);
  });

  it('handles 25,000 tasks with about 75,000 dependencies', () => {
    const graph = bandGraph(25_000);
    const result = criticalPathAnalysis(graph);
    // All durations are 1 and N(i) -> N(i+1) exists, so the longest chain uses every task.
    expect(result.projectDuration).toBe(25_000);
    expect(result.criticalTasks).toHaveLength(25_000);
    expect(result.criticalPath[0]).toBe('N0');
    expect(result.criticalPath[result.criticalPath.length - 1]).toBe('N24999');
  });
});

describe('dependencyDepth', () => {
  it('computes depths, levels and the average for the specification graph', () => {
    const graph = weightedGraph(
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
    const result = dependencyDepth(graph);
    expect(Object.fromEntries(result.depthOf)).toEqual({
      DB: 0,
      AUTH: 1,
      ANALYTICS: 1,
      DASH: 2,
      REPORT: 2,
    });
    expect(result.maxDepth).toBe(2);
    expect(result.averageDepth).toBeCloseTo(6 / 5, 12);
    expect(result.levels).toEqual([['DB'], ['AUTH', 'ANALYTICS'], ['DASH', 'REPORT']]);
  });

  it('uses the longest chain, not the shortest (unlike BFS levels)', () => {
    // A -> B -> C and a direct edge A -> C: C still has to wait for B.
    const graph = weightedGraph(
      [
        ['A', 1],
        ['B', 1],
        ['C', 1],
      ],
      [
        ['A', 'B'],
        ['B', 'C'],
        ['A', 'C'],
      ],
    );
    expect(dependencyDepth(graph).depthOf.get('C')).toBe(2);
  });

  it('handles empty, single-task and edgeless graphs', () => {
    expect(dependencyDepth(new Graph())).toEqual({
      depthOf: new Map(),
      maxDepth: 0,
      averageDepth: 0,
      levels: [],
    });
    const single = dependencyDepth(weightedGraph([['A', 1]], []));
    expect(single.maxDepth).toBe(0);
    expect(single.levels).toEqual([['A']]);
    const independent = dependencyDepth(
      weightedGraph(
        [
          ['T1', 1],
          ['T2', 1],
        ],
        [],
      ),
    );
    expect(independent.levels).toEqual([['T1', 'T2']]);
    expect(independent.averageDepth).toBe(0);
  });

  it('ignores durations: depth counts dependency steps only', () => {
    const graph = weightedGraph(
      [
        ['A', 100],
        ['B', 0],
      ],
      [['A', 'B']],
    );
    expect(dependencyDepth(graph).depthOf.get('B')).toBe(1);
  });

  it('puts every prerequisite in an earlier level, on random DAGs', () => {
    for (const seed of [1, 2, 3, 4]) {
      const graph = randomGraph(120, 300, seed, { acyclic: true });
      const result = dependencyDepth(graph);
      expect(result.levels.flat().sort()).toEqual(graph.vertices().sort());
      for (const { from, to } of graph.edges()) {
        expect(result.depthOf.get(from)!).toBeLessThan(result.depthOf.get(to)!);
      }
      // Each non-root task has a prerequisite exactly one level above it (depth is tight).
      const tight = new Set(
        graph
          .edges()
          .filter((e) => result.depthOf.get(e.from)! + 1 === result.depthOf.get(e.to)!)
          .map((e) => e.to),
      );
      for (const [vertex, depth] of result.depthOf) {
        expect(tight.has(vertex)).toBe(depth > 0);
      }
    }
  });

  it('equals the critical-path earliest start when every duration is 1', () => {
    const graph = randomGraph(80, 200, 9, { acyclic: true });
    const depth = dependencyDepth(graph);
    const timing = criticalPathAnalysis(graph);
    for (const vertex of graph.vertices()) {
      expect(depth.depthOf.get(vertex)).toBe(timing.timingOf.get(vertex)!.earliestStart);
    }
  });

  it('handles a 25,000-task chain and rejects cycles', () => {
    const result = dependencyDepth(chainGraph(25_000));
    expect(result.maxDepth).toBe(24_999);
    expect(result.averageDepth).toBe(24_999 / 2);
    const cyclic = weightedGraph(
      [
        ['A', 1],
        ['B', 1],
      ],
      [
        ['A', 'B'],
        ['B', 'A'],
      ],
    );
    expectCycleError(() => dependencyDepth(cyclic));
  });
});
