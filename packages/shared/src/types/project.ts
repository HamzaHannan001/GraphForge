import type { GraphInput } from './index';

/** Timestamps are ISO 8601 strings in API responses. */

export interface GraphVersionSummary {
  id: string;
  projectId: string;
  /** 1, 2, 3, ... within its project. */
  version: number;
  nodeCount: number;
  edgeCount: number;
  createdAt: string;
}

export interface ProjectSummary {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  versionCount: number;
  /** The most recent graph version, or `null` if the project has no graph yet. */
  latestVersion: GraphVersionSummary | null;
}

export interface ProjectDetail extends ProjectSummary {
  /** All graph versions, newest first. */
  versions: GraphVersionSummary[];
}

/** A stored graph version together with its content. */
export interface GraphVersionDetail extends GraphVersionSummary {
  /** Name of the owning project, for breadcrumbs and headings. */
  projectName: string;
  /** The graph in the import/export JSON format. */
  graph: GraphInput;
}
