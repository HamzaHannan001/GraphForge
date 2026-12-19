import type { DirectedEdge, GraphData, WeightedVertex } from '@graphforge/algorithms';
import { generateCyclicGraph, generateDag, nodeId } from './dag';
import { createRandom, type SeededRandom } from './random';

/**
 * Graph shapes used for benchmarking. Each stresses the algorithms in a
 * different way:
 *
 *  - `random`:  edges scattered between any earlier and later node (3 per node)
 *  - `layered`: tiers of modules, each depending on a few modules of the tier
 *               below - the typical shape of a real build
 *  - `chain`:   one long line; maximum depth, no parallelism at all
 *  - `fanout`:  one root that everything else depends on; depth 1, maximum width
 *  - `tree`:    every node has exactly one prerequisite
 *  - `cyclic`:  the random shape plus three planted cycles
 */
export type GraphShape = 'random' | 'layered' | 'chain' | 'fanout' | 'tree' | 'cyclic';

export const GRAPH_SHAPES: readonly GraphShape[] = [
  'random',
  'layered',
  'chain',
  'fanout',
  'tree',
  'cyclic',
];

/** Shapes that contain a circular dependency. */
export const CYCLIC_SHAPES: ReadonlySet<GraphShape> = new Set(['cyclic']);

function assertCount(name: string, value: number, minimum = 0): void {
  if (!Number.isInteger(value) || value < minimum) {
    throw new RangeError(`${name} must be an integer of at least ${minimum}`);
  }
}

function makeNodes(nodeCount: number, random: SeededRandom): WeightedVertex[] {
  const nodes: WeightedVertex[] = [];
  for (let i = 0; i < nodeCount; i++) {
    nodes.push({ id: nodeId(i, nodeCount), duration: random.int(1, 20) });
  }
  return nodes;
}

/** A single chain M0 -> M1 -> ... : n - 1 edges, depth n - 1. */
export function generateChain(options: { nodeCount: number; seed: number }): GraphData {
  const { nodeCount } = options;
  assertCount('nodeCount', nodeCount);
  const nodes = makeNodes(nodeCount, createRandom(options.seed));
  const edges: DirectedEdge[] = [];
  for (let i = 0; i + 1 < nodeCount; i++) {
    edges.push({ from: nodes[i]!.id, to: nodes[i + 1]!.id });
  }
  return { nodes, edges };
}

/** One root with an edge to every other node: n - 1 edges, depth 1. */
export function generateFanOut(options: { nodeCount: number; seed: number }): GraphData {
  const { nodeCount } = options;
  assertCount('nodeCount', nodeCount);
  const nodes = makeNodes(nodeCount, createRandom(options.seed));
  const edges: DirectedEdge[] = [];
  for (let i = 1; i < nodeCount; i++) {
    edges.push({ from: nodes[0]!.id, to: nodes[i]!.id });
  }
  return { nodes, edges };
}

/**
 * A random tree: node i (i >= 1) depends on one node chosen uniformly from
 * 0..i-1. Exactly n - 1 edges; the expected depth grows like log n.
 */
export function generateTree(options: { nodeCount: number; seed: number }): GraphData {
  const { nodeCount } = options;
  assertCount('nodeCount', nodeCount);
  const random = createRandom(options.seed);
  const nodes = makeNodes(nodeCount, random);
  const edges: DirectedEdge[] = [];
  for (let i = 1; i < nodeCount; i++) {
    edges.push({ from: nodes[random.int(0, i - 1)]!.id, to: nodes[i]!.id });
  }
  return { nodes, edges };
}

export interface LayeredOptions {
  nodeCount: number;
  /** Nodes per layer; the last layer holds whatever remains. */
  layerWidth: number;
  /** Prerequisites of each node, chosen from the layer below (capped at that layer's size). */
  fanIn: number;
  seed: number;
}

/**
 * Layers of `layerWidth` nodes. Every node outside the first layer depends on
 * `fanIn` distinct nodes picked at random from the layer directly below it.
 * Acyclic by construction: edges only go from one layer to the next.
 */
export function generateLayered(options: LayeredOptions): GraphData {
  const { nodeCount, layerWidth, fanIn } = options;
  assertCount('nodeCount', nodeCount);
  assertCount('layerWidth', layerWidth, 1);
  assertCount('fanIn', fanIn, 1);
  const random = createRandom(options.seed);
  const nodes = makeNodes(nodeCount, random);
  const edges: DirectedEdge[] = [];

  for (let start = layerWidth; start < nodeCount; start += layerWidth) {
    const end = Math.min(start + layerWidth, nodeCount);
    const previousStart = start - layerWidth;
    const wanted = Math.min(fanIn, layerWidth);
    for (let i = start; i < end; i++) {
      const chosen = new Set<number>();
      while (chosen.size < wanted) {
        chosen.add(previousStart + random.int(0, layerWidth - 1));
      }
      // Sorted so the output does not depend on Set iteration details.
      for (const from of [...chosen].sort((a, b) => a - b)) {
        edges.push({ from: nodes[from]!.id, to: nodes[i]!.id });
      }
    }
  }
  return { nodes, edges };
}

/** Edges requested for the `random` and `cyclic` shapes: 3 per node, where that many exist. */
function randomEdgeCount(nodeCount: number): number {
  return Math.min(nodeCount * 3, (nodeCount * (nodeCount - 1)) / 2);
}

/**
 * Builds a graph of the given shape and size with the benchmark's standard
 * parameters. The same (shape, nodeCount, seed) always gives the same graph.
 */
export function generateShape(shape: GraphShape, nodeCount: number, seed: number): GraphData {
  switch (shape) {
    case 'random':
      return generateDag({ nodeCount, edgeCount: randomEdgeCount(nodeCount), seed });
    case 'layered':
      return generateLayered({ nodeCount, layerWidth: 50, fanIn: 3, seed });
    case 'chain':
      return generateChain({ nodeCount, seed });
    case 'fanout':
      return generateFanOut({ nodeCount, seed });
    case 'tree':
      return generateTree({ nodeCount, seed });
    case 'cyclic':
      return generateCyclicGraph({
        nodeCount,
        edgeCount: randomEdgeCount(nodeCount),
        seed,
        cycleLengths: [3, 4, 5],
      });
  }
}
