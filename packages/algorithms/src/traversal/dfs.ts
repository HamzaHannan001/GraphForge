import { GraphError } from '../graph/errors';
import type { Graph } from '../graph/graph';
import type { VertexId } from '../graph/types';

export interface DfsResult {
  /** Vertices in the order they were first discovered (pre-order). */
  readonly order: VertexId[];
  /**
   * Vertices in the order they were finished, i.e. after everything reachable
   * from them had been explored (post-order). On an acyclic graph the reverse
   * of this list is a topological order.
   */
  readonly postOrder: VertexId[];
  /** The vertex each visited vertex was discovered from (`null` for a start vertex). */
  readonly parents: Map<VertexId, VertexId | null>;
}

export interface DfsAllResult extends DfsResult {
  /**
   * The vertices a sweep was started from, in order. Each root is a vertex
   * that no earlier sweep could reach.
   */
  readonly roots: VertexId[];
}

/**
 * Depth-first search from `start`, following edge direction.
 *
 * How it works: go as deep as possible along the first unexplored edge, and
 * only when a vertex has no unexplored edges left step back to the vertex it
 * was discovered from and continue there.
 *
 * The implementation is iterative with an explicit stack instead of recursion.
 * A recursive DFS needs one call-stack frame per vertex on the current path;
 * on a dependency chain tens of thousands of tasks long that overflows the
 * JavaScript call stack. The explicit stack lives on the heap and has no such
 * limit.
 *
 * Each stack frame remembers a vertex and how far through its neighbour list
 * the search has got, so the visiting order is exactly that of the textbook
 * recursive algorithm (neighbours are tried in insertion order).
 *
 * Time: O(V + E) - each reachable vertex is pushed once and each of its
 *       outgoing edges is examined once.
 * Auxiliary space: O(V) for the visited marks and parent map, plus the stack.
 *       The stack holds each frame's neighbour list, so across the frames that
 *       are live at once it is bounded by O(V + E).
 *
 * @throws GraphError VERTEX_NOT_FOUND if `start` is not in the graph.
 */
export function dfs(graph: Graph, start: VertexId): DfsResult {
  if (!graph.hasVertex(start)) {
    throw new GraphError('VERTEX_NOT_FOUND', `Vertex "${start}" does not exist`);
  }
  const result: DfsResult = { order: [], postOrder: [], parents: new Map() };
  sweep(graph, start, result);
  return result;
}

/**
 * Depth-first traversal of the whole graph, including parts that are not
 * reachable from one another. Vertices are tried as roots in insertion order;
 * a new sweep starts at every vertex that has not been visited yet.
 *
 * Time: O(V + E). Auxiliary space: as for `dfs`.
 */
export function dfsAll(graph: Graph): DfsAllResult {
  const result: DfsAllResult = { order: [], postOrder: [], parents: new Map(), roots: [] };
  for (const vertex of graph.vertices()) {
    if (!result.parents.has(vertex)) {
      result.roots.push(vertex);
      sweep(graph, vertex, result);
    }
  }
  return result;
}

interface Frame {
  readonly vertex: VertexId;
  readonly neighbours: readonly VertexId[];
  /** Index of the next neighbour to try. */
  next: number;
}

/** One DFS sweep from `root`. `result.parents` doubles as the visited set. */
function sweep(graph: Graph, root: VertexId, result: DfsResult): void {
  const stack: Frame[] = [];

  const discover = (vertex: VertexId, parent: VertexId | null): void => {
    result.parents.set(vertex, parent);
    result.order.push(vertex);
    stack.push({ vertex, neighbours: graph.getNeighbours(vertex), next: 0 });
  };

  discover(root, null);

  while (stack.length > 0) {
    const frame = stack[stack.length - 1]!;
    if (frame.next < frame.neighbours.length) {
      const neighbour = frame.neighbours[frame.next]!;
      frame.next += 1;
      if (!result.parents.has(neighbour)) {
        discover(neighbour, frame.vertex);
      }
    } else {
      // Every edge out of this vertex has been explored: it is finished.
      result.postOrder.push(frame.vertex);
      stack.pop();
    }
  }
}
