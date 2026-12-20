import {
  buildGraph,
  compareStrategies,
  criticalPathAnalysis,
  detectCycle,
} from '@graphforge/algorithms';
import {
  SCHEDULING_STRATEGY_IDS,
  type DurationChange,
  type GraphEdgeInput,
  type GraphInput,
  type VersionComparison,
  type VersionFigures,
} from '@graphforge/shared';

/** Longest list returned for each kind of difference. */
export const COMPARISON_LIST_LIMIT = 500;

export type VersionDiff = Omit<VersionComparison, 'before' | 'after'>;

function figuresOf(data: GraphInput, workers: number): VersionFigures {
  const graph = buildGraph(data);
  const totalWork = data.nodes.reduce((sum, node) => sum + node.duration, 0);
  const base = { nodeCount: data.nodes.length, edgeCount: data.edges.length, totalWork };
  if (detectCycle(graph).hasCycle) {
    return {
      ...base,
      isAcyclic: false,
      criticalPathLength: null,
      criticalPath: null,
      makespan: null,
      bestStrategy: null,
    };
  }
  const critical = criticalPathAnalysis(graph);
  const parallel = SCHEDULING_STRATEGY_IDS.filter((id) => id !== 'sequential');
  const comparison = compareStrategies(graph, workers, [...parallel]);
  const best = comparison.results.find((result) => result.schedule.strategy === comparison.best);
  return {
    ...base,
    isAcyclic: true,
    criticalPathLength: critical.projectDuration,
    criticalPath: critical.criticalPath,
    makespan: best?.metrics.makespan ?? 0,
    bestStrategy: comparison.best ?? null,
  };
}

const edgeKey = (edge: GraphEdgeInput) => JSON.stringify([edge.from, edge.to]);

/**
 * What changed from `before` to `after`: nodes and edges added and removed,
 * durations changed, and how the critical path and the makespan on `workers`
 * workers moved. O(V + E) for the structural part plus one critical-path
 * analysis and three schedules per side.
 */
export function compareGraphs(before: GraphInput, after: GraphInput, workers: number): VersionDiff {
  const durationBefore = new Map(before.nodes.map((node) => [node.id, node.duration]));
  const durationAfter = new Map(after.nodes.map((node) => [node.id, node.duration]));

  const added = after.nodes.filter((node) => !durationBefore.has(node.id)).map((node) => node.id);
  const removed = before.nodes.filter((node) => !durationAfter.has(node.id)).map((node) => node.id);
  const durationChanged: DurationChange[] = [];
  let unchangedCount = 0;
  for (const node of after.nodes) {
    const previous = durationBefore.get(node.id);
    if (previous === undefined) continue;
    if (previous === node.duration) unchangedCount += 1;
    else durationChanged.push({ id: node.id, before: previous, after: node.duration });
  }
  // Largest change first: those are the ones that matter for the schedule.
  durationChanged.sort(
    (a, b) => Math.abs(b.after - b.before) - Math.abs(a.after - a.before) || (a.id < b.id ? -1 : 1),
  );

  const edgesBefore = new Set(before.edges.map(edgeKey));
  const edgesAfter = new Set(after.edges.map(edgeKey));
  const addedEdges = after.edges.filter((edge) => !edgesBefore.has(edgeKey(edge)));
  const removedEdges = before.edges.filter((edge) => !edgesAfter.has(edgeKey(edge)));

  const limit = <T>(list: T[]) => list.slice(0, COMPARISON_LIST_LIMIT);
  return {
    workers,
    figures: { before: figuresOf(before, workers), after: figuresOf(after, workers) },
    nodes: {
      added: limit(added),
      addedCount: added.length,
      removed: limit(removed),
      removedCount: removed.length,
      durationChanged: limit(durationChanged),
      durationChangedCount: durationChanged.length,
      unchangedCount,
    },
    edges: {
      added: limit(addedEdges.map((edge) => ({ from: edge.from, to: edge.to }))),
      addedCount: addedEdges.length,
      removed: limit(removedEdges.map((edge) => ({ from: edge.from, to: edge.to }))),
      removedCount: removedEdges.length,
    },
    listLimit: COMPARISON_LIST_LIMIT,
  };
}
