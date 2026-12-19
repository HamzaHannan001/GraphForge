import { describe, expect, it } from 'vitest';
import { Graph } from '../graph/graph';
import type { VertexId } from '../graph/types';
import { topologicalSortKahn } from '../sorting/kahn';
import { bandGraph, chainGraph, graphOf, randomGraph } from '../test-utils';
import { isReachable } from '../traversal/bfs';
import { detectCycle } from './detect-cycle';

/** Asserts that `cycle` is a genuine closed path in `graph` with no repeated inner vertex. */
function expectGenuineCycle(graph: Graph, cycle: VertexId[] | null): void {
  expect(cycle).not.toBeNull();
  const path = cycle!;
  expect(path.length).toBeGreaterThanOrEqual(2);
  expect(path[0]).toBe(path[path.length - 1]);
  for (let i = 0; i + 1 < path.length; i++) {
    expect(graph.hasEdge(path[i]!, path[i + 1]!)).toBe(true);
  }
  const inner = path.slice(0, -1);
  expect(new Set(inner).size).toBe(inner.length);
}

describe('detectCycle - acyclic graphs', () => {
  it('finds no cycle in an empty graph', () => {
    expect(detectCycle(new Graph())).toEqual({ hasCycle: false, cycle: null });
  });

  it('finds no cycle in a single vertex or in independent tasks', () => {
    expect(detectCycle(graphOf(['A'], [])).hasCycle).toBe(false);
    expect(detectCycle(graphOf(['T1', 'T2', 'T3'], [])).hasCycle).toBe(false);
  });

  it('finds no cycle in a linear chain', () => {
    expect(detectCycle(chainGraph(6))).toEqual({ hasCycle: false, cycle: null });
  });

  it('finds no cycle in the specification example', () => {
    const graph = graphOf(
      ['DB', 'AUTH', 'DASH', 'ANALYTICS', 'REPORT'],
      [
        ['DB', 'AUTH'],
        ['DB', 'ANALYTICS'],
        ['AUTH', 'DASH'],
        ['ANALYTICS', 'REPORT'],
      ],
    );
    expect(detectCycle(graph).hasCycle).toBe(false);
  });

  it('does not mistake a diamond (shared dependency) for a cycle', () => {
    const graph = graphOf(
      ['A', 'B', 'C', 'D'],
      [
        ['A', 'B'],
        ['A', 'C'],
        ['B', 'D'],
        ['C', 'D'],
      ],
    );
    expect(detectCycle(graph)).toEqual({ hasCycle: false, cycle: null });
  });

  it('does not mistake an edge into an earlier, finished DFS tree for a cycle', () => {
    // B is explored first and finished; A -> B then points at a DONE vertex.
    const graph = graphOf(['B', 'A'], [['A', 'B']]);
    expect(detectCycle(graph).hasCycle).toBe(false);
  });

  it('finds no cycle in a disconnected acyclic graph', () => {
    const graph = graphOf(
      ['A', 'B', 'X', 'Y', 'ALONE'],
      [
        ['A', 'B'],
        ['X', 'Y'],
      ],
    );
    expect(detectCycle(graph).hasCycle).toBe(false);
  });
});

describe('detectCycle - cyclic graphs', () => {
  it('reports the example from the specification: A -> B -> C -> A', () => {
    const graph = graphOf(
      ['A', 'B', 'C'],
      [
        ['A', 'B'],
        ['B', 'C'],
        ['C', 'A'],
      ],
    );
    expect(detectCycle(graph)).toEqual({ hasCycle: true, cycle: ['A', 'B', 'C', 'A'] });
  });

  it('reports a two-vertex cycle', () => {
    const graph = graphOf(
      ['A', 'B'],
      [
        ['A', 'B'],
        ['B', 'A'],
      ],
    );
    expect(detectCycle(graph).cycle).toEqual(['A', 'B', 'A']);
  });

  it('reports a self-loop', () => {
    const graph = graphOf(
      ['A', 'B'],
      [
        ['A', 'B'],
        ['B', 'B'],
      ],
    );
    expect(detectCycle(graph)).toEqual({ hasCycle: true, cycle: ['B', 'B'] });
  });

  it('reports only the cycle, not the path that leads into it', () => {
    // S -> A -> B -> C -> B: the cycle is B -> C -> B; S and A merely lead to it.
    const graph = graphOf(
      ['S', 'A', 'B', 'C'],
      [
        ['S', 'A'],
        ['A', 'B'],
        ['B', 'C'],
        ['C', 'B'],
      ],
    );
    expect(detectCycle(graph).cycle).toEqual(['B', 'C', 'B']);
  });

  it('excludes vertices that are only downstream of the cycle', () => {
    const graph = graphOf(
      ['X', 'A', 'B', 'C', 'D'],
      [
        ['X', 'A'],
        ['A', 'B'],
        ['B', 'C'],
        ['C', 'D'],
        ['C', 'A'],
      ],
    );
    expect(detectCycle(graph).cycle).toEqual(['A', 'B', 'C', 'A']);
  });

  it('finds a cycle that is not reachable from the first vertex', () => {
    const graph = graphOf(
      ['P', 'Q', 'A', 'B'],
      [
        ['P', 'Q'],
        ['A', 'B'],
        ['B', 'A'],
      ],
    );
    expect(detectCycle(graph).cycle).toEqual(['A', 'B', 'A']);
  });

  it('returns one genuine cycle when the graph has several', () => {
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
    const result = detectCycle(graph);
    expect(result.hasCycle).toBe(true);
    expect(result.cycle).toEqual(['A', 'B', 'C', 'A']);
  });

  it('finds a cycle reached only after a dead-end branch was fully explored', () => {
    // A's first branch (DEAD) finishes without a cycle; the second branch loops back to A.
    const graph = graphOf(
      ['A', 'DEAD', 'B', 'C'],
      [
        ['A', 'DEAD'],
        ['A', 'B'],
        ['B', 'C'],
        ['C', 'A'],
      ],
    );
    expect(detectCycle(graph).cycle).toEqual(['A', 'B', 'C', 'A']);
  });

  it('becomes acyclic again once the offending edge is removed', () => {
    const graph = graphOf(
      ['A', 'B', 'C'],
      [
        ['A', 'B'],
        ['B', 'C'],
        ['C', 'A'],
      ],
    );
    expect(detectCycle(graph).hasCycle).toBe(true);
    graph.removeEdge('C', 'A');
    expect(detectCycle(graph)).toEqual({ hasCycle: false, cycle: null });
  });

  it('does not modify the graph', () => {
    const graph = graphOf(
      ['A', 'B'],
      [
        ['A', 'B'],
        ['B', 'A'],
      ],
    );
    const before = graph.toData();
    detectCycle(graph);
    expect(graph.toData()).toEqual(before);
  });
});

describe('detectCycle - checked against independent methods', () => {
  const cases = [
    { vertexTotal: 8, edgeTotal: 6, seed: 11 },
    { vertexTotal: 8, edgeTotal: 10, seed: 12 },
    { vertexTotal: 30, edgeTotal: 20, seed: 13 },
    { vertexTotal: 30, edgeTotal: 28, seed: 14 },
    { vertexTotal: 30, edgeTotal: 45, seed: 15 },
    { vertexTotal: 120, edgeTotal: 70, seed: 16 },
    { vertexTotal: 120, edgeTotal: 110, seed: 17 },
    { vertexTotal: 120, edgeTotal: 240, seed: 18 },
    { vertexTotal: 300, edgeTotal: 280, seed: 19 },
  ];

  it.each(cases)(
    'agrees with reachability and with Kahn ($vertexTotal vertices, $edgeTotal edges, seed $seed)',
    ({ vertexTotal, edgeTotal, seed }) => {
      const graph = randomGraph(vertexTotal, edgeTotal, seed);
      const byReachability = graph.edges().some(({ from, to }) => isReachable(graph, to, from));
      const result = detectCycle(graph);
      expect(result.hasCycle).toBe(byReachability);
      expect(result.hasCycle).toBe(topologicalSortKahn(graph).hasCycle);
      if (result.hasCycle) {
        expectGenuineCycle(graph, result.cycle);
      } else {
        expect(result.cycle).toBeNull();
      }
    },
  );

  it.each([1, 2, 3, 4, 5])('finds no cycle in a random DAG (seed %i)', (seed) => {
    const graph = randomGraph(150, 400, seed, { acyclic: true });
    expect(detectCycle(graph)).toEqual({ hasCycle: false, cycle: null });
  });
});

describe('detectCycle - very large graphs', () => {
  it('finds no cycle in a 25,000-vertex chain or a 75,000-edge DAG', () => {
    expect(detectCycle(chainGraph(25_000)).hasCycle).toBe(false);
    expect(detectCycle(bandGraph(25_000)).hasCycle).toBe(false);
  });

  it('reports the full 25,000-vertex cycle when the chain is closed', () => {
    const graph = chainGraph(25_000);
    graph.addEdge('N24999', 'N0');
    const result = detectCycle(graph);
    expect(result.hasCycle).toBe(true);
    expect(result.cycle).toHaveLength(25_001);
    expect(result.cycle![0]).toBe('N0');
    expect(result.cycle![25_000]).toBe('N0');
    expectGenuineCycle(graph, result.cycle);
  });

  it('finds a small cycle hidden deep inside a large acyclic graph', () => {
    const graph = bandGraph(25_000);
    graph.addEdge('N20002', 'N20000');
    const result = detectCycle(graph);
    expect(result.hasCycle).toBe(true);
    expectGenuineCycle(graph, result.cycle);
  });
});
