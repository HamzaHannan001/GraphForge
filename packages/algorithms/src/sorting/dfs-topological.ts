import type { Graph } from '../graph/graph';
import type { VertexId } from '../graph/types';
import type { TopologicalSortResult } from './types';

const IN_PROGRESS = 1;
const DONE = 2;

interface Frame {
  readonly vertex: VertexId;
  readonly neighbours: readonly VertexId[];
  next: number;
}

/**
 * Topological sorting by depth-first search (reverse post-order).
 *
 * Idea: DFS finishes a vertex only after everything that depends on it has
 * been finished. So in finishing order every task appears *after* all of its
 * dependents; reversing that list puts every task *before* its dependents,
 * which is exactly a topological order.
 *
 * Cycles are detected with three states. A vertex is IN_PROGRESS while it is
 * on the current DFS path. Meeting an IN_PROGRESS vertex again means the path
 * has looped back onto itself, i.e. the graph has a cycle and no order exists.
 * In that case `order` is returned empty (use cycle detection to get the
 * cycle, or Kahn's algorithm to get the orderable part).
 *
 * Iterative with an explicit stack, so deep dependency chains cannot overflow
 * the call stack.
 *
 * This produces a valid order that generally differs from Kahn's: any graph
 * with independent tasks has many valid topological orders.
 *
 * Time: O(V + E) - every vertex is pushed once, every edge examined once, plus
 *       O(V) to reverse the result.
 * Auxiliary space: O(V) for the state map and result; the explicit stack is
 *       O(V + E) in the worst case (it holds the neighbour lists of the
 *       vertices on the current path).
 */
export function topologicalSortDfs(graph: Graph): TopologicalSortResult {
  const state = new Map<VertexId, typeof IN_PROGRESS | typeof DONE>();
  const postOrder: VertexId[] = [];
  const stack: Frame[] = [];

  const discover = (vertex: VertexId): void => {
    state.set(vertex, IN_PROGRESS);
    stack.push({ vertex, neighbours: graph.getNeighbours(vertex), next: 0 });
  };

  for (const root of graph.vertices()) {
    if (state.has(root)) continue;
    discover(root);

    while (stack.length > 0) {
      const frame = stack[stack.length - 1]!;
      if (frame.next < frame.neighbours.length) {
        const neighbour = frame.neighbours[frame.next]!;
        frame.next += 1;
        const neighbourState = state.get(neighbour);
        if (neighbourState === undefined) {
          discover(neighbour);
        } else if (neighbourState === IN_PROGRESS) {
          return { hasCycle: true, order: [] };
        }
        // DONE: already finished through another path - nothing to do.
      } else {
        state.set(frame.vertex, DONE);
        postOrder.push(frame.vertex);
        stack.pop();
      }
    }
  }

  return { hasCycle: false, order: postOrder.reverse() };
}
