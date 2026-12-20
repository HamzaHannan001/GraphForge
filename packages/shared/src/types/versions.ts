import type { WhatIfRequest } from '../schemas/optimizer';
import type { GraphEdgeInput } from './index';
import type { SchedulingStrategyId } from './optimizer';
import type { GraphVersionSummary } from './project';

/** Figures of one side of a version comparison. */
export interface VersionFigures {
  nodeCount: number;
  edgeCount: number;
  totalWork: number;
  isAcyclic: boolean;
  /** `null` when the graph has a cycle (no critical path exists). */
  criticalPathLength: number | null;
  criticalPath: string[] | null;
  /** Shortest makespan over the strategies at the requested worker count; `null` if cyclic. */
  makespan: number | null;
  bestStrategy: SchedulingStrategyId | null;
}

export interface DurationChange {
  id: string;
  before: number;
  after: number;
}

/** Result of `POST /api/graphs/:id/compare`. "before" is `:id`, "after" is `other`. */
export interface VersionComparison {
  before: GraphVersionSummary & { projectName: string };
  after: GraphVersionSummary & { projectName: string };
  workers: number;
  figures: { before: VersionFigures; after: VersionFigures };
  /** Lists are cut at `listLimit` entries; the counts are complete. */
  nodes: {
    added: string[];
    addedCount: number;
    removed: string[];
    removedCount: number;
    durationChanged: DurationChange[];
    durationChangedCount: number;
    /** Nodes present in both with the same duration. */
    unchangedCount: number;
  };
  edges: {
    added: GraphEdgeInput[];
    addedCount: number;
    removed: GraphEdgeInput[];
    removedCount: number;
  };
  listLimit: number;
}

/** A what-if configuration kept for a graph version. */
export interface SavedScenario {
  id: string;
  graphVersionId: string;
  name: string;
  request: WhatIfRequest;
  createdAt: string;
}
