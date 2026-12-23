import type { GraphShapeId } from '@graphforge/shared';

/**
 * The four chart colours, in fixed order. They are the same values as the
 * strategy colours, which were checked as a set against the dark surface for
 * colour-blind separation and contrast.
 */
const SLOTS = ['#a3abb0', '#4d9be6', '#2fb89a', '#ec7a45'] as const;

export interface AlgorithmMeta {
  id: string;
  label: string;
  color: string;
}

export interface AlgorithmGroup {
  id: string;
  label: string;
  /** What the comparison is meant to show. */
  question: string;
  algorithms: AlgorithmMeta[];
}

const algorithm = (id: string, label: string, slot: 0 | 1 | 2 | 3): AlgorithmMeta => ({
  id,
  label,
  color: SLOTS[slot],
});

/**
 * Algorithms are compared in groups of at most four, so every line has its
 * own colour and an algorithm keeps that colour wherever it appears. The
 * scheduling strategies keep the colours they have in the Optimization Lab.
 */
export const ALGORITHM_GROUPS: AlgorithmGroup[] = [
  {
    id: 'traversal',
    label: 'Traversal',
    question: 'Breadth-first against depth-first: both visit every node and edge once.',
    algorithms: [algorithm('bfs', 'BFS', 0), algorithm('dfs', 'DFS', 1)],
  },
  {
    id: 'ordering',
    label: 'Ordering and cycles',
    question: "Kahn's algorithm against the DFS-based sort, with cycle detection and Tarjan's SCC.",
    algorithms: [
      algorithm('topological-kahn', 'Topological sort (Kahn)', 0),
      algorithm('topological-dfs', 'Topological sort (DFS)', 1),
      algorithm('cycle-detection', 'Cycle detection', 2),
      algorithm('tarjan-scc', 'Tarjan SCC', 3),
    ],
  },
  {
    id: 'analysis',
    label: 'Build and analysis',
    question: 'Building the graph, the critical path, dependency depth and incremental rebuild.',
    algorithms: [
      algorithm('build-graph', 'Build graph', 0),
      algorithm('critical-path', 'Critical path', 1),
      algorithm('dependency-depth', 'Dependency depth', 2),
      algorithm('incremental-rebuild', 'Incremental rebuild', 3),
    ],
  },
  {
    id: 'scheduling',
    label: 'Schedulers',
    question: 'Time to compute a schedule for 8 workers with each strategy.',
    algorithms: [
      algorithm('schedule-fifo', 'FIFO', 1),
      algorithm('schedule-critical-path-first', 'Critical path first', 2),
      algorithm('schedule-longest-processing-time', 'Longest task first', 3),
    ],
  },
];

const LABELS = new Map(
  ALGORITHM_GROUPS.flatMap((group) => group.algorithms).map((entry) => [entry.id, entry.label]),
);

/** Display name of an algorithm id; an id this page does not know is shown as it is. */
export function algorithmLabel(id: string): string {
  return LABELS.get(id) ?? id;
}

export const SHAPE_META: Record<GraphShapeId, { label: string; description: string }> = {
  random: { label: 'Random', description: 'Edges between random pairs, 3 per node.' },
  layered: {
    label: 'Layered',
    description: 'Tiers of 50; each node depends on 3 nodes of the tier below.',
  },
  chain: { label: 'Chain', description: 'One line: maximum depth, no parallelism.' },
  fanout: { label: 'Fan-out', description: 'One root that every other node depends on.' },
  tree: { label: 'Tree', description: 'Each node depends on one earlier node.' },
  cyclic: { label: 'Cyclic', description: 'Random, plus three planted cycles.' },
};

const msFormat = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 3,
  maximumFractionDigits: 3,
});

/** 12.3456 -> "12.346" (milliseconds, three decimals: the timer resolves microseconds). */
export function formatMs(value: number): string {
  return msFormat.format(value);
}
