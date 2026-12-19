import type { GraphVersionSummary } from './project';

export interface RecentGraphVersion extends GraphVersionSummary {
  projectName: string;
}

/**
 * Figures for the dashboard. All of them are computed from stored data at
 * request time; "current" means the latest graph version of each project.
 */
export interface DashboardSummary {
  projectCount: number;
  /** Graph versions stored across all projects. */
  graphVersionCount: number;
  /** Nodes in the current graph of every project. */
  totalNodes: number;
  /** Edges in the current graph of every project. */
  totalEdges: number;
  /** Projects whose current graph contains at least one circular dependency. */
  projectsWithCycles: number;
  /** Cyclic strongly connected components across all current graphs. */
  cyclicComponentCount: number;
  /**
   * Mean of the maximum dependency depth over the current graphs that are
   * acyclic and non-empty. `null` when there is no such graph.
   */
  averageGraphDepth: number | null;
  /** The most recently created graph versions, newest first. */
  recentVersions: RecentGraphVersion[];
}
