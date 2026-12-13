import { GraphError } from '../graph/errors';
import type { Graph } from '../graph/graph';
import type { VertexId } from '../graph/types';
import { Queue } from './queue';

export interface BfsResult {
  /** Vertices in the order they were visited (level by level). */
  readonly order: VertexId[];
  /**
   * Level of every visited vertex: the minimum number of edges on a path from
   * the start vertex (start = 0).
   */
  readonly levels: Map<VertexId, number>;
  /**
   * The vertex each visited vertex was discovered from (`null` for a start
   * vertex). Following parents back to the start gives a shortest path.
   */
  readonly parents: Map<VertexId, VertexId | null>;
}

export interface BfsAllResult extends BfsResult {
  /**
   * The vertices a sweep was started from, in order. Each root is a vertex
   * that no earlier sweep could reach. Levels are relative to the root of the
   * sweep that visited the vertex.
   */
  readonly roots: VertexId[];
}

/**
 * Breadth-first search from `start`, following edge direction.
 *
 * With the GraphForge convention (A -> B: A before B) this visits `start` and
 * everything downstream of it - every task that directly or transitively
 * depends on `start` - nearest first.
 *
 * How it works: the start vertex is queued. Repeatedly, the oldest queued
 * vertex is taken out and each of its not-yet-seen neighbours is marked and
 * queued. Because the queue is first-in-first-out, all vertices at distance d
 * are processed before any vertex at distance d + 1, so the first time a
 * vertex is reached is along a path with the fewest edges.
 *
 * A vertex is marked when it is *queued*, not when it is dequeued. That
 * guarantees each vertex enters the queue at most once, and it is also what
 * makes the search terminate on cyclic graphs.
 *
 * Time: O(V + E) - each reachable vertex is dequeued once and each of its
 *       outgoing edges is examined once.
 * Auxiliary space: O(V) - the queue, the level map and the parent map.
 *
 * @throws GraphError VERTEX_NOT_FOUND if `start` is not in the graph.
 */
export function bfs(graph: Graph, start: VertexId): BfsResult {
  if (!graph.hasVertex(start)) {
    throw new GraphError('VERTEX_NOT_FOUND', `Vertex "${start}" does not exist`);
  }
  const result: BfsResult = { order: [], levels: new Map(), parents: new Map() };
  sweep(graph, start, result);
  return result;
}

/**
 * Breadth-first traversal of the whole graph, including parts that are not
 * reachable from one another. Vertices are tried as roots in insertion order;
 * a new sweep starts at every vertex that has not been visited yet.
 *
 * Time: O(V + E) - the visited marks are shared across sweeps, so every vertex
 *       and edge is still handled exactly once overall.
 * Auxiliary space: O(V).
 */
export function bfsAll(graph: Graph): BfsAllResult {
  const result: BfsAllResult = { order: [], levels: new Map(), parents: new Map(), roots: [] };
  for (const vertex of graph.vertices()) {
    if (!result.levels.has(vertex)) {
      result.roots.push(vertex);
      sweep(graph, vertex, result);
    }
  }
  return result;
}

/**
 * Whether `target` can be reached from `source` by following edges, i.e.
 * whether `target` depends (directly or transitively) on `source`. A vertex is
 * always reachable from itself. Stops as soon as the target is found.
 *
 * Time: O(V + E) worst case. Auxiliary space: O(V).
 * @throws GraphError VERTEX_NOT_FOUND if either vertex is not in the graph.
 */
export function isReachable(graph: Graph, source: VertexId, target: VertexId): boolean {
  for (const vertex of [source, target]) {
    if (!graph.hasVertex(vertex)) {
      throw new GraphError('VERTEX_NOT_FOUND', `Vertex "${vertex}" does not exist`);
    }
  }
  if (source === target) {
    return true;
  }
  const seen = new Set<VertexId>([source]);
  const queue = new Queue<VertexId>();
  queue.enqueue(source);
  while (!queue.isEmpty()) {
    const current = queue.dequeue()!;
    for (const neighbour of graph.getNeighbours(current)) {
      if (neighbour === target) {
        return true;
      }
      if (!seen.has(neighbour)) {
        seen.add(neighbour);
        queue.enqueue(neighbour);
      }
    }
  }
  return false;
}

/** One BFS sweep from `root`. `result.levels` doubles as the visited set. */
function sweep(graph: Graph, root: VertexId, result: BfsResult): void {
  const queue = new Queue<VertexId>();
  result.levels.set(root, 0);
  result.parents.set(root, null);
  queue.enqueue(root);

  while (!queue.isEmpty()) {
    const current = queue.dequeue()!;
    result.order.push(current);
    const nextLevel = result.levels.get(current)! + 1;

    for (const neighbour of graph.getNeighbours(current)) {
      if (!result.levels.has(neighbour)) {
        result.levels.set(neighbour, nextLevel);
        result.parents.set(neighbour, current);
        queue.enqueue(neighbour);
      }
    }
  }
}
