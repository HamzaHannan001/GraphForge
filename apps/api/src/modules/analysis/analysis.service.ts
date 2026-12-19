import {
  bfs,
  criticalPathAnalysis,
  dependencyDepth,
  detectCycle,
  dfs,
  tarjanScc,
  topologicalSortKahn,
  validateGraphData,
  type Graph,
  type GraphData,
} from '@graphforge/algorithms';
import type {
  CriticalPathAnalysis,
  CycleAnalysis,
  GraphHighlight,
  GraphStatistics,
  GraphValidationAnalysis,
  TopologicalSortAnalysis,
  TraversalAlgorithm,
  TraversalAnalysis,
  TraversalNode,
} from '@graphforge/shared';

/**
 * Bridge between the algorithm engine and the HTTP layer.
 *
 * Every function here calls `@graphforge/algorithms` and reshapes the result
 * into the plain JSON structures defined in `@graphforge/shared`. No algorithm
 * logic lives in this file - only conversion (Maps to arrays) and the
 * selection of what the graph view should highlight.
 */

export function analyseValidation(data: GraphData): GraphValidationAnalysis {
  const { valid, issues } = validateGraphData(data);
  return { valid, issues: issues.map((issue) => ({ ...issue })) };
}

/** @throws GraphError VERTEX_NOT_FOUND if `start` is not in the graph. */
export function analyseTraversal(
  graph: Graph,
  algorithm: TraversalAlgorithm,
  start: string,
): TraversalAnalysis {
  let order: string[];
  let parents: Map<string, string | null>;
  let levels: Map<string, number> | null = null;
  let postOrder: string[] | null = null;

  if (algorithm === 'bfs') {
    const result = bfs(graph, start);
    order = result.order;
    parents = result.parents;
    levels = result.levels;
  } else {
    const result = dfs(graph, start);
    order = result.order;
    parents = result.parents;
    postOrder = result.postOrder;
  }

  const nodes: TraversalNode[] = order.map((id, step) => ({
    id,
    step,
    parent: parents.get(id) ?? null,
    level: levels?.get(id) ?? null,
  }));

  const highlight: GraphHighlight = {
    nodes: order,
    edges: nodes.flatMap((node) =>
      node.parent === null ? [] : [{ from: node.parent, to: node.id }],
    ),
  };

  return { algorithm, start, order, postOrder, nodes, highlight };
}

export function analyseTopologicalSort(graph: Graph): TopologicalSortAnalysis {
  const { hasCycle, order, unprocessed } = topologicalSortKahn(graph);
  return { hasCycle, order, unprocessed };
}

export function analyseCycles(graph: Graph): CycleAnalysis {
  const { hasCycle, cycle } = detectCycle(graph);
  const scc = tarjanScc(graph);

  // Highlight every node that takes part in a circular dependency, and every
  // edge that runs between two nodes of the same cyclic component.
  const cyclicComponentIds = new Set(
    scc.cyclicComponents.map((component) => scc.componentOf.get(component[0]!)!),
  );
  const highlight: GraphHighlight = {
    nodes: scc.cyclicComponents.flat(),
    edges: graph.edges().filter(({ from, to }) => {
      const component = scc.componentOf.get(from)!;
      return cyclicComponentIds.has(component) && component === scc.componentOf.get(to);
    }),
  };

  return {
    hasCycle,
    cycle,
    components: scc.components,
    cyclicComponents: scc.cyclicComponents,
    highlight,
  };
}

/** @throws GraphError CYCLE_DETECTED if the graph is cyclic. */
export function analyseCriticalPath(graph: Graph): CriticalPathAnalysis {
  const result = criticalPathAnalysis(graph);
  const path = result.criticalPath;
  return {
    projectDuration: result.projectDuration,
    tasks: result.tasks.map((task) => ({ ...task })),
    criticalTasks: result.criticalTasks,
    criticalPath: path,
    highlight: {
      nodes: path,
      edges: path.slice(1).map((to, index) => ({ from: path[index]!, to })),
    },
  };
}

export function analyseStatistics(graph: Graph): GraphStatistics {
  return analyseOverview(graph).statistics;
}

/**
 * Statistics plus the dependency levels (`levels[d]` = tasks of depth d), which
 * the graph view uses to place each task below all of its prerequisites.
 * `levels` is `null` for a cyclic graph, where depth is undefined.
 */
export function analyseOverview(graph: Graph): {
  statistics: GraphStatistics;
  levels: string[][] | null;
} {
  const vertices = graph.vertices();
  const withPrerequisite = new Set<string>();
  let totalDuration = 0;
  let sinkCount = 0;

  for (const vertex of vertices) {
    totalDuration += graph.getDuration(vertex);
    const dependents = graph.getNeighbours(vertex);
    if (dependents.length === 0) sinkCount += 1;
    for (const dependent of dependents) withPrerequisite.add(dependent);
  }

  const cyclicComponentCount = tarjanScc(graph).cyclicComponents.length;
  const isAcyclic = cyclicComponentCount === 0;
  const depth = isAcyclic ? dependencyDepth(graph) : null;

  const statistics: GraphStatistics = {
    nodeCount: graph.vertexCount,
    edgeCount: graph.edgeCount,
    totalDuration,
    isAcyclic,
    cyclicComponentCount,
    maxDepth: depth?.maxDepth ?? null,
    averageDepth: depth?.averageDepth ?? null,
    sourceCount: vertices.length - withPrerequisite.size,
    sinkCount,
  };
  return { statistics, levels: depth?.levels ?? null };
}
