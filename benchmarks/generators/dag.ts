import type { DirectedEdge, GraphData, WeightedVertex } from '@graphforge/algorithms';
import { createRandom } from './random';

export interface DagOptions {
  nodeCount: number;
  edgeCount: number;
  /** Same seed => identical graph. */
  seed: number;
  /** Inclusive duration range; defaults to 1..20. */
  minDuration?: number;
  maxDuration?: number;
}

export interface CyclicOptions extends DagOptions {
  /**
   * One cycle is planted per entry, with that many nodes (each >= 2).
   * The planted cycles do not share nodes.
   */
  cycleLengths: readonly number[];
}

/** Node id for index `i`, zero-padded so ids sort naturally: M0000, M0001, ... */
export function nodeId(index: number, nodeCount: number): string {
  const width = Math.max(4, String(Math.max(nodeCount - 1, 0)).length);
  return `M${String(index).padStart(width, '0')}`;
}

/**
 * Generates a random directed acyclic graph.
 *
 * Nodes are numbered 0..n-1 and every edge goes from a lower index to a higher
 * index. That ordering is itself a topological order, so the result is acyclic
 * by construction - no cycle check is needed.
 *
 * Returns exactly `edgeCount` distinct edges, sorted by (from, to).
 */
export function generateDag(options: DagOptions): GraphData {
  const { nodeCount, edgeCount, seed } = options;
  const minDuration = options.minDuration ?? 1;
  const maxDuration = options.maxDuration ?? 20;

  if (!Number.isInteger(nodeCount) || nodeCount < 0) {
    throw new RangeError('nodeCount must be a non-negative integer');
  }
  if (!Number.isInteger(edgeCount) || edgeCount < 0) {
    throw new RangeError('edgeCount must be a non-negative integer');
  }
  const maxEdges = (nodeCount * (nodeCount - 1)) / 2;
  if (edgeCount > maxEdges) {
    throw new RangeError(
      `A DAG with ${nodeCount} nodes can have at most ${maxEdges} edges (requested ${edgeCount})`,
    );
  }
  if (minDuration < 0 || maxDuration < minDuration) {
    throw new RangeError('Duration range must satisfy 0 <= minDuration <= maxDuration');
  }

  const random = createRandom(seed);

  const nodes: WeightedVertex[] = [];
  for (let i = 0; i < nodeCount; i++) {
    nodes.push({ id: nodeId(i, nodeCount), duration: random.int(minDuration, maxDuration) });
  }

  // An edge (a, b) with a < b is encoded as the single number a * nodeCount + b.
  const edgeKeys = new Set<number>();
  while (edgeKeys.size < edgeCount) {
    const first = random.int(0, nodeCount - 1);
    const second = random.int(0, nodeCount - 1);
    if (first === second) continue;
    const from = Math.min(first, second);
    const to = Math.max(first, second);
    edgeKeys.add(from * nodeCount + to);
  }

  return { nodes, edges: decodeEdges(edgeKeys, nodeCount) };
}

/**
 * Generates a graph that is guaranteed to contain cycles: a random DAG plus
 * one planted cycle per entry of `cycleLengths`.
 *
 * Cycle k occupies `length` consecutive node indices i, i+1, ..., i+length-1.
 * The chain i -> i+1 -> ... is made of forward edges (added if the random DAG
 * did not already contain them) and is closed by one back edge to i.
 * The total edge count is therefore `edgeCount` plus the planted edges.
 */
export function generateCyclicGraph(options: CyclicOptions): GraphData {
  const { nodeCount, cycleLengths } = options;
  if (cycleLengths.length === 0) {
    throw new RangeError('cycleLengths must contain at least one cycle');
  }
  if (cycleLengths.some((length) => !Number.isInteger(length) || length < 2)) {
    throw new RangeError('Every cycle length must be an integer >= 2');
  }

  // Give each cycle its own equally sized slice of the index range so cycles never overlap.
  const sliceSize = Math.floor(nodeCount / cycleLengths.length);
  if (cycleLengths.some((length) => length > sliceSize)) {
    throw new RangeError('Not enough nodes to plant the requested cycles without overlap');
  }

  const dag = generateDag(options);
  const edgeKeys = new Set<number>();
  const indexOf = new Map(dag.nodes.map((node, index) => [node.id, index]));
  for (const edge of dag.edges) {
    edgeKeys.add(indexOf.get(edge.from)! * nodeCount + indexOf.get(edge.to)!);
  }

  cycleLengths.forEach((length, k) => {
    const start = k * sliceSize;
    for (let offset = 0; offset + 1 < length; offset++) {
      edgeKeys.add((start + offset) * nodeCount + (start + offset + 1));
    }
    // Back edge closing the cycle: last -> first.
    edgeKeys.add((start + length - 1) * nodeCount + start);
  });

  return { nodes: dag.nodes, edges: decodeEdges(edgeKeys, nodeCount) };
}

function decodeEdges(edgeKeys: Set<number>, nodeCount: number): DirectedEdge[] {
  return [...edgeKeys]
    .sort((a, b) => a - b)
    .map((key) => ({
      from: nodeId(Math.floor(key / nodeCount), nodeCount),
      to: nodeId(key % nodeCount, nodeCount),
    }));
}
