import type { Graph } from '../graph/graph';
import type { VertexId } from '../graph/types';

export interface CycleDetectionResult {
  readonly hasCycle: boolean;
  /**
   * One example cycle as a closed path: the first and last entries are the
   * same vertex and every consecutive pair is an edge of the graph.
   * `['A', 'B', 'C', 'A']` means A -> B -> C -> A. A self-loop is `['A', 'A']`.
   * `null` when the graph is acyclic.
   */
  readonly cycle: VertexId[] | null;
}

// Visitation states. A vertex that is in neither state has not been visited
// ("white" in the textbook colouring).
/** On the current DFS path ("grey"). */
const IN_PROGRESS = 1;
/** Fully explored; no cycle passes through it ("black"). */
const DONE = 2;

interface Frame {
  readonly vertex: VertexId;
  readonly neighbours: readonly VertexId[];
  next: number;
}

/**
 * Detects whether a directed graph contains a cycle and, if so, returns one
 * example circular dependency path.
 *
 * Idea: run a depth-first search and keep track of which vertices are on the
 * path currently being explored. Each vertex is in one of three states:
 *
 *  - unvisited:   not reached yet
 *  - IN_PROGRESS: on the current path (discovered, not yet finished)
 *  - DONE:        finished; everything reachable from it has been explored
 *
 * When the search follows an edge u -> v:
 *
 *  - v unvisited   -> explore v (it joins the current path)
 *  - v IN_PROGRESS -> v is an ancestor of u on the current path, so the path
 *                     v -> ... -> u together with the edge u -> v is a cycle
 *  - v DONE        -> v was fully explored earlier without finding a way back
 *                     to the current path, so this edge cannot close a cycle
 *
 * Two states (visited / not visited) are not enough: in a diamond
 * A -> B -> D, A -> C -> D the vertex D is reached twice, but there is no
 * cycle. The DONE state is what distinguishes "seen before" from "currently
 * on my path".
 *
 * The explicit DFS stack *is* the current path, so when a cycle is found the
 * cycle vertices are read straight off the stack - no parent pointers needed.
 *
 * Time: O(V + E) - each vertex is pushed once and each edge examined once;
 *       extracting the cycle path is one O(V) scan, done at most once.
 * Auxiliary space: O(V) for the state map; the explicit stack is O(V + E) in
 *       the worst case (it holds the neighbour lists of the current path).
 */
export function detectCycle(graph: Graph): CycleDetectionResult {
  const state = new Map<VertexId, typeof IN_PROGRESS | typeof DONE>();
  const stack: Frame[] = [];

  const discover = (vertex: VertexId): void => {
    state.set(vertex, IN_PROGRESS);
    stack.push({ vertex, neighbours: graph.getNeighbours(vertex), next: 0 });
  };

  // Start from every unvisited vertex so cycles in any part of the graph are found.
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
          // Back edge frame.vertex -> neighbour. The cycle is the part of the
          // current path from `neighbour` to the top of the stack, closed by
          // returning to `neighbour`.
          const start = stack.findIndex((entry) => entry.vertex === neighbour);
          const cycle = stack.slice(start).map((entry) => entry.vertex);
          cycle.push(neighbour);
          return { hasCycle: true, cycle };
        }
      } else {
        state.set(frame.vertex, DONE);
        stack.pop();
      }
    }
  }

  return { hasCycle: false, cycle: null };
}
