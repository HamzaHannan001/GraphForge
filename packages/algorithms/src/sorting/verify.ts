import type { Graph } from '../graph/graph';
import type { VertexId } from '../graph/types';

/**
 * Checks whether `order` is a valid topological order of `graph`:
 * it contains every vertex exactly once, and for every edge A -> B,
 * A appears before B.
 *
 * Used to verify the output of the sorting algorithms independently of how
 * they work (tests and benchmark correctness checks).
 *
 * Time: O(V + E). Auxiliary space: O(V).
 */
export function isValidTopologicalOrder(graph: Graph, order: readonly VertexId[]): boolean {
  if (order.length !== graph.vertexCount) {
    return false;
  }
  const position = new Map<VertexId, number>();
  for (let index = 0; index < order.length; index++) {
    const vertex = order[index]!;
    if (!graph.hasVertex(vertex) || position.has(vertex)) {
      return false;
    }
    position.set(vertex, index);
  }
  for (const vertex of order) {
    const from = position.get(vertex)!;
    for (const dependent of graph.getNeighbours(vertex)) {
      if (from >= position.get(dependent)!) {
        return false;
      }
    }
  }
  return true;
}
