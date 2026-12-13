import { describe, expect, it } from 'vitest';
import { GraphError, type GraphErrorCode } from './errors';
import { Graph } from './graph';

/** Asserts that `action` throws a GraphError with the given code. */
function expectGraphError(action: () => unknown, code: GraphErrorCode): void {
  let caught: unknown;
  try {
    action();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(GraphError);
  expect((caught as GraphError).code).toBe(code);
}

/** The example from the specification: DB -> AUTH -> DASH, DB -> ANALYTICS -> REPORT. */
function specGraph(): Graph {
  const graph = new Graph();
  graph.addVertex('DB', 5);
  graph.addVertex('AUTH', 8);
  graph.addVertex('DASH', 10);
  graph.addVertex('ANALYTICS', 12);
  graph.addVertex('REPORT', 6);
  graph.addEdge('DB', 'AUTH');
  graph.addEdge('DB', 'ANALYTICS');
  graph.addEdge('AUTH', 'DASH');
  graph.addEdge('ANALYTICS', 'REPORT');
  return graph;
}

describe('Graph - empty graph', () => {
  it('has no vertices or edges', () => {
    const graph = new Graph();
    expect(graph.vertexCount).toBe(0);
    expect(graph.edgeCount).toBe(0);
    expect(graph.vertices()).toEqual([]);
    expect(graph.edges()).toEqual([]);
    expect(graph.toData()).toEqual({ nodes: [], edges: [] });
  });

  it('answers existence queries with false instead of throwing', () => {
    const graph = new Graph();
    expect(graph.hasVertex('A')).toBe(false);
    expect(graph.hasEdge('A', 'B')).toBe(false);
  });

  it('reverses to another empty graph', () => {
    const reversed = new Graph().reverse();
    expect(reversed.vertexCount).toBe(0);
    expect(reversed.edgeCount).toBe(0);
  });
});

describe('Graph - vertices', () => {
  it('adds a single vertex with its duration', () => {
    const graph = new Graph();
    graph.addVertex('A', 7);
    expect(graph.hasVertex('A')).toBe(true);
    expect(graph.vertexCount).toBe(1);
    expect(graph.getDuration('A')).toBe(7);
    expect(graph.getNeighbours('A')).toEqual([]);
    expect(graph.outDegree('A')).toBe(0);
  });

  it('defaults the duration to 0 and accepts fractional durations', () => {
    const graph = new Graph();
    graph.addVertex('A');
    graph.addVertex('B', 2.5);
    expect(graph.getDuration('A')).toBe(0);
    expect(graph.getDuration('B')).toBe(2.5);
  });

  it('keeps vertices in insertion order', () => {
    const graph = new Graph();
    for (const id of ['C', 'A', 'B']) graph.addVertex(id);
    expect(graph.vertices()).toEqual(['C', 'A', 'B']);
  });

  it('rejects a duplicate vertex id and leaves the graph unchanged', () => {
    const graph = new Graph();
    graph.addVertex('A', 3);
    expectGraphError(() => graph.addVertex('A', 9), 'DUPLICATE_VERTEX');
    expect(graph.vertexCount).toBe(1);
    expect(graph.getDuration('A')).toBe(3);
  });

  it('rejects an empty vertex id', () => {
    expectGraphError(() => new Graph().addVertex(''), 'INVALID_VERTEX_ID');
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'rejects the invalid duration %s',
    (duration) => {
      const graph = new Graph();
      expectGraphError(() => graph.addVertex('A', duration), 'INVALID_DURATION');
      expect(graph.hasVertex('A')).toBe(false);
    },
  );

  it('updates a duration and validates the new value', () => {
    const graph = new Graph();
    graph.addVertex('A', 1);
    graph.setDuration('A', 4);
    expect(graph.getDuration('A')).toBe(4);
    expectGraphError(() => graph.setDuration('A', -2), 'INVALID_DURATION');
    expect(graph.getDuration('A')).toBe(4);
    expectGraphError(() => graph.setDuration('MISSING', 1), 'VERTEX_NOT_FOUND');
  });

  it('throws for queries about an unknown vertex', () => {
    const graph = new Graph();
    expectGraphError(() => graph.getNeighbours('X'), 'VERTEX_NOT_FOUND');
    expectGraphError(() => graph.outDegree('X'), 'VERTEX_NOT_FOUND');
    expectGraphError(() => graph.getDuration('X'), 'VERTEX_NOT_FOUND');
  });
});

describe('Graph - edges', () => {
  it('stores directed edges: A -> B does not imply B -> A', () => {
    const graph = new Graph();
    graph.addVertex('A');
    graph.addVertex('B');
    graph.addEdge('A', 'B');
    expect(graph.hasEdge('A', 'B')).toBe(true);
    expect(graph.hasEdge('B', 'A')).toBe(false);
    expect(graph.getNeighbours('A')).toEqual(['B']);
    expect(graph.getNeighbours('B')).toEqual([]);
    expect(graph.edgeCount).toBe(1);
  });

  it('returns neighbours in insertion order', () => {
    const graph = new Graph();
    for (const id of ['A', 'B', 'C', 'D']) graph.addVertex(id);
    graph.addEdge('A', 'D');
    graph.addEdge('A', 'B');
    graph.addEdge('A', 'C');
    expect(graph.getNeighbours('A')).toEqual(['D', 'B', 'C']);
    expect(graph.outDegree('A')).toBe(3);
  });

  it('returns a copy of the neighbours, so callers cannot corrupt the graph', () => {
    const graph = specGraph();
    const neighbours = graph.getNeighbours('DB');
    neighbours.push('REPORT');
    neighbours.length = 0;
    expect(graph.getNeighbours('DB')).toEqual(['AUTH', 'ANALYTICS']);
    expect(graph.edgeCount).toBe(4);
  });

  it('rejects a duplicate edge and keeps the edge count correct', () => {
    const graph = specGraph();
    expectGraphError(() => graph.addEdge('DB', 'AUTH'), 'DUPLICATE_EDGE');
    expect(graph.edgeCount).toBe(4);
    expect(graph.getNeighbours('DB')).toEqual(['AUTH', 'ANALYTICS']);
  });

  it('allows the opposite direction of an existing edge (it is a different edge)', () => {
    const graph = specGraph();
    graph.addEdge('AUTH', 'DB');
    expect(graph.hasEdge('AUTH', 'DB')).toBe(true);
    expect(graph.edgeCount).toBe(5);
  });

  it('rejects edges that reference unknown vertices', () => {
    const graph = specGraph();
    expectGraphError(() => graph.addEdge('MISSING', 'DB'), 'VERTEX_NOT_FOUND');
    expectGraphError(() => graph.addEdge('DB', 'MISSING'), 'VERTEX_NOT_FOUND');
    expect(graph.edgeCount).toBe(4);
  });

  it('represents a self-loop (reported later by cycle detection)', () => {
    const graph = new Graph();
    graph.addVertex('A');
    graph.addEdge('A', 'A');
    expect(graph.hasEdge('A', 'A')).toBe(true);
    expect(graph.getNeighbours('A')).toEqual(['A']);
    expect(graph.edgeCount).toBe(1);
  });

  it('removes an edge', () => {
    const graph = specGraph();
    graph.removeEdge('DB', 'AUTH');
    expect(graph.hasEdge('DB', 'AUTH')).toBe(false);
    expect(graph.getNeighbours('DB')).toEqual(['ANALYTICS']);
    expect(graph.edgeCount).toBe(3);
    expect(graph.vertexCount).toBe(5);
  });

  it('throws when removing an edge that does not exist', () => {
    const graph = specGraph();
    expectGraphError(() => graph.removeEdge('AUTH', 'DB'), 'EDGE_NOT_FOUND');
    expectGraphError(() => graph.removeEdge('MISSING', 'DB'), 'VERTEX_NOT_FOUND');
    expectGraphError(() => graph.removeEdge('DB', 'MISSING'), 'EDGE_NOT_FOUND');
    expect(graph.edgeCount).toBe(4);
  });

  it('can re-add an edge after removing it', () => {
    const graph = specGraph();
    graph.removeEdge('DB', 'AUTH');
    graph.addEdge('DB', 'AUTH');
    expect(graph.hasEdge('DB', 'AUTH')).toBe(true);
    expect(graph.edgeCount).toBe(4);
  });

  it('lists all edges grouped by source', () => {
    expect(specGraph().edges()).toEqual([
      { from: 'DB', to: 'AUTH' },
      { from: 'DB', to: 'ANALYTICS' },
      { from: 'AUTH', to: 'DASH' },
      { from: 'ANALYTICS', to: 'REPORT' },
    ]);
  });
});

describe('Graph - removeVertex', () => {
  it('removes the vertex with its outgoing and incoming edges', () => {
    const graph = specGraph();
    // AUTH has one incoming edge (DB -> AUTH) and one outgoing edge (AUTH -> DASH).
    graph.removeVertex('AUTH');
    expect(graph.hasVertex('AUTH')).toBe(false);
    expect(graph.vertexCount).toBe(4);
    expect(graph.edgeCount).toBe(2);
    expect(graph.getNeighbours('DB')).toEqual(['ANALYTICS']);
    expect(graph.hasEdge('DB', 'AUTH')).toBe(false);
    expect(graph.edges()).toEqual([
      { from: 'DB', to: 'ANALYTICS' },
      { from: 'ANALYTICS', to: 'REPORT' },
    ]);
    expectGraphError(() => graph.getDuration('AUTH'), 'VERTEX_NOT_FOUND');
  });

  it('counts a removed self-loop exactly once', () => {
    const graph = new Graph();
    graph.addVertex('A');
    graph.addVertex('B');
    graph.addEdge('A', 'A');
    graph.addEdge('A', 'B');
    graph.addEdge('B', 'A');
    graph.removeVertex('A');
    expect(graph.edgeCount).toBe(0);
    expect(graph.vertices()).toEqual(['B']);
    expect(graph.getNeighbours('B')).toEqual([]);
  });

  it('removes an isolated vertex without touching edges', () => {
    const graph = specGraph();
    graph.addVertex('LONELY');
    graph.removeVertex('LONELY');
    expect(graph.vertexCount).toBe(5);
    expect(graph.edgeCount).toBe(4);
  });

  it('throws for an unknown vertex', () => {
    expectGraphError(() => specGraph().removeVertex('MISSING'), 'VERTEX_NOT_FOUND');
  });

  it('allows the id to be reused afterwards with no leftover edges', () => {
    const graph = specGraph();
    graph.removeVertex('DB');
    graph.addVertex('DB', 1);
    expect(graph.getNeighbours('DB')).toEqual([]);
    expect(graph.getDuration('DB')).toBe(1);
    expect(graph.edgeCount).toBe(2);
  });

  it('can remove every vertex, ending with an empty graph', () => {
    const graph = specGraph();
    for (const id of graph.vertices()) graph.removeVertex(id);
    expect(graph.vertexCount).toBe(0);
    expect(graph.edgeCount).toBe(0);
  });
});

describe('Graph - reverse', () => {
  it('reverses every edge and keeps vertices and durations', () => {
    const reversed = specGraph().reverse();
    expect(reversed.vertices()).toEqual(['DB', 'AUTH', 'DASH', 'ANALYTICS', 'REPORT']);
    expect(reversed.getDuration('ANALYTICS')).toBe(12);
    expect(reversed.edgeCount).toBe(4);
    // In the reversed graph, neighbours are prerequisites.
    expect(reversed.getNeighbours('DASH')).toEqual(['AUTH']);
    expect(reversed.getNeighbours('AUTH')).toEqual(['DB']);
    expect(reversed.getNeighbours('REPORT')).toEqual(['ANALYTICS']);
    expect(reversed.getNeighbours('DB')).toEqual([]);
  });

  it('does not modify the original and is independent of it', () => {
    const graph = specGraph();
    const reversed = graph.reverse();
    reversed.removeVertex('DB');
    reversed.setDuration('AUTH', 99);
    expect(graph.vertexCount).toBe(5);
    expect(graph.edgeCount).toBe(4);
    expect(graph.getDuration('AUTH')).toBe(8);
    expect(graph.getNeighbours('DB')).toEqual(['AUTH', 'ANALYTICS']);
  });

  it('reversing twice gives back the same set of edges', () => {
    const graph = specGraph();
    const twice = graph.reverse().reverse();
    const key = (e: { from: string; to: string }) => `${e.from}>${e.to}`;
    expect(twice.edges().map(key).sort()).toEqual(graph.edges().map(key).sort());
    expect(twice.vertices()).toEqual(graph.vertices());
  });

  it('keeps a self-loop and handles disconnected vertices', () => {
    const graph = new Graph();
    graph.addVertex('A');
    graph.addVertex('ISOLATED');
    graph.addEdge('A', 'A');
    const reversed = graph.reverse();
    expect(reversed.hasEdge('A', 'A')).toBe(true);
    expect(reversed.getNeighbours('ISOLATED')).toEqual([]);
    expect(reversed.edgeCount).toBe(1);
  });
});

describe('Graph - shapes from the testing requirements', () => {
  it('handles a disconnected graph (two separate components)', () => {
    const graph = new Graph();
    for (const id of ['A', 'B', 'X', 'Y']) graph.addVertex(id);
    graph.addEdge('A', 'B');
    graph.addEdge('X', 'Y');
    expect(graph.vertexCount).toBe(4);
    expect(graph.edgeCount).toBe(2);
    expect(graph.hasEdge('B', 'X')).toBe(false);
  });

  it('handles multiple independent tasks (no edges at all)', () => {
    const graph = new Graph();
    for (let i = 0; i < 10; i++) graph.addVertex(`T${i}`, i);
    expect(graph.vertexCount).toBe(10);
    expect(graph.edgeCount).toBe(0);
    expect(graph.vertices().every((id) => graph.outDegree(id) === 0)).toBe(true);
  });

  it('handles a linear chain', () => {
    const graph = new Graph();
    const ids = ['A', 'B', 'C', 'D', 'E'];
    for (const id of ids) graph.addVertex(id);
    for (let i = 0; i + 1 < ids.length; i++) graph.addEdge(ids[i]!, ids[i + 1]!);
    expect(graph.edgeCount).toBe(4);
    expect(graph.getNeighbours('C')).toEqual(['D']);
    expect(graph.getNeighbours('E')).toEqual([]);
  });

  it('exports a plain-data snapshot of the specification example', () => {
    expect(specGraph().toData()).toEqual({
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
    });
  });

  it('handles a very large graph (25,000 vertices, 75,000 edges)', () => {
    const vertexTotal = 25_000;
    const graph = new Graph();
    for (let i = 0; i < vertexTotal; i++) graph.addVertex(`N${i}`, i % 10);
    // Three forward edges per vertex where they fit; deterministic, no duplicates.
    let expectedEdges = 0;
    for (let i = 0; i < vertexTotal; i++) {
      for (const step of [1, 2, 3]) {
        if (i + step < vertexTotal) {
          graph.addEdge(`N${i}`, `N${i + step}`);
          expectedEdges += 1;
        }
      }
    }
    expect(graph.vertexCount).toBe(vertexTotal);
    expect(graph.edgeCount).toBe(expectedEdges);
    expect(expectedEdges).toBe(74_994);
    expect(graph.getNeighbours('N100')).toEqual(['N101', 'N102', 'N103']);

    const reversed = graph.reverse();
    expect(reversed.edgeCount).toBe(expectedEdges);
    // Sources are visited in insertion order, so prerequisites come out ascending.
    expect(reversed.getNeighbours('N100')).toEqual(['N97', 'N98', 'N99']);

    // N100 has 3 outgoing and 3 incoming edges.
    graph.removeVertex('N100');
    expect(graph.vertexCount).toBe(vertexTotal - 1);
    expect(graph.edgeCount).toBe(expectedEdges - 6);
    expect(graph.getNeighbours('N99')).toEqual(['N101', 'N102']);
  });
});
