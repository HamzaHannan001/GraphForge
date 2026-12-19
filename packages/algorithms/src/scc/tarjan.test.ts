import { describe, expect, it } from 'vitest';
import { detectCycle } from '../cycle-detection/detect-cycle';
import { Graph } from '../graph/graph';
import type { VertexId } from '../graph/types';
import { topologicalSortKahn } from '../sorting/kahn';
import { bandGraph, chainGraph, graphOf, randomGraph } from '../test-utils';
import { bfs } from '../traversal/bfs';
import { tarjanScc, type SccResult } from './tarjan';

/** Components as a canonical, order-independent value: sorted members, sorted list. */
function canonical(components: readonly (readonly VertexId[])[]): string[] {
  return components.map((component) => [...component].sort().join(',')).sort();
}

/**
 * Independent oracle straight from the definition: u and v are in the same
 * component iff u reaches v and v reaches u. O(V * (V + E)) - small graphs only.
 */
function sccByMutualReachability(graph: Graph): VertexId[][] {
  const reach = new Map<VertexId, Set<VertexId>>();
  for (const vertex of graph.vertices()) {
    reach.set(vertex, new Set(bfs(graph, vertex).order));
  }
  const assigned = new Set<VertexId>();
  const components: VertexId[][] = [];
  for (const u of graph.vertices()) {
    if (assigned.has(u)) continue;
    const component = graph.vertices().filter((v) => reach.get(u)!.has(v) && reach.get(v)!.has(u));
    for (const member of component) assigned.add(member);
    components.push(component);
  }
  return components;
}

/** Structural invariants that must hold for any graph. */
function expectConsistent(graph: Graph, result: SccResult): void {
  // Partition: every vertex in exactly one component.
  const all = result.components.flat();
  expect(all).toHaveLength(graph.vertexCount);
  expect(new Set(all).size).toBe(graph.vertexCount);
  // componentOf agrees with components.
  result.components.forEach((component, index) => {
    for (const vertex of component) expect(result.componentOf.get(vertex)).toBe(index);
  });
  // Reverse topological order of the component graph.
  for (const { from, to } of graph.edges()) {
    expect(result.componentOf.get(to)!).toBeLessThanOrEqual(result.componentOf.get(from)!);
  }
  // cyclicComponents are exactly the components with > 1 vertex or a self-loop.
  const expectedCyclic = result.components.filter(
    (component) => component.length > 1 || graph.hasEdge(component[0]!, component[0]!),
  );
  expect(result.cyclicComponents).toEqual(expectedCyclic);
}

describe('tarjanScc - acyclic graphs', () => {
  it('returns nothing for an empty graph', () => {
    const result = tarjanScc(new Graph());
    expect(result.components).toEqual([]);
    expect(result.cyclicComponents).toEqual([]);
    expect(result.componentOf.size).toBe(0);
  });

  it('puts a single vertex in its own component', () => {
    const result = tarjanScc(graphOf(['A'], []));
    expect(result.components).toEqual([['A']]);
    expect(result.cyclicComponents).toEqual([]);
  });

  it('gives every vertex of a DAG its own component, dependents first', () => {
    const graph = graphOf(
      ['DB', 'AUTH', 'DASH', 'ANALYTICS', 'REPORT'],
      [
        ['DB', 'AUTH'],
        ['DB', 'ANALYTICS'],
        ['AUTH', 'DASH'],
        ['ANALYTICS', 'REPORT'],
      ],
    );
    const result = tarjanScc(graph);
    expect(result.components).toEqual([['DASH'], ['AUTH'], ['REPORT'], ['ANALYTICS'], ['DB']]);
    expect(result.cyclicComponents).toEqual([]);
    expectConsistent(graph, result);
  });

  it('handles independent tasks, a chain and a disconnected graph', () => {
    expect(tarjanScc(graphOf(['T1', 'T2', 'T3'], [])).components).toEqual([['T1'], ['T2'], ['T3']]);
    expect(tarjanScc(chainGraph(4)).components).toEqual([['N3'], ['N2'], ['N1'], ['N0']]);
    const disconnected = graphOf(
      ['A', 'B', 'X', 'Y', 'ALONE'],
      [
        ['A', 'B'],
        ['X', 'Y'],
      ],
    );
    const result = tarjanScc(disconnected);
    expect(result.components).toHaveLength(5);
    expect(result.cyclicComponents).toEqual([]);
    expectConsistent(disconnected, result);
  });

  it('does not merge the branches of a diamond', () => {
    const graph = graphOf(
      ['A', 'B', 'C', 'D'],
      [
        ['A', 'B'],
        ['A', 'C'],
        ['B', 'D'],
        ['C', 'D'],
      ],
    );
    const result = tarjanScc(graph);
    expect(result.components).toHaveLength(4);
    expect(result.cyclicComponents).toEqual([]);
  });
});

describe('tarjanScc - cyclic graphs', () => {
  it('finds a simple cycle as one component', () => {
    const graph = graphOf(
      ['A', 'B', 'C'],
      [
        ['A', 'B'],
        ['B', 'C'],
        ['C', 'A'],
      ],
    );
    const result = tarjanScc(graph);
    expect(result.components).toEqual([['A', 'B', 'C']]);
    expect(result.cyclicComponents).toEqual([['A', 'B', 'C']]);
  });

  it('treats a self-loop as a cyclic component of one vertex', () => {
    const graph = graphOf(['A', 'B'], [['A', 'A']]);
    const result = tarjanScc(graph);
    expect(result.components).toEqual([['A'], ['B']]);
    expect(result.cyclicComponents).toEqual([['A']]);
  });

  it('keeps two cycles separate when they are joined by a one-way edge', () => {
    // A <-> B  ->  C <-> D
    const graph = graphOf(
      ['A', 'B', 'C', 'D'],
      [
        ['A', 'B'],
        ['B', 'A'],
        ['B', 'C'],
        ['C', 'D'],
        ['D', 'C'],
      ],
    );
    const result = tarjanScc(graph);
    expect(result.components).toEqual([
      ['C', 'D'],
      ['A', 'B'],
    ]);
    expect(result.cyclicComponents).toEqual([
      ['C', 'D'],
      ['A', 'B'],
    ]);
    expectConsistent(graph, result);
  });

  it('merges two cycles that share a vertex into one component', () => {
    // A <-> B and A <-> C overlap at A.
    const graph = graphOf(
      ['A', 'B', 'C'],
      [
        ['A', 'B'],
        ['B', 'A'],
        ['A', 'C'],
        ['C', 'A'],
      ],
    );
    expect(tarjanScc(graph).components).toEqual([['A', 'B', 'C']]);
  });

  it('merges nested cycles into one component', () => {
    // Outer cycle A -> B -> C -> D -> A with inner shortcut C -> B.
    const graph = graphOf(
      ['A', 'B', 'C', 'D'],
      [
        ['A', 'B'],
        ['B', 'C'],
        ['C', 'D'],
        ['D', 'A'],
        ['C', 'B'],
      ],
    );
    expect(canonical(tarjanScc(graph).components)).toEqual(['A,B,C,D']);
  });

  it('separates the cycle from what leads into it and what follows it', () => {
    //  IN -> A -> B -> C -> OUT, with C -> A.
    const graph = graphOf(
      ['IN', 'A', 'B', 'C', 'OUT'],
      [
        ['IN', 'A'],
        ['A', 'B'],
        ['B', 'C'],
        ['C', 'A'],
        ['C', 'OUT'],
      ],
    );
    const result = tarjanScc(graph);
    expect(result.components).toEqual([['OUT'], ['A', 'B', 'C'], ['IN']]);
    expect(result.cyclicComponents).toEqual([['A', 'B', 'C']]);
    expectConsistent(graph, result);
  });

  it('ignores an edge into an already finished component', () => {
    // X <-> Y is completed first; Z -> X must not pull Z into it.
    const graph = graphOf(
      ['X', 'Y', 'Z'],
      [
        ['X', 'Y'],
        ['Y', 'X'],
        ['Z', 'X'],
      ],
    );
    expect(tarjanScc(graph).components).toEqual([['X', 'Y'], ['Z']]);
  });

  it('finds several separate cyclic components plus acyclic vertices', () => {
    const graph = graphOf(
      ['A', 'B', 'C', 'P', 'Q', 'LOOP', 'FREE'],
      [
        ['A', 'B'],
        ['B', 'C'],
        ['C', 'A'],
        ['P', 'Q'],
        ['Q', 'P'],
        ['LOOP', 'LOOP'],
      ],
    );
    const result = tarjanScc(graph);
    expect(canonical(result.components)).toEqual(['A,B,C', 'FREE', 'LOOP', 'P,Q']);
    expect(canonical(result.cyclicComponents)).toEqual(['A,B,C', 'LOOP', 'P,Q']);
    expectConsistent(graph, result);
  });

  it('solves the classic eight-vertex textbook example', () => {
    const graph = graphOf(
      ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'],
      [
        ['a', 'b'],
        ['b', 'c'],
        ['b', 'e'],
        ['b', 'f'],
        ['c', 'd'],
        ['c', 'g'],
        ['d', 'c'],
        ['d', 'h'],
        ['e', 'a'],
        ['e', 'f'],
        ['f', 'g'],
        ['g', 'f'],
        ['h', 'd'],
        ['h', 'g'],
      ],
    );
    const result = tarjanScc(graph);
    // Known answer: {a, b, e}, {c, d, h}, {f, g}.
    expect(canonical(result.components)).toEqual(['a,b,e', 'c,d,h', 'f,g']);
    expectConsistent(graph, result);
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
    tarjanScc(graph);
    expect(graph.toData()).toEqual(before);
  });
});

describe('tarjanScc - checked against the definition and other algorithms', () => {
  const cases = [
    { vertexTotal: 6, edgeTotal: 8, seed: 21 },
    { vertexTotal: 12, edgeTotal: 10, seed: 22 },
    { vertexTotal: 12, edgeTotal: 20, seed: 23 },
    { vertexTotal: 12, edgeTotal: 40, seed: 24 },
    { vertexTotal: 40, edgeTotal: 30, seed: 25 },
    { vertexTotal: 40, edgeTotal: 55, seed: 26 },
    { vertexTotal: 40, edgeTotal: 90, seed: 27 },
    { vertexTotal: 90, edgeTotal: 80, seed: 28 },
    { vertexTotal: 90, edgeTotal: 130, seed: 29 },
    { vertexTotal: 90, edgeTotal: 260, seed: 30 },
  ];

  it.each(cases)(
    'matches mutual reachability ($vertexTotal vertices, $edgeTotal edges, seed $seed)',
    ({ vertexTotal, edgeTotal, seed }) => {
      const graph = randomGraph(vertexTotal, edgeTotal, seed);
      const result = tarjanScc(graph);
      expect(canonical(result.components)).toEqual(canonical(sccByMutualReachability(graph)));
      expectConsistent(graph, result);
    },
  );

  it.each(cases)(
    'agrees with cycle detection and Kahn ($vertexTotal vertices, $edgeTotal edges, seed $seed)',
    ({ vertexTotal, edgeTotal, seed }) => {
      const graph = randomGraph(vertexTotal, edgeTotal, seed);
      const result = tarjanScc(graph);
      const cycle = detectCycle(graph);
      expect(result.cyclicComponents.length > 0).toBe(cycle.hasCycle);
      if (cycle.cycle !== null) {
        // The reported cycle lies entirely inside one cyclic component.
        const ids = new Set(cycle.cycle.map((vertex) => result.componentOf.get(vertex)));
        expect(ids.size).toBe(1);
      }
      // Everything in a cyclic component is blocked in Kahn's algorithm.
      const blocked = new Set(topologicalSortKahn(graph).unprocessed);
      for (const vertex of result.cyclicComponents.flat()) {
        expect(blocked.has(vertex)).toBe(true);
      }
    },
  );

  it('the generated cases cover acyclic graphs, small knots and large components', () => {
    const largest = cases.map(({ vertexTotal, edgeTotal, seed }) =>
      Math.max(
        ...tarjanScc(randomGraph(vertexTotal, edgeTotal, seed)).components.map((c) => c.length),
      ),
    );
    expect(largest.some((size) => size === 1)).toBe(true);
    expect(largest.some((size) => size >= 2 && size <= 5)).toBe(true);
    expect(largest.some((size) => size > 5)).toBe(true);
  });

  it.each([1, 2, 3])('gives only singleton components on a random DAG (seed %i)', (seed) => {
    const graph = randomGraph(150, 400, seed, { acyclic: true });
    const result = tarjanScc(graph);
    expect(result.components).toHaveLength(150);
    expect(result.cyclicComponents).toEqual([]);
    expectConsistent(graph, result);
  });
});

describe('tarjanScc - very large graphs', () => {
  it('handles a 25,000-vertex chain (25,000 components, deepest possible DFS)', () => {
    const result = tarjanScc(chainGraph(25_000));
    expect(result.components).toHaveLength(25_000);
    expect(result.components[0]).toEqual(['N24999']);
    expect(result.cyclicComponents).toEqual([]);
  });

  it('finds one 25,000-vertex component when the chain is closed', () => {
    const graph = chainGraph(25_000);
    graph.addEdge('N24999', 'N0');
    const result = tarjanScc(graph);
    expect(result.components).toHaveLength(1);
    expect(result.components[0]).toHaveLength(25_000);
    expect(result.components[0]![0]).toBe('N0');
    expect(result.cyclicComponents).toHaveLength(1);
  });

  it('finds a small knot inside a 25,000-vertex, 75,000-edge graph', () => {
    const graph = bandGraph(25_000);
    graph.addEdge('N20002', 'N20000');
    const result = tarjanScc(graph);
    expect(result.components).toHaveLength(25_000 - 2);
    expect(canonical(result.cyclicComponents)).toEqual(['N20000,N20001,N20002']);
  });
});
