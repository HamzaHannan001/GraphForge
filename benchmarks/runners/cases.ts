import {
  bfsAll,
  buildGraph,
  criticalPathAnalysis,
  dependencyDepth,
  detectCycle,
  dfsAll,
  incrementalRebuild,
  scheduleTasks,
  tarjanScc,
  topologicalSortDfs,
  topologicalSortKahn,
  type Graph,
  type GraphData,
} from '@graphforge/algorithms';

/** Workers used by the scheduling and incremental cases. */
export const BENCHMARK_WORKERS = 8;

export interface BenchmarkInput {
  data: GraphData;
  graph: Graph;
  /** Whether the graph contains a circular dependency (known from how it was generated). */
  cyclic: boolean;
}

export interface BenchmarkCase {
  /** Stable identifier used in result files. */
  id: string;
  /** Complexity claimed in docs/complexity-analysis.md, recorded next to the measurement. */
  expected: string;
  /** False for algorithms that reject cyclic graphs; they are skipped on cyclic shapes. */
  acceptsCyclic: boolean;
  run: (input: BenchmarkInput) => unknown;
  /**
   * A cheap check that the timed call really did the work. Returns a
   * description of the problem, or null when the result is as expected.
   * A benchmark of a function that returns the wrong answer is worthless.
   */
  verify: (result: unknown, input: BenchmarkInput) => string | null;
}

const expectLength = (actual: number, expected: number, what: string) =>
  actual === expected ? null : `${what}: expected ${expected}, got ${actual}`;

function scheduleCase(strategy: 'fifo' | 'critical-path-first' | 'longest-processing-time') {
  return {
    id: `schedule-${strategy}`,
    expected: 'O(V log V + E)',
    acceptsCyclic: false,
    run: ({ graph }: BenchmarkInput) =>
      scheduleTasks(graph, { strategy, workers: BENCHMARK_WORKERS }),
    verify: (result: unknown, { graph }: BenchmarkInput) =>
      expectLength(
        (result as ReturnType<typeof scheduleTasks>).tasks.length,
        graph.vertexCount,
        'scheduled tasks',
      ),
  } satisfies BenchmarkCase;
}

export const BENCHMARK_CASES: readonly BenchmarkCase[] = [
  {
    id: 'build-graph',
    expected: 'O(V + E)',
    acceptsCyclic: true,
    run: ({ data }) => buildGraph(data),
    verify: (result, { data }) =>
      expectLength((result as Graph).edgeCount, data.edges.length, 'edges'),
  },
  {
    id: 'bfs',
    expected: 'O(V + E)',
    acceptsCyclic: true,
    run: ({ graph }) => bfsAll(graph),
    verify: (result, { graph }) =>
      expectLength(
        (result as ReturnType<typeof bfsAll>).order.length,
        graph.vertexCount,
        'visited',
      ),
  },
  {
    id: 'dfs',
    expected: 'O(V + E)',
    acceptsCyclic: true,
    run: ({ graph }) => dfsAll(graph),
    verify: (result, { graph }) =>
      expectLength(
        (result as ReturnType<typeof dfsAll>).order.length,
        graph.vertexCount,
        'visited',
      ),
  },
  {
    id: 'topological-kahn',
    expected: 'O(V + E)',
    acceptsCyclic: true,
    run: ({ graph }) => topologicalSortKahn(graph),
    verify: (result, { cyclic, graph }) => {
      const sorted = result as ReturnType<typeof topologicalSortKahn>;
      if (sorted.hasCycle !== cyclic) return `hasCycle should be ${cyclic}`;
      return cyclic ? null : expectLength(sorted.order.length, graph.vertexCount, 'order');
    },
  },
  {
    id: 'topological-dfs',
    expected: 'O(V + E)',
    acceptsCyclic: true,
    run: ({ graph }) => topologicalSortDfs(graph),
    verify: (result, { cyclic, graph }) => {
      const sorted = result as ReturnType<typeof topologicalSortDfs>;
      if (sorted.hasCycle !== cyclic) return `hasCycle should be ${cyclic}`;
      return cyclic ? null : expectLength(sorted.order.length, graph.vertexCount, 'order');
    },
  },
  {
    id: 'cycle-detection',
    expected: 'O(V + E)',
    acceptsCyclic: true,
    run: ({ graph }) => detectCycle(graph),
    verify: (result, { cyclic }) =>
      (result as ReturnType<typeof detectCycle>).hasCycle === cyclic
        ? null
        : `hasCycle should be ${cyclic}`,
  },
  {
    id: 'tarjan-scc',
    expected: 'O(V + E)',
    acceptsCyclic: true,
    run: ({ graph }) => tarjanScc(graph),
    verify: (result, { cyclic, graph }) => {
      const scc = result as ReturnType<typeof tarjanScc>;
      if (scc.componentOf.size !== graph.vertexCount) return 'not every vertex has a component';
      return scc.cyclicComponents.length > 0 === cyclic
        ? null
        : `cyclic components should ${cyclic ? '' : 'not '}exist`;
    },
  },
  {
    id: 'critical-path',
    expected: 'O(V + E)',
    acceptsCyclic: false,
    run: ({ graph }) => criticalPathAnalysis(graph),
    verify: (result, { graph }) =>
      expectLength(
        (result as ReturnType<typeof criticalPathAnalysis>).tasks.length,
        graph.vertexCount,
        'timed tasks',
      ),
  },
  {
    id: 'dependency-depth',
    expected: 'O(V + E)',
    acceptsCyclic: false,
    run: ({ graph }) => dependencyDepth(graph),
    verify: (result, { graph }) =>
      expectLength(
        (result as ReturnType<typeof dependencyDepth>).depthOf.size,
        graph.vertexCount,
        'depths',
      ),
  },
  scheduleCase('fifo'),
  scheduleCase('critical-path-first'),
  scheduleCase('longest-processing-time'),
  {
    // The first node changes. In every acyclic shape used here it is a root, so
    // a large part of the graph is usually affected (all of it for the chain
    // and fan-out shapes).
    id: 'incremental-rebuild',
    expected: 'O(V log V + E)',
    acceptsCyclic: false,
    run: ({ graph, data }) =>
      incrementalRebuild(graph, data.nodes.length > 0 ? [data.nodes[0]!.id] : [], {
        strategy: 'critical-path-first',
        workers: BENCHMARK_WORKERS,
      }),
    verify: (result, { graph }) => {
      const { impact } = result as ReturnType<typeof incrementalRebuild>;
      return expectLength(
        impact.affected.length + impact.unaffected.length,
        graph.vertexCount,
        'affected + unaffected',
      );
    },
  },
];
