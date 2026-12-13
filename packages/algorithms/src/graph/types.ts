/**
 * Core vocabulary of the algorithm engine.
 *
 * This package is deliberately free of runtime dependencies and knows nothing
 * about HTTP, the database or the UI, so every algorithm can be tested in isolation.
 */

/** Unique identifier of a vertex (a task / module in the dependency graph). */
export type VertexId = string;

/** A task with the time it takes to execute. */
export interface WeightedVertex {
  readonly id: VertexId;
  /** Execution duration in abstract time units; must be >= 0. */
  readonly duration: number;
}

/**
 * Directed edge `from -> to`.
 * Convention used across GraphForge: `from` must finish before `to` can begin.
 */
export interface DirectedEdge {
  readonly from: VertexId;
  readonly to: VertexId;
}

/** Plain-data description of a graph: the JSON import/export format. */
export interface GraphData {
  readonly nodes: readonly WeightedVertex[];
  readonly edges: readonly DirectedEdge[];
}
