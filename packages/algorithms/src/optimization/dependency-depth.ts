import { GraphError } from '../graph/errors';
import type { Graph } from '../graph/graph';
import type { VertexId } from '../graph/types';
import { topologicalSortKahn } from '../sorting/kahn';

export interface DependencyDepthResult {
  /**
   * Depth of every task: the number of edges on the longest chain of
   * prerequisites leading to it. Tasks without prerequisites have depth 0.
   */
  readonly depthOf: Map<VertexId, number>;
  /** The largest depth in the graph (0 for an empty or edgeless graph). */
  readonly maxDepth: number;
  /** Mean depth over all tasks (0 for an empty graph). */
  readonly averageDepth: number;
  /**
   * Tasks grouped by depth: `levels[d]` holds every task of depth d.
   * All tasks in one level are independent of each other, and every
   * prerequisite of a task lies in an earlier level - so with unlimited
   * workers, level d is the d-th "wave" of tasks that can run together.
   */
  readonly levels: VertexId[][];
}

/**
 * Dependency depth analysis.
 *
 * depth(v) = 0                                   if v has no prerequisites
 *          = 1 + max over prerequisites u of depth(u)   otherwise
 *
 * Computed by dynamic programming over a topological order: when a task is
 * processed its own depth is final, and it raises the depth of each dependent
 * to at least its own depth + 1. This is the critical-path forward pass with
 * every edge counted as length 1 instead of using task durations.
 *
 * Depth differs from BFS level: BFS gives the *shortest* distance from a
 * start vertex, depth is the *longest* chain of prerequisites.
 *
 * Time: O(V + E). Auxiliary space: O(V).
 *
 * @throws GraphError CYCLE_DETECTED - depth is undefined on a cyclic graph.
 */
export function dependencyDepth(graph: Graph): DependencyDepthResult {
  const sorted = topologicalSortKahn(graph);
  if (sorted.hasCycle) {
    throw new GraphError(
      'CYCLE_DETECTED',
      'Dependency depth requires an acyclic graph; resolve circular dependencies first',
      { unprocessed: sorted.unprocessed },
    );
  }

  const depthOf = new Map<VertexId, number>();
  const levels: VertexId[][] = [];
  let total = 0;

  for (const vertex of sorted.order) {
    const depth = depthOf.get(vertex) ?? 0;
    depthOf.set(vertex, depth);
    total += depth;
    while (levels.length <= depth) {
      levels.push([]);
    }
    levels[depth]!.push(vertex);

    for (const dependent of graph.getNeighbours(vertex)) {
      if (depth + 1 > (depthOf.get(dependent) ?? 0)) {
        depthOf.set(dependent, depth + 1);
      }
    }
  }

  const vertexTotal = sorted.order.length;
  return {
    depthOf,
    maxDepth: Math.max(levels.length - 1, 0),
    averageDepth: vertexTotal === 0 ? 0 : total / vertexTotal,
    levels,
  };
}
