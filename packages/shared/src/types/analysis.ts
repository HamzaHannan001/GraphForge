import type { GraphEdgeInput } from './index';

/**
 * JSON shapes of graph-analysis results as they travel from the API to the
 * frontend. The algorithm package returns Maps and Sets; the API converts
 * them to these plain structures. Per-node data is sent as arrays of records
 * (never as objects keyed by node id) so that any string is a safe node id.
 */

/**
 * What the graph view should emphasise for a result: the nodes and edges that
 * belong to a traversal tree, a cycle, a component, a critical path, ...
 * The frontend only draws this; it never computes it.
 */
export interface GraphHighlight {
  nodes: string[];
  edges: GraphEdgeInput[];
}

export type TraversalAlgorithm = 'bfs' | 'dfs';

export interface TraversalNode {
  id: string;
  /** Position in the visiting order, starting at 0 (drives step-by-step animation). */
  step: number;
  /** The node this one was discovered from; `null` for the start node. */
  parent: string | null;
  /** BFS only: number of edges from the start node. `null` for DFS. */
  level: number | null;
}

export interface TraversalAnalysis {
  algorithm: TraversalAlgorithm;
  start: string;
  /** Node ids in visiting order. */
  order: string[];
  /** DFS only: node ids in finishing order. `null` for BFS. */
  postOrder: string[] | null;
  nodes: TraversalNode[];
  /** Visited nodes and the tree edges (parent -> node) used to reach them. */
  highlight: GraphHighlight;
}

export interface TopologicalSortAnalysis {
  hasCycle: boolean;
  /** Valid execution order; when `hasCycle` is true, only the part that can still run. */
  order: string[];
  /** Nodes blocked by a circular dependency (on a cycle or downstream of one). */
  unprocessed: string[];
}

export interface CycleAnalysis {
  hasCycle: boolean;
  /** One example cycle as a closed path, e.g. ["A", "B", "C", "A"]; `null` if acyclic. */
  cycle: string[] | null;
  /** All strongly connected components. */
  components: string[][];
  /** Components that contain a cycle: every node involved in a circular dependency. */
  cyclicComponents: string[][];
  /** Nodes of all cyclic components and the edges that run inside them. */
  highlight: GraphHighlight;
}
