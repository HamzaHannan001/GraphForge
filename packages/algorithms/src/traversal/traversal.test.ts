import { describe, expect, it } from 'vitest';
import { GraphError } from '../graph/errors';
import { Graph } from '../graph/graph';
import type { VertexId } from '../graph/types';
import { bfs, bfsAll, isReachable } from './bfs';
import { dfs, dfsAll } from './dfs';

/** Builds a graph from vertex ids and `[from, to]` pairs. */
function graphOf(vertices: readonly VertexId[], edges: readonly (readonly [string, string])[]) {
  const graph = new Graph();
  for (const id of vertices) graph.addVertex(id, 1);
  for (const [from, to] of edges) graph.addEdge(from, to);
  return graph;
}

function expectVertexNotFound(action: () => unknown): void {
  let caught: unknown;
  try {
    action();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(GraphError);
  expect((caught as GraphError).code).toBe('VERTEX_NOT_FOUND');
}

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

//   A -> B -> D -> E
//   A -> C -> D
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

const cycle3 = () =>
  graphOf(
    ['A', 'B', 'C'],
    [
      ['A', 'B'],
      ['B', 'C'],
      ['C', 'A'],
    ],
  );

const disconnected = () =>
  graphOf(
    ['A', 'B', 'X', 'Y', 'ALONE'],
    [
      ['A', 'B'],
      ['X', 'Y'],
    ],
  );

describe('bfs', () => {
  it('visits the specification example level by level', () => {
    const result = bfs(specGraph(), 'DB');
    expect(result.order).toEqual(['DB', 'AUTH', 'ANALYTICS', 'DASH', 'REPORT']);
    expect(Object.fromEntries(result.levels)).toEqual({
      DB: 0,
      AUTH: 1,
      ANALYTICS: 1,
      DASH: 2,
      REPORT: 2,
    });
    expect(Object.fromEntries(result.parents)).toEqual({
      DB: null,
      AUTH: 'DB',
      ANALYTICS: 'DB',
      DASH: 'AUTH',
      REPORT: 'ANALYTICS',
    });
  });

  it('only visits what is downstream of the start vertex', () => {
    expect(bfs(specGraph(), 'AUTH').order).toEqual(['AUTH', 'DASH']);
    expect(bfs(specGraph(), 'REPORT').order).toEqual(['REPORT']);
  });

  it('visits a shared descendant once, through the first parent that reached it', () => {
    const result = bfs(diamond(), 'A');
    expect(result.order).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(result.parents.get('D')).toBe('B');
    expect(result.levels.get('E')).toBe(3);
  });

  it('assigns the fewest-edges distance when a shortcut exists', () => {
    // Long way A -> B -> C -> D and a direct edge A -> D.
    const graph = graphOf(
      ['A', 'B', 'C', 'D'],
      [
        ['A', 'B'],
        ['B', 'C'],
        ['C', 'D'],
        ['A', 'D'],
      ],
    );
    const result = bfs(graph, 'A');
    expect(result.levels.get('D')).toBe(1);
    expect(result.parents.get('D')).toBe('A');
    expect(result.order).toEqual(['A', 'B', 'D', 'C']);
  });

  it('handles a single-vertex graph', () => {
    const result = bfs(graphOf(['A'], []), 'A');
    expect(result.order).toEqual(['A']);
    expect(result.levels.get('A')).toBe(0);
    expect(result.parents.get('A')).toBeNull();
  });

  it('walks a linear chain in order', () => {
    const graph = graphOf(
      ['A', 'B', 'C', 'D'],
      [
        ['A', 'B'],
        ['B', 'C'],
        ['C', 'D'],
      ],
    );
    expect(bfs(graph, 'A').order).toEqual(['A', 'B', 'C', 'D']);
    expect(bfs(graph, 'C').order).toEqual(['C', 'D']);
  });

  it('terminates on a cycle and visits each vertex once', () => {
    expect(bfs(cycle3(), 'A').order).toEqual(['A', 'B', 'C']);
    expect(bfs(cycle3(), 'B').order).toEqual(['B', 'C', 'A']);
  });

  it('terminates on a self-loop', () => {
    const graph = graphOf(
      ['A', 'B'],
      [
        ['A', 'A'],
        ['A', 'B'],
      ],
    );
    expect(bfs(graph, 'A').order).toEqual(['A', 'B']);
  });

  it('does not cross into a disconnected part of the graph', () => {
    expect(bfs(disconnected(), 'A').order).toEqual(['A', 'B']);
    expect(bfs(disconnected(), 'ALONE').order).toEqual(['ALONE']);
  });

  it('throws for an unknown start vertex, including on an empty graph', () => {
    expectVertexNotFound(() => bfs(specGraph(), 'MISSING'));
    expectVertexNotFound(() => bfs(new Graph(), 'A'));
  });

  it('does not modify the graph', () => {
    const graph = specGraph();
    const before = graph.toData();
    bfs(graph, 'DB');
    expect(graph.toData()).toEqual(before);
  });
});

describe('dfs', () => {
  it('goes deep before going wide on the specification example', () => {
    const result = dfs(specGraph(), 'DB');
    expect(result.order).toEqual(['DB', 'AUTH', 'DASH', 'ANALYTICS', 'REPORT']);
    expect(result.postOrder).toEqual(['DASH', 'AUTH', 'REPORT', 'ANALYTICS', 'DB']);
    expect(Object.fromEntries(result.parents)).toEqual({
      DB: null,
      AUTH: 'DB',
      DASH: 'AUTH',
      ANALYTICS: 'DB',
      REPORT: 'ANALYTICS',
    });
  });

  it('differs from BFS on a diamond: D and E are reached through B before C is tried', () => {
    const result = dfs(diamond(), 'A');
    expect(result.order).toEqual(['A', 'B', 'D', 'E', 'C']);
    expect(result.postOrder).toEqual(['E', 'D', 'B', 'C', 'A']);
    expect(result.parents.get('D')).toBe('B');
  });

  it('only visits what is downstream of the start vertex', () => {
    expect(dfs(specGraph(), 'ANALYTICS').order).toEqual(['ANALYTICS', 'REPORT']);
    expect(dfs(specGraph(), 'DASH').order).toEqual(['DASH']);
  });

  it('handles a single-vertex graph', () => {
    const result = dfs(graphOf(['A'], []), 'A');
    expect(result.order).toEqual(['A']);
    expect(result.postOrder).toEqual(['A']);
    expect(result.parents.get('A')).toBeNull();
  });

  it('walks a linear chain and finishes it back to front', () => {
    const graph = graphOf(
      ['A', 'B', 'C', 'D'],
      [
        ['A', 'B'],
        ['B', 'C'],
        ['C', 'D'],
      ],
    );
    const result = dfs(graph, 'A');
    expect(result.order).toEqual(['A', 'B', 'C', 'D']);
    expect(result.postOrder).toEqual(['D', 'C', 'B', 'A']);
  });

  it('terminates on a cycle and visits each vertex once', () => {
    const result = dfs(cycle3(), 'A');
    expect(result.order).toEqual(['A', 'B', 'C']);
    expect(result.postOrder).toEqual(['C', 'B', 'A']);
    expect(dfs(cycle3(), 'C').order).toEqual(['C', 'A', 'B']);
  });

  it('terminates on a self-loop', () => {
    const graph = graphOf(
      ['A', 'B'],
      [
        ['A', 'A'],
        ['A', 'B'],
      ],
    );
    const result = dfs(graph, 'A');
    expect(result.order).toEqual(['A', 'B']);
    expect(result.postOrder).toEqual(['B', 'A']);
  });

  it('does not cross into a disconnected part of the graph', () => {
    expect(dfs(disconnected(), 'X').order).toEqual(['X', 'Y']);
  });

  it('throws for an unknown start vertex, including on an empty graph', () => {
    expectVertexNotFound(() => dfs(specGraph(), 'MISSING'));
    expectVertexNotFound(() => dfs(new Graph(), 'A'));
  });

  it('on a DAG, finishes every vertex after all of its dependents', () => {
    const graph = diamond();
    const finishedAt = new Map(dfs(graph, 'A').postOrder.map((id, index) => [id, index]));
    for (const { from, to } of graph.edges()) {
      expect(finishedAt.get(to)!).toBeLessThan(finishedAt.get(from)!);
    }
  });

  it('does not modify the graph', () => {
    const graph = specGraph();
    const before = graph.toData();
    dfs(graph, 'DB');
    expect(graph.toData()).toEqual(before);
  });
});

describe('bfsAll / dfsAll - whole-graph traversal', () => {
  it('return empty results for an empty graph', () => {
    const breadth = bfsAll(new Graph());
    expect(breadth.order).toEqual([]);
    expect(breadth.roots).toEqual([]);
    const depth = dfsAll(new Graph());
    expect(depth.order).toEqual([]);
    expect(depth.postOrder).toEqual([]);
    expect(depth.roots).toEqual([]);
  });

  it('cover every part of a disconnected graph', () => {
    const breadth = bfsAll(disconnected());
    expect(breadth.order).toEqual(['A', 'B', 'X', 'Y', 'ALONE']);
    expect(breadth.roots).toEqual(['A', 'X', 'ALONE']);
    expect(Object.fromEntries(breadth.levels)).toEqual({ A: 0, B: 1, X: 0, Y: 1, ALONE: 0 });

    const depth = dfsAll(disconnected());
    expect(depth.order).toEqual(['A', 'B', 'X', 'Y', 'ALONE']);
    expect(depth.postOrder).toEqual(['B', 'A', 'Y', 'X', 'ALONE']);
    expect(depth.roots).toEqual(['A', 'X', 'ALONE']);
  });

  it('treat multiple independent tasks as one root each', () => {
    const graph = graphOf(['T1', 'T2', 'T3'], []);
    expect(bfsAll(graph).roots).toEqual(['T1', 'T2', 'T3']);
    expect(dfsAll(graph).order).toEqual(['T1', 'T2', 'T3']);
  });

  it('start a new sweep for a vertex that earlier sweeps could not reach', () => {
    // B is listed first, but the only edge is A -> B, so A is not reachable from B.
    const graph = graphOf(['B', 'A'], [['A', 'B']]);
    expect(bfsAll(graph).roots).toEqual(['B', 'A']);
    expect(bfsAll(graph).order).toEqual(['B', 'A']);
    expect(dfsAll(graph).roots).toEqual(['B', 'A']);
    expect(dfsAll(graph).postOrder).toEqual(['B', 'A']);
  });

  it('visit every vertex exactly once with several separate cycles', () => {
    const graph = graphOf(
      ['A', 'B', 'C', 'P', 'Q', 'LOOP'],
      [
        ['A', 'B'],
        ['B', 'C'],
        ['C', 'A'],
        ['P', 'Q'],
        ['Q', 'P'],
        ['LOOP', 'LOOP'],
      ],
    );
    for (const order of [bfsAll(graph).order, dfsAll(graph).order, dfsAll(graph).postOrder]) {
      expect([...order].sort()).toEqual(['A', 'B', 'C', 'LOOP', 'P', 'Q']);
    }
    expect(dfsAll(graph).roots).toEqual(['A', 'P', 'LOOP']);
  });

  it('on a DAG, the reversed DFS post-order respects every dependency', () => {
    const graph = specGraph();
    const reversedPost = [...dfsAll(graph).postOrder].reverse();
    const position = new Map(reversedPost.map((id, index) => [id, index]));
    for (const { from, to } of graph.edges()) {
      expect(position.get(from)!).toBeLessThan(position.get(to)!);
    }
  });
});

describe('isReachable', () => {
  it('follows edge direction', () => {
    const graph = specGraph();
    expect(isReachable(graph, 'DB', 'REPORT')).toBe(true);
    expect(isReachable(graph, 'REPORT', 'DB')).toBe(false);
    expect(isReachable(graph, 'AUTH', 'REPORT')).toBe(false);
    expect(isReachable(graph, 'AUTH', 'DASH')).toBe(true);
  });

  it('treats a vertex as reachable from itself', () => {
    expect(isReachable(specGraph(), 'DASH', 'DASH')).toBe(true);
  });

  it('works across a cycle and not across disconnected parts', () => {
    expect(isReachable(cycle3(), 'C', 'B')).toBe(true);
    expect(isReachable(disconnected(), 'A', 'Y')).toBe(false);
  });

  it('throws when either vertex is unknown', () => {
    expectVertexNotFound(() => isReachable(specGraph(), 'MISSING', 'DB'));
    expectVertexNotFound(() => isReachable(specGraph(), 'DB', 'MISSING'));
  });
});

describe('traversal - checked against independent reference implementations', () => {
  /** Deterministic pseudo-random graph that may contain cycles and self-loops. */
  function randomGraph(vertexTotal: number, edgeTotal: number, seed: number): Graph {
    let state = seed;
    const next = (bound: number) => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return state % bound;
    };
    const graph = new Graph();
    for (let i = 0; i < vertexTotal; i++) graph.addVertex(`V${i}`, 1);
    let added = 0;
    let attempts = 0;
    while (added < edgeTotal && attempts < edgeTotal * 20) {
      attempts += 1;
      const from = `V${next(vertexTotal)}`;
      const to = `V${next(vertexTotal)}`;
      if (!graph.hasEdge(from, to)) {
        graph.addEdge(from, to);
        added += 1;
      }
    }
    return graph;
  }

  /** Textbook recursive DFS (fine for the small graphs used here). */
  function recursiveDfs(graph: Graph, start: VertexId) {
    const order: VertexId[] = [];
    const postOrder: VertexId[] = [];
    const seen = new Set<VertexId>();
    const visit = (vertex: VertexId) => {
      seen.add(vertex);
      order.push(vertex);
      for (const neighbour of graph.getNeighbours(vertex)) {
        if (!seen.has(neighbour)) visit(neighbour);
      }
      postOrder.push(vertex);
    };
    visit(start);
    return { order, postOrder };
  }

  /** Shortest edge-count distances by repeated relaxation (Bellman-Ford style). */
  function distancesByRelaxation(graph: Graph, start: VertexId): Map<VertexId, number> {
    const distance = new Map<VertexId, number>([[start, 0]]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const { from, to } of graph.edges()) {
        const base = distance.get(from);
        if (base !== undefined && base + 1 < (distance.get(to) ?? Infinity)) {
          distance.set(to, base + 1);
          changed = true;
        }
      }
    }
    return distance;
  }

  const cases = [
    { vertexTotal: 12, edgeTotal: 18, seed: 1 },
    { vertexTotal: 40, edgeTotal: 60, seed: 2 },
    { vertexTotal: 40, edgeTotal: 200, seed: 3 },
    { vertexTotal: 150, edgeTotal: 300, seed: 4 },
    { vertexTotal: 150, edgeTotal: 90, seed: 5 },
  ];

  it.each(cases)(
    'iterative DFS equals recursive DFS ($vertexTotal vertices, $edgeTotal edges)',
    ({ vertexTotal, edgeTotal, seed }) => {
      const graph = randomGraph(vertexTotal, edgeTotal, seed);
      for (const start of ['V0', `V${vertexTotal - 1}`, `V${Math.floor(vertexTotal / 2)}`]) {
        const expected = recursiveDfs(graph, start);
        const actual = dfs(graph, start);
        expect(actual.order).toEqual(expected.order);
        expect(actual.postOrder).toEqual(expected.postOrder);
      }
    },
  );

  it.each(cases)(
    'BFS levels are true shortest distances ($vertexTotal vertices, $edgeTotal edges)',
    ({ vertexTotal, edgeTotal, seed }) => {
      const graph = randomGraph(vertexTotal, edgeTotal, seed);
      for (const start of ['V0', `V${vertexTotal - 1}`]) {
        const result = bfs(graph, start);
        expect(result.levels).toEqual(distancesByRelaxation(graph, start));
        // Visit order never goes back to a nearer level.
        const visitLevels = result.order.map((id) => result.levels.get(id)!);
        expect(visitLevels).toEqual([...visitLevels].sort((a, b) => a - b));
        // Every parent link is a real edge one level closer to the start.
        for (const [vertex, parent] of result.parents) {
          if (parent === null) continue;
          expect(graph.hasEdge(parent, vertex)).toBe(true);
          expect(result.levels.get(parent)).toBe(result.levels.get(vertex)! - 1);
        }
      }
    },
  );

  it.each(cases)(
    'BFS, DFS and isReachable agree on what is reachable ($vertexTotal vertices, $edgeTotal edges)',
    ({ vertexTotal, edgeTotal, seed }) => {
      const graph = randomGraph(vertexTotal, edgeTotal, seed);
      const reached = new Set(bfs(graph, 'V0').order);
      expect(new Set(dfs(graph, 'V0').order)).toEqual(reached);
      for (const vertex of graph.vertices()) {
        expect(isReachable(graph, 'V0', vertex)).toBe(reached.has(vertex));
      }
      // Whole-graph traversals visit every vertex exactly once.
      expect([...bfsAll(graph).order].sort()).toEqual(graph.vertices().sort());
      expect([...dfsAll(graph).order].sort()).toEqual(graph.vertices().sort());
      expect([...dfsAll(graph).postOrder].sort()).toEqual(graph.vertices().sort());
    },
  );
});

describe('traversal - very large graphs', () => {
  const vertexTotal = 25_000;

  it('DFS handles a 25,000-vertex chain without overflowing the call stack', () => {
    const graph = new Graph();
    for (let i = 0; i < vertexTotal; i++) graph.addVertex(`N${i}`, 1);
    for (let i = 0; i + 1 < vertexTotal; i++) graph.addEdge(`N${i}`, `N${i + 1}`);

    const result = dfs(graph, 'N0');
    expect(result.order).toHaveLength(vertexTotal);
    expect(result.order[vertexTotal - 1]).toBe(`N${vertexTotal - 1}`);
    expect(result.postOrder[0]).toBe(`N${vertexTotal - 1}`);
    expect(result.postOrder[vertexTotal - 1]).toBe('N0');
  });

  it('BFS handles a 25,000-vertex chain and reports the full depth', () => {
    const graph = new Graph();
    for (let i = 0; i < vertexTotal; i++) graph.addVertex(`N${i}`, 1);
    for (let i = 0; i + 1 < vertexTotal; i++) graph.addEdge(`N${i}`, `N${i + 1}`);

    const result = bfs(graph, 'N0');
    expect(result.order).toHaveLength(vertexTotal);
    expect(result.levels.get(`N${vertexTotal - 1}`)).toBe(vertexTotal - 1);
    expect(isReachable(graph, 'N0', `N${vertexTotal - 1}`)).toBe(true);
    expect(isReachable(graph, `N${vertexTotal - 1}`, 'N0')).toBe(false);
  });

  it('both handle a 25,000-vertex graph with 75,000 edges', () => {
    const graph = new Graph();
    for (let i = 0; i < vertexTotal; i++) graph.addVertex(`N${i}`, 1);
    for (let i = 0; i < vertexTotal; i++) {
      for (const step of [1, 2, 3]) {
        if (i + step < vertexTotal) graph.addEdge(`N${i}`, `N${i + step}`);
      }
    }
    const breadth = bfsAll(graph);
    const depth = dfsAll(graph);
    expect(breadth.order).toHaveLength(vertexTotal);
    expect(depth.order).toHaveLength(vertexTotal);
    expect(depth.postOrder).toHaveLength(vertexTotal);
    expect(breadth.roots).toEqual(['N0']);
    expect(depth.roots).toEqual(['N0']);
    // Steps of up to 3 mean vertex i is ceil(i / 3) edges from N0.
    expect(breadth.levels.get('N24999')).toBe(8333);
  });
});
