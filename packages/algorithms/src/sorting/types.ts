import type { VertexId } from '../graph/types';

export interface TopologicalSortResult {
  /**
   * `true` when the graph contains at least one cycle. A cyclic graph has no
   * topological order.
   */
  readonly hasCycle: boolean;
  /**
   * When `hasCycle` is `false`: every vertex exactly once, ordered so that for
   * every edge A -> B, A comes before B. That is a valid execution order.
   *
   * When `hasCycle` is `true`: see the individual algorithm for what (if
   * anything) is returned here. It is never a complete order.
   */
  readonly order: VertexId[];
}
