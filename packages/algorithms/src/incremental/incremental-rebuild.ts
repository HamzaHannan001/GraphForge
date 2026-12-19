import { GraphError } from '../graph/errors';
import { Graph } from '../graph/graph';
import type { VertexId } from '../graph/types';
import { isClearlyLess, simulateSchedule, type SimulationResult } from '../scheduling/simulation';
import type { ScheduleOptions } from '../scheduling/types';
import { topologicalSortKahn } from '../sorting/kahn';
import { Queue } from '../traversal/queue';

export interface ImpactResult {
  /** The changed vertices, without duplicates, in graph (insertion) order. */
  readonly changed: VertexId[];
  /** Every vertex that must be rebuilt, in graph order. Includes `changed`. */
  readonly affected: VertexId[];
  /** Vertices whose previous result is still valid, in graph order. */
  readonly unaffected: VertexId[];
  /**
   * For each affected vertex, the fewest dependency steps from a changed
   * vertex: 0 for a changed vertex, 1 for its direct dependents, ...
   */
  readonly distanceOf: Map<VertexId, number>;
}

/**
 * The subgraph containing exactly `keep` and every edge of `graph` whose two
 * endpoints are both in `keep`. Vertex and edge order are preserved.
 * Time O(V + E), space O(|keep| + edges kept).
 */
export function inducedSubgraph(graph: Graph, keep: ReadonlySet<VertexId>): Graph {
  const subgraph = new Graph();
  for (const vertex of graph.vertices()) {
    if (keep.has(vertex)) subgraph.addVertex(vertex, graph.getDuration(vertex));
  }
  for (const vertex of subgraph.vertices()) {
    for (const dependent of graph.getNeighbours(vertex)) {
      if (keep.has(dependent)) subgraph.addEdge(vertex, dependent);
    }
  }
  return subgraph;
}

/**
 * Finds what a change invalidates.
 *
 * With the GraphForge convention (A -> B: B depends on A), a change to A
 * invalidates A and everything reachable from A. The affected set is therefore
 * the union of everything reachable from the changed vertices.
 *
 * Method: one breadth-first search started from all changed vertices at once
 * (multi-source BFS). Every changed vertex is queued at distance 0; the search
 * then proceeds as usual. A vertex is visited once even if several changed
 * vertices reach it, and the distance recorded is to the nearest of them.
 *
 * Why the rest is safe to reuse: a vertex that is not reached has no path
 * from any changed vertex, so none of its direct or transitive prerequisites
 * changed, and its previous result is still correct.
 *
 * Works on cyclic graphs too (a cycle containing a changed vertex is affected
 * as a whole).
 *
 * Time: O(V + E) worst case; more precisely O(|affected| + edges leaving
 *       affected vertices) for the search, plus O(V) to list the two groups.
 * Auxiliary space: O(V).
 *
 * @throws GraphError VERTEX_NOT_FOUND if a changed id is not in the graph.
 */
export function impactAnalysis(graph: Graph, changed: readonly VertexId[]): ImpactResult {
  const distanceOf = new Map<VertexId, number>();
  const queue = new Queue<VertexId>();

  for (const vertex of changed) {
    if (!graph.hasVertex(vertex)) {
      throw new GraphError('VERTEX_NOT_FOUND', `Vertex "${vertex}" does not exist`);
    }
    if (!distanceOf.has(vertex)) {
      distanceOf.set(vertex, 0);
      queue.enqueue(vertex);
    }
  }
  const changedSet = new Set(distanceOf.keys());

  while (!queue.isEmpty()) {
    const vertex = queue.dequeue()!;
    const distance = distanceOf.get(vertex)!;
    for (const dependent of graph.getNeighbours(vertex)) {
      if (!distanceOf.has(dependent)) {
        distanceOf.set(dependent, distance + 1);
        queue.enqueue(dependent);
      }
    }
  }

  const affected: VertexId[] = [];
  const unaffected: VertexId[] = [];
  const changedInOrder: VertexId[] = [];
  for (const vertex of graph.vertices()) {
    if (distanceOf.has(vertex)) {
      affected.push(vertex);
      if (changedSet.has(vertex)) changedInOrder.push(vertex);
    } else {
      unaffected.push(vertex);
    }
  }

  return { changed: changedInOrder, affected, unaffected, distanceOf };
}

export interface RebuildSavings {
  /** Tasks that do not have to run. */
  readonly tasksSkipped: number;
  /** Work of the full build minus work of the incremental rebuild. Never negative. */
  readonly workSaved: number;
  /**
   * Makespan of the full build minus makespan of the incremental rebuild.
   * Almost always positive or zero, but not guaranteed: with two or more
   * workers a heuristic scheduler can, in rare cases, take longer on fewer
   * tasks (Graham's scheduling anomalies). The value is reported as measured.
   */
  readonly timeSaved: number;
  /** timeSaved / full makespan. 0 when the full makespan is 0. */
  readonly timeSavedFraction: number;
}

export interface IncrementalRebuildResult {
  readonly impact: ImpactResult;
  /** The affected vertices in an order in which they can be rebuilt. */
  readonly rebuildOrder: VertexId[];
  /** Schedule and metrics for building everything. */
  readonly full: SimulationResult;
  /** Schedule and metrics for rebuilding only the affected vertices. */
  readonly incremental: SimulationResult;
  readonly savings: RebuildSavings;
}

/**
 * Compares rebuilding only what a change invalidates with rebuilding
 * everything, on the same workers and scheduling strategy.
 *
 * The incremental rebuild is scheduled on the subgraph induced by the
 * affected vertices. Dropping the other vertices is correct because the
 * affected set is closed under "depends on": every prerequisite of an
 * affected vertex is either affected itself (and so still in the subgraph,
 * with its edge) or unaffected (already built, available from time 0).
 *
 * Time: O(V log V + E) - impact analysis and subgraph O(V + E), two
 *       simulations O(V log V + E) each.
 * Auxiliary space: O(V + E) for the subgraph and the two schedules.
 *
 * @throws GraphError VERTEX_NOT_FOUND if a changed id is not in the graph.
 * @throws GraphError CYCLE_DETECTED if the graph is cyclic: it cannot be
 *         built at all, so there is nothing to reuse.
 */
export function incrementalRebuild(
  graph: Graph,
  changed: readonly VertexId[],
  options: ScheduleOptions,
): IncrementalRebuildResult {
  const impact = impactAnalysis(graph, changed);
  const full = simulateSchedule(graph, options);

  const subgraph = inducedSubgraph(graph, new Set(impact.affected));
  const incremental = simulateSchedule(subgraph, options);
  const rebuildOrder = topologicalSortKahn(subgraph).order;

  // The two schedules sum durations in different orders, so equal figures can
  // differ in the last bit. A difference that small is reported as none.
  const fullTime = full.metrics.makespan;
  const incrementalTime = incremental.metrics.makespan;
  const timeSaved =
    isClearlyLess(incrementalTime, fullTime) || isClearlyLess(fullTime, incrementalTime)
      ? fullTime - incrementalTime
      : 0;
  return {
    impact,
    rebuildOrder,
    full,
    incremental,
    savings: {
      tasksSkipped: impact.unaffected.length,
      // The rebuilt tasks are a subset of all tasks, so this cannot be negative.
      workSaved: isClearlyLess(incremental.metrics.totalWork, full.metrics.totalWork)
        ? full.metrics.totalWork - incremental.metrics.totalWork
        : 0,
      timeSaved,
      timeSavedFraction: full.metrics.makespan > 0 ? timeSaved / full.metrics.makespan : 0,
    },
  };
}
