import { Graph } from './graph/graph';
import type { VertexId } from './graph/types';

// Helpers shared by test files. Not exported from the package entry point.

/** Builds a graph from vertex ids and `[from, to]` pairs (all durations 1). */
export function graphOf(
  vertices: readonly VertexId[],
  edges: readonly (readonly [VertexId, VertexId])[],
): Graph {
  const graph = new Graph();
  for (const id of vertices) graph.addVertex(id, 1);
  for (const [from, to] of edges) graph.addEdge(from, to);
  return graph;
}

/**
 * Deterministic pseudo-random directed graph on vertices V0..V{n-1}.
 * `acyclic: true` only creates edges from a lower to a higher index;
 * otherwise the graph may contain cycles and self-loops.
 */
export function randomGraph(
  vertexTotal: number,
  edgeTotal: number,
  seed: number,
  options: { acyclic?: boolean } = {},
): Graph {
  let state = seed;
  const next = (bound: number) => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    // Use the high bits: the low bits of a linear congruential generator repeat quickly.
    return (state >>> 16) % bound;
  };
  const graph = new Graph();
  for (let i = 0; i < vertexTotal; i++) graph.addVertex(`V${i}`, 1);
  let added = 0;
  let attempts = 0;
  while (added < edgeTotal && attempts < edgeTotal * 20) {
    attempts += 1;
    let a = next(vertexTotal);
    let b = next(vertexTotal);
    if (options.acyclic) {
      if (a === b) continue;
      if (a > b) [a, b] = [b, a];
    }
    if (!graph.hasEdge(`V${a}`, `V${b}`)) {
      graph.addEdge(`V${a}`, `V${b}`);
      added += 1;
    }
  }
  return graph;
}

/** A single chain N0 -> N1 -> ... -> N{n-1}. */
export function chainGraph(vertexTotal: number): Graph {
  const graph = new Graph();
  for (let i = 0; i < vertexTotal; i++) graph.addVertex(`N${i}`, 1);
  for (let i = 0; i + 1 < vertexTotal; i++) graph.addEdge(`N${i}`, `N${i + 1}`);
  return graph;
}

/** N0..N{n-1} where each vertex points to the next three: about 3n edges, acyclic. */
export function bandGraph(vertexTotal: number): Graph {
  const graph = new Graph();
  for (let i = 0; i < vertexTotal; i++) graph.addVertex(`N${i}`, 1);
  for (let i = 0; i < vertexTotal; i++) {
    for (const step of [1, 2, 3]) {
      if (i + step < vertexTotal) graph.addEdge(`N${i}`, `N${i + step}`);
    }
  }
  return graph;
}
