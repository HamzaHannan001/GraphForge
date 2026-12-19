import { describe, expect, it } from 'vitest';
import { detectCycle } from './cycle-detection/detect-cycle';
import { Graph } from './graph/graph';
import type { GraphData } from './graph/types';
import { buildGraph, validateGraphData } from './graph/validation';
import { impactAnalysis, incrementalRebuild } from './incremental/incremental-rebuild';
import { criticalPathAnalysis } from './optimization/critical-path';
import { dependencyDepth } from './optimization/dependency-depth';
import { whatIf } from './scenario/what-if';
import { tarjanScc } from './scc/tarjan';
import { scheduleTasks } from './scheduling/scheduler';
import { simulateSchedule } from './scheduling/simulation';
import { SCHEDULING_STRATEGIES, type ScheduleResult } from './scheduling/types';
import { topologicalSortDfs } from './sorting/dfs-topological';
import { topologicalSortKahn } from './sorting/kahn';
import { isValidTopologicalOrder } from './sorting/verify';
import { randomGraph } from './test-utils';
import { bfs, bfsAll, isReachable } from './traversal/bfs';
import { dfs, dfsAll } from './traversal/dfs';

// The test cases the project specification requires (Part 14), each run
// against every algorithm. Expected values were worked out by hand.
// Case 12 (very large graph) is in stress.test.ts.

function graph(nodes: [string, number][], edges: [string, string][]): Graph {
  const result = new Graph();
  for (const [id, duration] of nodes) result.addVertex(id, duration);
  for (const [from, to] of edges) result.addEdge(from, to);
  return result;
}

const errorWithCode = (code: string) => expect.objectContaining({ code });
const PARALLEL = SCHEDULING_STRATEGIES.filter((strategy) => strategy !== 'sequential');

/** Runs everything that works on any graph and returns the results. */
function analyse(g: Graph) {
  return {
    bfs: bfsAll(g),
    dfs: dfsAll(g),
    kahn: topologicalSortKahn(g),
    topoDfs: topologicalSortDfs(g),
    cycle: detectCycle(g),
    scc: tarjanScc(g),
  };
}

describe('1. Empty graph', () => {
  const g = new Graph();

  it('every algorithm returns an empty result', () => {
    const r = analyse(g);
    expect(r.bfs.order).toEqual([]);
    expect(r.dfs.order).toEqual([]);
    expect(r.kahn).toMatchObject({ order: [], hasCycle: false, unprocessed: [] });
    expect(r.topoDfs).toMatchObject({ order: [], hasCycle: false });
    expect(r.cycle).toEqual({ hasCycle: false, cycle: null });
    expect(r.scc.components).toEqual([]);
    expect(criticalPathAnalysis(g)).toMatchObject({ projectDuration: 0, criticalPath: [] });
    expect(dependencyDepth(g).maxDepth).toBe(0);
    expect(impactAnalysis(g, [])).toMatchObject({ affected: [], unaffected: [] });
  });

  it.each(SCHEDULING_STRATEGIES)('%s schedules nothing in zero time', (strategy) => {
    const result = simulateSchedule(g, { strategy, workers: 3 });
    expect(result.schedule.tasks).toEqual([]);
    expect(result.metrics).toMatchObject({ makespan: 0, totalWork: 0, utilization: 0, speedup: 1 });
  });

  it('is valid as a document', () => {
    expect(validateGraphData({ nodes: [], edges: [] })).toEqual({ valid: true, issues: [] });
  });
});

describe('2. Single-node graph', () => {
  const g = graph([['X', 4]], []);

  it('every algorithm handles the one node', () => {
    const r = analyse(g);
    expect(r.bfs.order).toEqual(['X']);
    expect(r.dfs.order).toEqual(['X']);
    expect(bfs(g, 'X').levels.get('X')).toBe(0);
    expect(dfs(g, 'X').postOrder).toEqual(['X']);
    expect(r.kahn.order).toEqual(['X']);
    expect(r.topoDfs.order).toEqual(['X']);
    expect(r.cycle.hasCycle).toBe(false);
    expect(r.scc.components).toEqual([['X']]);
    expect(r.scc.cyclicComponents).toEqual([]);
    expect(dependencyDepth(g).depthOf.get('X')).toBe(0);
    expect(isReachable(g, 'X', 'X')).toBe(true);
  });

  it('the critical path is the node itself', () => {
    const result = criticalPathAnalysis(g);
    expect(result.projectDuration).toBe(4);
    expect(result.criticalPath).toEqual(['X']);
    expect(result.timingOf.get('X')).toMatchObject({ earliestStart: 0, latestFinish: 4, slack: 0 });
  });

  it.each(SCHEDULING_STRATEGIES)('%s finishes at 4 however many workers there are', (strategy) => {
    for (const workers of [1, 2, 64]) {
      expect(scheduleTasks(g, { strategy, workers }).makespan).toBe(4);
    }
  });

  it('a self-loop on a single node is a cycle', () => {
    const loop = graph([['X', 4]], [['X', 'X']]);
    expect(detectCycle(loop).cycle).toEqual(['X', 'X']);
    expect(tarjanScc(loop).cyclicComponents).toEqual([['X']]);
    expect(topologicalSortKahn(loop).hasCycle).toBe(true);
  });
});

describe('3. Disconnected graph', () => {
  // Two separate chains and one isolated task.
  const g = graph(
    [
      ['A', 2],
      ['B', 3],
      ['C', 4],
      ['D', 1],
      ['E', 6],
    ],
    [
      ['A', 'B'],
      ['C', 'D'],
    ],
  );

  it('a traversal from one node stays in its component; a full sweep visits all', () => {
    expect(bfs(g, 'A').order).toEqual(['A', 'B']);
    expect(dfs(g, 'C').order).toEqual(['C', 'D']);
    expect(isReachable(g, 'A', 'D')).toBe(false);
    expect(bfsAll(g).order).toHaveLength(5);
    expect(bfsAll(g).roots).toEqual(['A', 'C', 'E']);
    expect(dfsAll(g).roots).toEqual(['A', 'C', 'E']);
  });

  it('is sorted, has no cycle, and each node is its own component', () => {
    const r = analyse(g);
    expect(isValidTopologicalOrder(g, r.kahn.order)).toBe(true);
    expect(isValidTopologicalOrder(g, r.topoDfs.order)).toBe(true);
    expect(r.cycle.hasCycle).toBe(false);
    expect(r.scc.components).toHaveLength(5);
  });

  it('the critical path is the longest of the separate parts', () => {
    // A-B = 5, C-D = 5, E = 6.
    const result = criticalPathAnalysis(g);
    expect(result.projectDuration).toBe(6);
    expect(result.criticalPath).toEqual(['E']);
    expect(result.timingOf.get('A')!.slack).toBe(1);
  });

  it('a change affects only its own component', () => {
    expect(impactAnalysis(g, ['A']).affected).toEqual(['A', 'B']);
    expect(impactAnalysis(g, ['E']).unaffected).toEqual(['A', 'B', 'C', 'D']);
  });
});

describe('4. Linear dependency chain', () => {
  const ids = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6'];
  const durations = [3, 1, 4, 1, 5, 9];
  const g = graph(
    ids.map((id, index) => [id, durations[index]!]),
    ids.slice(1).map((id, index) => [ids[index]!, id]),
  );

  it('has exactly one topological order', () => {
    expect(topologicalSortKahn(g).order).toEqual(ids);
    expect(topologicalSortDfs(g).order).toEqual(ids);
    expect(bfs(g, 'T1').order).toEqual(ids);
    expect(dfs(g, 'T1').order).toEqual(ids);
    expect(bfs(g, 'T1').levels.get('T6')).toBe(5);
  });

  it('every task is critical and the depth is n - 1', () => {
    const result = criticalPathAnalysis(g);
    expect(result.projectDuration).toBe(23);
    expect(result.criticalPath).toEqual(ids);
    expect(result.criticalTasks).toEqual(ids);
    expect(dependencyDepth(g).maxDepth).toBe(5);
  });

  it.each(SCHEDULING_STRATEGIES)('%s: extra workers cannot shorten a chain', (strategy) => {
    const result = simulateSchedule(g, { strategy, workers: 4 });
    expect(result.metrics.makespan).toBe(23);
    expect(result.metrics.speedup).toBe(1);
    expect(result.metrics.gapToLowerBound).toBe(0);
    expect(result.schedule.tasks.map((task) => task.id)).toEqual(ids);
  });

  it('changing the middle of the chain rebuilds everything after it', () => {
    const result = incrementalRebuild(g, ['T4'], { strategy: 'fifo', workers: 2 });
    expect(result.rebuildOrder).toEqual(['T4', 'T5', 'T6']);
    expect(result.savings.tasksSkipped).toBe(3);
    expect(result.incremental.metrics.makespan).toBe(15);
  });
});

describe('5. Multiple independent tasks', () => {
  const g = graph(
    [
      ['A', 3],
      ['B', 1],
      ['C', 4],
      ['D', 1],
      ['E', 5],
    ],
    [],
  );

  it('any order is valid; depth is 0; the longest task is the critical path', () => {
    expect(topologicalSortKahn(g).order).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(isValidTopologicalOrder(g, ['E', 'D', 'C', 'B', 'A'])).toBe(true);
    expect(dependencyDepth(g).maxDepth).toBe(0);
    expect(criticalPathAnalysis(g)).toMatchObject({ projectDuration: 5, criticalPath: ['E'] });
    expect(tarjanScc(g).components).toHaveLength(5);
  });

  it('one worker takes the sum; five workers take the longest task', () => {
    for (const strategy of PARALLEL) {
      expect(scheduleTasks(g, { strategy, workers: 1 }).makespan).toBe(14);
      expect(scheduleTasks(g, { strategy, workers: 5 }).makespan).toBe(5);
    }
  });

  it('longest task first packs two workers perfectly: 5+1+1 and 4+3', () => {
    // W1: E 0-5, then B 5-6, D 6-7.  W2: C 0-4, then A 4-7.
    const result = simulateSchedule(g, { strategy: 'longest-processing-time', workers: 2 });
    expect(result.metrics.makespan).toBe(7);
    expect(result.metrics.gapToLowerBound).toBe(0);
    expect(result.metrics.utilization).toBe(1);
  });

  it('FIFO on two workers is worse: 9', () => {
    // FIFO takes tasks in arrival order A, B, C, D, E.
    // t=0: A on W1 (0-3), B on W2 (0-1). t=1: C on W2 (1-5).
    // t=3: D on W1 (3-4). t=4: E on W1 (4-9).
    expect(scheduleTasks(g, { strategy: 'fifo', workers: 2 }).makespan).toBe(9);
  });
});

describe('6. Complex DAG (critical path verified by hand)', () => {
  //   A(3) -> C(4) -> E(2) -> G(1)
  //   A(3) -> D(5) -> E(2)
  //   B(2) -> D(5) -> F(3) -> G(1)
  const g = graph(
    [
      ['A', 3],
      ['B', 2],
      ['C', 4],
      ['D', 5],
      ['E', 2],
      ['F', 3],
      ['G', 1],
    ],
    [
      ['A', 'C'],
      ['A', 'D'],
      ['B', 'D'],
      ['C', 'E'],
      ['D', 'E'],
      ['D', 'F'],
      ['E', 'G'],
      ['F', 'G'],
    ],
  );

  it('both topological sorts give a valid order', () => {
    expect(isValidTopologicalOrder(g, topologicalSortKahn(g).order)).toBe(true);
    expect(isValidTopologicalOrder(g, topologicalSortDfs(g).order)).toBe(true);
    expect(detectCycle(g).hasCycle).toBe(false);
    expect(tarjanScc(g).cyclicComponents).toEqual([]);
  });

  it('BFS levels are the fewest steps from the start', () => {
    expect([...bfs(g, 'A').levels]).toEqual([
      ['A', 0],
      ['C', 1],
      ['D', 1],
      ['E', 2],
      ['F', 2],
      ['G', 3],
    ]);
  });

  it('earliest and latest times match the hand calculation', () => {
    //        ES  EF  LS  LF  slack
    //   A     0   3   0   3   0
    //   B     0   2   1   3   1
    //   C     3   7   5   9   2
    //   D     3   8   3   8   0
    //   E     8  10   9  11   1
    //   F     8  11   8  11   0
    //   G    11  12  11  12   0
    const result = criticalPathAnalysis(g);
    const row = (id: string) => {
      const t = result.timingOf.get(id)!;
      return [t.earliestStart, t.earliestFinish, t.latestStart, t.latestFinish, t.slack];
    };
    expect(result.projectDuration).toBe(12);
    expect(row('A')).toEqual([0, 3, 0, 3, 0]);
    expect(row('B')).toEqual([0, 2, 1, 3, 1]);
    expect(row('C')).toEqual([3, 7, 5, 9, 2]);
    expect(row('D')).toEqual([3, 8, 3, 8, 0]);
    expect(row('E')).toEqual([8, 10, 9, 11, 1]);
    expect(row('F')).toEqual([8, 11, 8, 11, 0]);
    expect(row('G')).toEqual([11, 12, 11, 12, 0]);
    expect(result.criticalPath).toEqual(['A', 'D', 'F', 'G']);
    expect(result.criticalTasks).toEqual(['A', 'D', 'F', 'G']);
  });

  it('dependency depth is the longest chain of prerequisites', () => {
    expect([...dependencyDepth(g).depthOf]).toEqual(
      expect.arrayContaining([
        ['A', 0],
        ['B', 0],
        ['C', 1],
        ['D', 1],
        ['E', 2],
        ['F', 2],
        ['G', 3],
      ]),
    );
  });

  it('with enough workers every parallel strategy reaches the critical path length', () => {
    for (const strategy of PARALLEL) {
      expect(scheduleTasks(g, { strategy, workers: 7 }).makespan).toBe(12);
    }
    expect(scheduleTasks(g, { strategy: 'sequential', workers: 7 }).makespan).toBe(20);
  });

  it('a change to D rebuilds D and everything after it', () => {
    const impact = impactAnalysis(g, ['D']);
    expect(impact.affected).toEqual(['D', 'E', 'F', 'G']);
    expect(impact.unaffected).toEqual(['A', 'B', 'C']);
    expect(impact.distanceOf.get('G')).toBe(2);
  });

  it('what-if: shortening D to 1 moves the critical path to A, C, E, G', () => {
    const options = { strategy: 'critical-path-first', workers: 7 } as const;
    const result = whatIf(g, options, { ...options, durations: new Map([['D', 1]]) });
    // A 0-3, C 3-7, E 7-9, G 9-10.
    expect(result.modified.metrics.makespan).toBe(10);
    expect(result.criticalPath.after).toEqual(['A', 'C', 'E', 'G']);
  });
});

describe('7. Circular dependency', () => {
  // A -> B -> C -> A, with D depending on C.
  const g = graph(
    [
      ['A', 1],
      ['B', 2],
      ['C', 3],
      ['D', 4],
    ],
    [
      ['A', 'B'],
      ['B', 'C'],
      ['C', 'A'],
      ['C', 'D'],
    ],
  );

  it('is detected by every algorithm that can report a cycle', () => {
    const r = analyse(g);
    expect(r.kahn.hasCycle).toBe(true);
    expect(r.kahn.order).toEqual([]);
    // D is not on the cycle, but it can never run because it waits for C.
    expect(r.kahn.unprocessed).toEqual(['A', 'B', 'C', 'D']);
    expect(r.topoDfs).toMatchObject({ hasCycle: true, order: [] });
    expect(r.cycle.cycle).toEqual(['A', 'B', 'C', 'A']);
    expect(r.scc.cyclicComponents).toEqual([['A', 'B', 'C']]);
  });

  it('traversals still terminate and visit each node once', () => {
    expect(bfs(g, 'A').order).toEqual(['A', 'B', 'C', 'D']);
    expect(dfs(g, 'A').order).toEqual(['A', 'B', 'C', 'D']);
    expect(isReachable(g, 'D', 'A')).toBe(false);
  });

  it('algorithms that need an order refuse with CYCLE_DETECTED', () => {
    expect(() => criticalPathAnalysis(g)).toThrow(errorWithCode('CYCLE_DETECTED'));
    expect(() => dependencyDepth(g)).toThrow(errorWithCode('CYCLE_DETECTED'));
    for (const strategy of SCHEDULING_STRATEGIES) {
      expect(() => scheduleTasks(g, { strategy, workers: 2 })).toThrow(
        errorWithCode('CYCLE_DETECTED'),
      );
    }
    expect(() => incrementalRebuild(g, ['A'], { strategy: 'fifo', workers: 2 })).toThrow(
      errorWithCode('CYCLE_DETECTED'),
    );
  });

  it('impact analysis works: a change on the cycle affects all of it', () => {
    expect(impactAnalysis(g, ['B']).affected).toEqual(['A', 'B', 'C', 'D']);
  });
});

describe('8. Multiple circular components', () => {
  // F -> A <-> B,   C -> D -> E -> C,   G alone.
  const g = graph(
    ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((id) => [id, 1]),
    [
      ['A', 'B'],
      ['B', 'A'],
      ['C', 'D'],
      ['D', 'E'],
      ['E', 'C'],
      ['F', 'A'],
    ],
  );

  it('Tarjan finds both cycles and nothing else', () => {
    const { components, cyclicComponents, componentOf } = tarjanScc(g);
    expect(components).toHaveLength(4);
    expect(cyclicComponents.map((component) => [...component].sort())).toEqual(
      expect.arrayContaining([
        ['A', 'B'],
        ['C', 'D', 'E'],
      ]),
    );
    expect(cyclicComponents).toHaveLength(2);
    expect(componentOf.get('A')).toBe(componentOf.get('B'));
    expect(componentOf.get('C')).toBe(componentOf.get('E'));
    expect(componentOf.get('A')).not.toBe(componentOf.get('C'));
  });

  it('Kahn processes what it can and lists the rest', () => {
    const result = topologicalSortKahn(g);
    expect(result.hasCycle).toBe(true);
    expect(result.unprocessed).toEqual(['A', 'B', 'C', 'D', 'E']);
  });

  it('cycle detection reports one real cycle', () => {
    const { cycle } = detectCycle(g);
    expect(cycle).not.toBeNull();
    expect(cycle![0]).toBe(cycle![cycle!.length - 1]);
    for (let i = 0; i + 1 < cycle!.length; i++) {
      expect(g.hasEdge(cycle![i]!, cycle![i + 1]!)).toBe(true);
    }
  });
});

describe('9. Invalid node reference', () => {
  const data: GraphData = {
    nodes: [{ id: 'A', duration: 1 }],
    edges: [
      { from: 'A', to: 'MISSING' },
      { from: 'GHOST', to: 'A' },
    ],
  };

  it('is reported by validation, with the position of each bad edge', () => {
    const { valid, issues } = validateGraphData(data);
    expect(valid).toBe(false);
    expect(issues.map((issue) => [issue.code, issue.path, issue.message])).toEqual([
      ['INVALID_EDGE_REFERENCE', 'edges[0]', 'Edge target "MISSING" is not a node in this graph'],
      ['INVALID_EDGE_REFERENCE', 'edges[1]', 'Edge source "GHOST" is not a node in this graph'],
    ]);
  });

  it('cannot be built, added by hand, or used as a starting point', () => {
    expect(() => buildGraph(data)).toThrow(errorWithCode('INVALID_GRAPH'));
    const g = graph([['A', 1]], []);
    expect(() => g.addEdge('A', 'MISSING')).toThrow(errorWithCode('VERTEX_NOT_FOUND'));
    expect(() => bfs(g, 'MISSING')).toThrow(errorWithCode('VERTEX_NOT_FOUND'));
    expect(() => dfs(g, 'MISSING')).toThrow(errorWithCode('VERTEX_NOT_FOUND'));
    expect(() => impactAnalysis(g, ['MISSING'])).toThrow(errorWithCode('VERTEX_NOT_FOUND'));
    expect(() => isReachable(g, 'A', 'MISSING')).toThrow(errorWithCode('VERTEX_NOT_FOUND'));
  });
});

describe('10. Duplicate node ID', () => {
  const data: GraphData = {
    nodes: [
      { id: 'A', duration: 1 },
      { id: 'B', duration: 2 },
      { id: 'A', duration: 3 },
    ],
    edges: [],
  };

  it('is reported by validation and rejected by the graph', () => {
    const { issues } = validateGraphData(data);
    expect(issues.map((issue) => [issue.code, issue.path])).toEqual([
      ['DUPLICATE_NODE_ID', 'nodes[2]'],
    ]);
    expect(() => buildGraph(data)).toThrow(errorWithCode('INVALID_GRAPH'));
    const g = graph([['A', 1]], []);
    expect(() => g.addVertex('A', 9)).toThrow(errorWithCode('DUPLICATE_VERTEX'));
    // The failed call must not have changed anything.
    expect(g.getDuration('A')).toBe(1);
    expect(g.vertexCount).toBe(1);
  });
});

describe('11. Duplicate edge', () => {
  const data: GraphData = {
    nodes: [
      { id: 'A', duration: 1 },
      { id: 'B', duration: 2 },
    ],
    edges: [
      { from: 'A', to: 'B' },
      { from: 'A', to: 'B' },
    ],
  };

  it('is reported by validation and rejected by the graph', () => {
    const { issues } = validateGraphData(data);
    expect(issues.map((issue) => [issue.code, issue.path])).toEqual([
      ['DUPLICATE_EDGE', 'edges[1]'],
    ]);
    expect(() => buildGraph(data)).toThrow(errorWithCode('INVALID_GRAPH'));
    const g = graph(
      [
        ['A', 1],
        ['B', 2],
      ],
      [['A', 'B']],
    );
    expect(() => g.addEdge('A', 'B')).toThrow(errorWithCode('DUPLICATE_EDGE'));
    expect(g.edgeCount).toBe(1);
    // The opposite direction is a different edge.
    expect(() => g.addEdge('B', 'A')).not.toThrow();
  });
});

// The scheduling rules of Part 14, checked here directly from the task list
// rather than through findScheduleViolations, so the two checks are independent.
describe('Scheduling rules on random graphs', () => {
  function check(g: Graph, schedule: ScheduleResult) {
    const byId = new Map(schedule.tasks.map((task) => [task.id, task]));

    // Every task executes exactly once.
    expect(schedule.tasks).toHaveLength(g.vertexCount);
    expect(byId.size).toBe(g.vertexCount);

    // No task begins before its dependencies finish.
    for (const { from, to } of g.edges()) {
      expect(byId.get(to)!.start).toBeGreaterThanOrEqual(byId.get(from)!.finish);
    }

    // No worker executes two tasks simultaneously.
    const perWorker = new Map<number, { start: number; finish: number }[]>();
    for (const task of schedule.tasks) {
      expect(task.worker).toBeGreaterThanOrEqual(0);
      expect(task.worker).toBeLessThan(schedule.workers);
      perWorker.set(task.worker, [...(perWorker.get(task.worker) ?? []), task]);
    }
    for (const list of perWorker.values()) {
      list.sort((a, b) => a.start - b.start || a.finish - b.finish);
      for (let i = 1; i < list.length; i++) {
        expect(list[i]!.start).toBeGreaterThanOrEqual(list[i - 1]!.finish);
      }
    }

    // Makespan equals the maximum task completion time.
    expect(schedule.makespan).toBe(Math.max(0, ...schedule.tasks.map((task) => task.finish)));
  }

  it.each(SCHEDULING_STRATEGIES)('%s obeys every rule', (strategy) => {
    for (let seed = 1; seed <= 30; seed++) {
      const g = randomGraph(60, 150, seed, { acyclic: true });
      g.vertices().forEach((id, index) => g.setDuration(id, (index * 5 + seed) % 8));
      for (const workers of [1, 2, 3, 8, 100]) {
        const result = simulateSchedule(g, { strategy, workers });
        check(g, result.schedule);

        // Worker utilization stays within valid bounds.
        expect(result.metrics.utilization).toBeGreaterThanOrEqual(0);
        expect(result.metrics.utilization).toBeLessThanOrEqual(1 + 1e-12);
        for (const usage of result.workerUsage) {
          expect(usage.utilization).toBeGreaterThanOrEqual(0);
          expect(usage.utilization).toBeLessThanOrEqual(1 + 1e-12);
          expect(usage.idleTime).toBeGreaterThanOrEqual(0);
        }
        expect(result.metrics.makespan).toBeGreaterThanOrEqual(result.metrics.lowerBound - 1e-9);
      }
    }
  });

  it('sequential scheduling respects dependency order and never overlaps', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const g = randomGraph(60, 150, seed, { acyclic: true });
      const { tasks, makespan, workers } = scheduleTasks(g, { strategy: 'sequential', workers: 8 });
      expect(workers).toBe(1);
      expect(
        isValidTopologicalOrder(
          g,
          tasks.map((task) => task.id),
        ),
      ).toBe(true);
      // One after another, with no gap: each starts when the previous finishes.
      for (let i = 1; i < tasks.length; i++) expect(tasks[i]!.start).toBe(tasks[i - 1]!.finish);
      expect(makespan).toBe(tasks.reduce((sum, task) => sum + task.duration, 0));
    }
  });
});
