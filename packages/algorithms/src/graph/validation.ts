import { GraphError } from './errors';
import { Graph } from './graph';
import type { GraphData, VertexId } from './types';

export type GraphIssueCode =
  | 'EMPTY_NODE_ID'
  | 'INVALID_DURATION'
  | 'DUPLICATE_NODE_ID'
  | 'INVALID_EDGE_REFERENCE'
  | 'DUPLICATE_EDGE';

export interface GraphIssue {
  readonly code: GraphIssueCode;
  readonly message: string;
  /** Where the problem is, e.g. `nodes[3]` or `edges[7]`. */
  readonly path: string;
}

export interface GraphValidationResult {
  readonly valid: boolean;
  readonly issues: readonly GraphIssue[];
}

/**
 * Checks the structural rules of a graph description and reports *every*
 * problem found, so a user can fix an imported file in one pass:
 *
 *  - node ids must be non-empty strings
 *  - durations must be finite numbers >= 0
 *  - node ids must be unique
 *  - both endpoints of an edge must be existing nodes
 *  - an edge may appear only once
 *
 * Cycles (including self-loops) are deliberately NOT validation errors: a
 * cyclic graph is a well-formed graph, and finding cycles is the job of the
 * cycle-detection algorithm.
 *
 * Time: O(V + E) average - one pass over nodes, one pass over edges, hash lookups.
 * Auxiliary space: O(V + E) for the id set and the per-source edge sets.
 */
export function validateGraphData(data: GraphData): GraphValidationResult {
  const issues: GraphIssue[] = [];
  const ids = new Set<VertexId>();

  data.nodes.forEach((node, index) => {
    const path = `nodes[${index}]`;
    if (typeof node.id !== 'string' || node.id.length === 0) {
      issues.push({ code: 'EMPTY_NODE_ID', message: 'Node id must be a non-empty string', path });
    }
    if (typeof node.duration !== 'number' || !Number.isFinite(node.duration) || node.duration < 0) {
      issues.push({
        code: 'INVALID_DURATION',
        message: `Duration of node "${node.id}" must be a finite number >= 0`,
        path,
      });
    }
    // A node without a usable id cannot be a duplicate of anything.
    if (typeof node.id !== 'string' || node.id.length === 0) return;
    if (ids.has(node.id)) {
      issues.push({
        code: 'DUPLICATE_NODE_ID',
        message: `Node id "${node.id}" is used more than once`,
        path,
      });
    } else {
      ids.add(node.id);
    }
  });

  // Edges seen so far, grouped by source. A nested structure avoids building
  // composite string keys, which could collide for ids containing the separator.
  const seen = new Map<VertexId, Set<VertexId>>();

  data.edges.forEach((edge, index) => {
    const path = `edges[${index}]`;
    let referencesValid = true;
    if (!ids.has(edge.from)) {
      referencesValid = false;
      issues.push({
        code: 'INVALID_EDGE_REFERENCE',
        message: `Edge source "${edge.from}" is not a node in this graph`,
        path,
      });
    }
    if (!ids.has(edge.to)) {
      referencesValid = false;
      issues.push({
        code: 'INVALID_EDGE_REFERENCE',
        message: `Edge target "${edge.to}" is not a node in this graph`,
        path,
      });
    }
    if (!referencesValid) return;

    let targets = seen.get(edge.from);
    if (targets === undefined) {
      targets = new Set();
      seen.set(edge.from, targets);
    }
    if (targets.has(edge.to)) {
      issues.push({
        code: 'DUPLICATE_EDGE',
        message: `Edge "${edge.from}" -> "${edge.to}" is defined more than once`,
        path,
      });
    } else {
      targets.add(edge.to);
    }
  });

  return { valid: issues.length === 0, issues };
}

/**
 * Builds a `Graph` from plain data, validating it first.
 * Time: O(V + E) average.
 * @throws GraphError INVALID_GRAPH - `details` holds the full list of `GraphIssue`s.
 */
export function buildGraph(data: GraphData): Graph {
  const { valid, issues } = validateGraphData(data);
  if (!valid) {
    const summary = issues.length === 1 ? '1 problem' : `${issues.length} problems`;
    throw new GraphError('INVALID_GRAPH', `Graph is invalid (${summary})`, issues);
  }
  const graph = new Graph();
  for (const node of data.nodes) {
    graph.addVertex(node.id, node.duration);
  }
  for (const edge of data.edges) {
    graph.addEdge(edge.from, edge.to);
  }
  return graph;
}
