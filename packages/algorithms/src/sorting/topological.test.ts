import { describe, expect, it } from 'vitest';
import { Graph } from '../graph/graph';
import { bandGraph, chainGraph, graphOf, randomGraph } from '../test-utils';
import { isReachable } from '../traversal/bfs';
import { topologicalSortDfs } from './dfs-topological';
import { topologicalSortKahn } from './kahn';
import { isValidTopologicalOrder } from './verify';

const specGraph = () =>
  graphOf(
    ['DB', 'AUTH', 'DASH', 'ANALYTICS', 'REPORT'],
    [
      ['DB', 'AUTH'],
      ['DB', 'ANALYTICS'],
      ['AUTH', 'DASH'],
      ['ANALYTICS', 'REPORT'],
    ],
  );

const diamond = () =>
  graphOf(
    ['A', 'B', 'C', 'D', 'E'],
    [
      ['A', 'B'],
      ['A', 'C'],
      ['B', 'D'],
      ['C', 'D'],
      ['D', 'E'],
    ],
  );

//  X -> A -> B -> C -> D, with C -> A closing a cycle. FREE is independent.
const cycleWithTail = () =>
  graphOf(
    ['X', 'A', 'B', 'C', 'D', 'FREE'],
    [
      ['X', 'A'],
      ['A', 'B'],
      ['B', 'C'],
      ['C', 'A'],
      ['C', 'D'],
    ],
  );

/** Independent oracle: a graph is cyclic iff some edge u -> v has u reachable from v. */
function hasCycleByReachability(graph: Graph): boolean {
  return graph.edges().some(({ from, to }) => isReachable(graph, to, from));
}

describe('isValidTopologicalOrder', () => {
  it('accepts valid orders and rejects invalid ones', () => {
    const graph = specGraph();
    expect(isValidTopologicalOrder(graph, ['DB', 'AUTH', 'ANALYTICS', 'DASH', 'REPORT'])).toBe(
      true,
    );
    expect(isValidTopologicalOrder(graph, ['DB', 'ANALYTICS', 'REPORT', 'AUTH', 'DASH'])).toBe(
      true,
    );
    // AUTH before its prerequisite DB.
    expect(isValidTopologicalOrder(graph, ['AUTH', 'DB', 'ANALYTICS', 'DASH', 'REPORT'])).toBe(
      false,
    );
    // Missing vertex, duplicated vertex, unknown vertex.
    expect(isValidTopologicalOrder(graph, ['DB', 'AUTH', 'ANALYTICS', 'DASH'])).toBe(false);
    expect(isValidTopologicalOrder(graph, ['DB', 'DB', 'AUTH', 'ANALYTICS', 'DASH'])).toBe(false);
    expect(isValidTopologicalOrder(graph, ['DB', 'AUTH', 'ANALYTICS', 'DASH', 'NOPE'])).toBe(false);
  });

  it('accepts the empty order for the empty graph and rejects any order of a cyclic graph', () => {
    expect(isValidTopologicalOrder(new Graph(), [])).toBe(true);
    const cyclic = graphOf(
      ['A', 'B'],
      [
        ['A', 'B'],
        ['B', 'A'],
      ],
    );
    expect(isValidTopologicalOrder(cyclic, ['A', 'B'])).toBe(false);
    expect(isValidTopologicalOrder(cyclic, ['B', 'A'])).toBe(false);
    expect(isValidTopologicalOrder(graphOf(['A'], [['A', 'A']]), ['A'])).toBe(false);
  });
});

describe('topologicalSortKahn', () => {
  it('orders the specification example', () => {
    const result = topologicalSortKahn(specGraph());
    expect(result).toEqual({
      hasCycle: false,
      order: ['DB', 'AUTH', 'ANALYTICS', 'DASH', 'REPORT'],
      unprocessed: [],
    });
  });

  it('waits for all prerequisites: D only after both B and C', () => {
    expect(topologicalSortKahn(diamond()).order).toEqual(['A', 'B', 'C', 'D', 'E']);
  });

  it('returns an empty order for an empty graph', () => {
    expect(topologicalSortKahn(new Graph())).toEqual({
      hasCycle: false,
      order: [],
      unprocessed: [],
    });
  });

  it('handles a single vertex', () => {
    expect(topologicalSortKahn(graphOf(['A'], [])).order).toEqual(['A']);
  });

  it('keeps independent tasks in insertion order', () => {
    expect(topologicalSortKahn(graphOf(['T1', 'T2', 'T3'], [])).order).toEqual(['T1', 'T2', 'T3']);
  });

  it('orders a chain even when vertices were inserted in reverse', () => {
    const graph = graphOf(
      ['C', 'B', 'A'],
      [
        ['A', 'B'],
        ['B', 'C'],
      ],
    );
    expect(topologicalSortKahn(graph).order).toEqual(['A', 'B', 'C']);
  });

  it('orders a disconnected graph', () => {
    const graph = graphOf(
      ['A', 'B', 'X', 'Y', 'ALONE'],
      [
        ['A', 'B'],
        ['X', 'Y'],
      ],
    );
    const result = topologicalSortKahn(graph);
    expect(result.order).toEqual(['A', 'X', 'ALONE', 'B', 'Y']);
    expect(isValidTopologicalOrder(graph, result.order)).toBe(true);
  });

  it('reports a cycle and separates what can run from what is blocked', () => {
    const result = topologicalSortKahn(cycleWithTail());
    expect(result.hasCycle).toBe(true);
    // X and FREE have no unmet prerequisites. A, B, C are on the cycle; D is behind it.
    expect(result.order).toEqual(['X', 'FREE']);
    expect(result.unprocessed).toEqual(['A', 'B', 'C', 'D']);
  });

  it('reports a cycle when every vertex is on it', () => {
    const graph = graphOf(
      ['A', 'B', 'C'],
      [
        ['A', 'B'],
        ['B', 'C'],
        ['C', 'A'],
      ],
    );
    expect(topologicalSortKahn(graph)).toEqual({
      hasCycle: true,
      order: [],
      unprocessed: ['A', 'B', 'C'],
    });
  });

  it('reports a self-loop as a cycle', () => {
    const result = topologicalSortKahn(graphOf(['A', 'B'], [['A', 'A']]));
    expect(result.hasCycle).toBe(true);
    expect(result.order).toEqual(['B']);
    expect(result.unprocessed).toEqual(['A']);
  });

  it('reports several separate cycles', () => {
    const graph = graphOf(
      ['A', 'B', 'P', 'Q', 'OK'],
      [
        ['A', 'B'],
        ['B', 'A'],
        ['P', 'Q'],
        ['Q', 'P'],
      ],
    );
    const result = topologicalSortKahn(graph);
    expect(result.hasCycle).toBe(true);
    expect(result.order).toEqual(['OK']);
    expect(result.unprocessed).toEqual(['A', 'B', 'P', 'Q']);
  });

  it('does not modify the graph', () => {
    const graph = specGraph();
    const before = graph.toData();
    topologicalSortKahn(graph);
    expect(graph.toData()).toEqual(before);
  });
});

describe('topologicalSortDfs', () => {
  it('orders the specification example (a different but equally valid order)', () => {
    const graph = specGraph();
    const result = topologicalSortDfs(graph);
    expect(result).toEqual({
      hasCycle: false,
      order: ['DB', 'ANALYTICS', 'REPORT', 'AUTH', 'DASH'],
    });
    expect(isValidTopologicalOrder(graph, result.order)).toBe(true);
  });

  it('places D after both B and C on a diamond', () => {
    expect(topologicalSortDfs(diamond()).order).toEqual(['A', 'C', 'B', 'D', 'E']);
  });

  it('returns an empty order for an empty graph', () => {
    expect(topologicalSortDfs(new Graph())).toEqual({ hasCycle: false, order: [] });
  });

  it('handles a single vertex and independent tasks', () => {
    expect(topologicalSortDfs(graphOf(['A'], [])).order).toEqual(['A']);
    expect(topologicalSortDfs(graphOf(['T1', 'T2', 'T3'], [])).order).toEqual(['T3', 'T2', 'T1']);
  });

  it('orders a chain even when vertices were inserted in reverse', () => {
    const graph = graphOf(
      ['C', 'B', 'A'],
      [
        ['A', 'B'],
        ['B', 'C'],
      ],
    );
    expect(topologicalSortDfs(graph).order).toEqual(['A', 'B', 'C']);
  });

  it('orders a disconnected graph', () => {
    const graph = graphOf(
      ['A', 'B', 'X', 'Y', 'ALONE'],
      [
        ['A', 'B'],
        ['X', 'Y'],
      ],
    );
    const result = topologicalSortDfs(graph);
    expect(result.hasCycle).toBe(false);
    expect(isValidTopologicalOrder(graph, result.order)).toBe(true);
  });

  it('reports cycles, self-loops and returns no order for them', () => {
    expect(topologicalSortDfs(cycleWithTail())).toEqual({ hasCycle: true, order: [] });
    expect(topologicalSortDfs(graphOf(['A'], [['A', 'A']]))).toEqual({ hasCycle: true, order: [] });
    // The cycle is not reachable from the first vertex.
    const hidden = graphOf(
      ['P', 'Q', 'A', 'B'],
      [
        ['P', 'Q'],
        ['A', 'B'],
        ['B', 'A'],
      ],
    );
    expect(topologicalSortDfs(hidden).hasCycle).toBe(true);
  });

  it('does not mistake a shared dependency for a cycle', () => {
    expect(topologicalSortDfs(diamond()).hasCycle).toBe(false);
  });
});

describe('topological sorting - both algorithms on generated graphs', () => {
  const acyclicCases = [
    { vertexTotal: 10, edgeTotal: 15, seed: 1 },
    { vertexTotal: 50, edgeTotal: 120, seed: 2 },
    { vertexTotal: 50, edgeTotal: 600, seed: 3 },
    { vertexTotal: 200, edgeTotal: 500, seed: 4 },
    { vertexTotal: 200, edgeTotal: 60, seed: 5 },
  ];

  it.each(acyclicCases)(
    'both produce valid orders on a random DAG ($vertexTotal vertices, $edgeTotal edges)',
    ({ vertexTotal, edgeTotal, seed }) => {
      const graph = randomGraph(vertexTotal, edgeTotal, seed, { acyclic: true });
      const kahn = topologicalSortKahn(graph);
      const depthFirst = topologicalSortDfs(graph);
      expect(kahn.hasCycle).toBe(false);
      expect(kahn.unprocessed).toEqual([]);
      expect(depthFirst.hasCycle).toBe(false);
      expect(isValidTopologicalOrder(graph, kahn.order)).toBe(true);
      expect(isValidTopologicalOrder(graph, depthFirst.order)).toBe(true);
    },
  );

  const mixedCases = [
    { vertexTotal: 8, edgeTotal: 6, seed: 11 },
    { vertexTotal: 8, edgeTotal: 10, seed: 12 },
    { vertexTotal: 30, edgeTotal: 20, seed: 13 },
    { vertexTotal: 30, edgeTotal: 28, seed: 14 },
    { vertexTotal: 30, edgeTotal: 45, seed: 15 },
    { vertexTotal: 120, edgeTotal: 70, seed: 16 },
    { vertexTotal: 120, edgeTotal: 110, seed: 17 },
    { vertexTotal: 120, edgeTotal: 240, seed: 18 },
  ];

  it.each(mixedCases)(
    'both agree with a reachability oracle on whether a cycle exists ($vertexTotal vertices, $edgeTotal edges, seed $seed)',
    ({ vertexTotal, edgeTotal, seed }) => {
      const graph = randomGraph(vertexTotal, edgeTotal, seed);
      const expected = hasCycleByReachability(graph);
      const kahn = topologicalSortKahn(graph);
      const depthFirst = topologicalSortDfs(graph);
      expect(kahn.hasCycle).toBe(expected);
      expect(depthFirst.hasCycle).toBe(expected);
      if (expected) {
        // Kahn's partial result: the two lists partition the vertices...
        expect([...kahn.order, ...kahn.unprocessed].sort()).toEqual(graph.vertices().sort());
        // ...and the processed part never depends on a blocked vertex.
        const blocked = new Set(kahn.unprocessed);
        for (const { from, to } of graph.edges()) {
          if (blocked.has(from)) expect(blocked.has(to)).toBe(true);
        }
      } else {
        expect(isValidTopologicalOrder(graph, kahn.order)).toBe(true);
        expect(isValidTopologicalOrder(graph, depthFirst.order)).toBe(true);
      }
    },
  );

  it('the generated cases include both cyclic and acyclic graphs', () => {
    const outcomes = mixedCases.map(({ vertexTotal, edgeTotal, seed }) =>
      hasCycleByReachability(randomGraph(vertexTotal, edgeTotal, seed)),
    );
    expect(outcomes).toContain(true);
    expect(outcomes).toContain(false);
  });
});

describe('topological sorting - very large graphs', () => {
  it('both order a 25,000-vertex chain', () => {
    const graph = chainGraph(25_000);
    const expected = Array.from({ length: 25_000 }, (_, i) => `N${i}`);
    expect(topologicalSortKahn(graph).order).toEqual(expected);
    expect(topologicalSortDfs(graph).order).toEqual(expected);
  });

  it('both order a 25,000-vertex graph with about 75,000 edges', () => {
    const graph = bandGraph(25_000);
    const kahn = topologicalSortKahn(graph);
    const depthFirst = topologicalSortDfs(graph);
    expect(kahn.hasCycle).toBe(false);
    expect(depthFirst.hasCycle).toBe(false);
    expect(isValidTopologicalOrder(graph, kahn.order)).toBe(true);
    expect(isValidTopologicalOrder(graph, depthFirst.order)).toBe(true);
  });

  it('both detect a single back edge closing a 25,000-vertex chain', () => {
    const graph = chainGraph(25_000);
    graph.addEdge('N24999', 'N0');
    const kahn = topologicalSortKahn(graph);
    expect(kahn.hasCycle).toBe(true);
    expect(kahn.order).toEqual([]);
    expect(kahn.unprocessed).toHaveLength(25_000);
    expect(topologicalSortDfs(graph).hasCycle).toBe(true);
  });
});
