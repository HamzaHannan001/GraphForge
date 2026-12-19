import type { Graph } from '../graph/graph';
import type { VertexId } from '../graph/types';
import { Queue } from '../traversal/queue';
import type { TopologicalSortResult } from './types';

export interface KahnResult extends TopologicalSortResult {
  /**
   * Vertices that could not be ordered. Empty when the graph is acyclic.
   * When the graph has a cycle these are the vertices that lie on a cycle or
   * downstream of one: none of them can ever start, because each is still
   * waiting for at least one prerequisite.
   *
   * With `hasCycle: true`, `order` holds the vertices that *could* be
   * processed before the algorithm got stuck (a valid order for that part).
   */
  readonly unprocessed: VertexId[];
}

/**
 * Topological sorting with Kahn's algorithm.
 *
 * Idea: a task with no unfinished prerequisites can run now. Run it, and that
 * may free the tasks that were waiting for it. Repeat.
 *
 * Steps:
 *  1. Compute the in-degree (number of prerequisites) of every vertex.
 *  2. Put every vertex with in-degree 0 into a queue.
 *  3. Remove a vertex from the queue and append it to the order.
 *  4. For each of its dependents, reduce the in-degree by one; a dependent
 *     whose in-degree reaches 0 has all prerequisites done and is queued.
 *  5. Repeat from 3 until the queue is empty.
 *  6. If some vertices were never processed, the graph contains a cycle:
 *     the vertices on a cycle wait for each other, so their in-degree can
 *     never reach 0.
 *
 * The result is deterministic: ties are broken by vertex insertion order
 * (initial queue) and neighbour insertion order (newly freed vertices).
 *
 * Time: O(V + E) - computing in-degrees reads every edge once; afterwards each
 *       vertex is queued at most once and each edge is relaxed at most once.
 * Auxiliary space: O(V) - the in-degree map and the queue.
 */
export function topologicalSortKahn(graph: Graph): KahnResult {
  const vertices = graph.vertices();

  // Step 1: in-degree of every vertex.
  const inDegree = new Map<VertexId, number>();
  for (const vertex of vertices) {
    inDegree.set(vertex, 0);
  }
  for (const vertex of vertices) {
    for (const dependent of graph.getNeighbours(vertex)) {
      inDegree.set(dependent, inDegree.get(dependent)! + 1);
    }
  }

  // Step 2: everything that has no prerequisites is ready.
  const ready = new Queue<VertexId>();
  for (const vertex of vertices) {
    if (inDegree.get(vertex) === 0) {
      ready.enqueue(vertex);
    }
  }

  // Steps 3-5.
  const order: VertexId[] = [];
  while (!ready.isEmpty()) {
    const vertex = ready.dequeue()!;
    order.push(vertex);
    for (const dependent of graph.getNeighbours(vertex)) {
      const remaining = inDegree.get(dependent)! - 1;
      inDegree.set(dependent, remaining);
      if (remaining === 0) {
        ready.enqueue(dependent);
      }
    }
  }

  // Step 6.
  const hasCycle = order.length !== vertices.length;
  const unprocessed = hasCycle ? vertices.filter((vertex) => inDegree.get(vertex)! > 0) : [];
  return { hasCycle, order, unprocessed };
}
