import {
  compareStrategies,
  criticalPathAnalysis,
  incrementalRebuild,
  inducedSubgraph,
  whatIf,
  workerScaling,
  type Graph,
  type SimulationResult,
} from '@graphforge/algorithms';
import type {
  IncrementalAnalysis,
  IncrementalRequest,
  ScalingAnalysis,
  ScalingRequest,
  SimulateRequest,
  SimulationAnalysis,
  StrategySimulation,
  WhatIfAnalysis,
  WhatIfRequest,
} from '@graphforge/shared';

/**
 * Bridge between the scheduling engine and the HTTP layer. As in the analysis
 * service, this file only calls `@graphforge/algorithms` and reshapes results
 * into the JSON types of `@graphforge/shared`.
 */

function toStrategySimulation(result: SimulationResult): StrategySimulation {
  return {
    strategy: result.schedule.strategy,
    workers: result.schedule.workers,
    metrics: { ...result.metrics },
    workerUsage: result.workerUsage.map((usage) => ({ ...usage })),
    tasks: result.schedule.tasks.map((task) => ({ ...task })),
  };
}

/** @throws GraphError CYCLE_DETECTED if the graph is cyclic. */
export function analyseSimulation(graph: Graph, request: SimulateRequest): SimulationAnalysis {
  const comparison = compareStrategies(graph, request.workers, request.strategies);
  return {
    workers: request.workers,
    results: comparison.results.map(toStrategySimulation),
    // The request schema guarantees at least one strategy, so there is a best one.
    best: comparison.best ?? request.strategies[0]!,
    scaling:
      request.scalingUpTo === undefined
        ? null
        : request.strategies.map((strategy) => ({
            strategy,
            makespans: workerScaling(graph, strategy, request.scalingUpTo!).map(
              (point) => point.makespan,
            ),
          })),
  };
}

/**
 * @throws GraphError VERTEX_NOT_FOUND if a changed node is not in the graph.
 * @throws GraphError CYCLE_DETECTED if the graph is cyclic.
 */
export function analyseIncremental(graph: Graph, request: IncrementalRequest): IncrementalAnalysis {
  const { workers, strategy } = request;
  const result = incrementalRebuild(graph, request.changed, { workers, strategy });
  const { impact, full, incremental } = result;
  const changed = new Set(impact.changed);

  return {
    changed: impact.changed,
    affected: result.rebuildOrder.map((id) => ({
      id,
      duration: graph.getDuration(id),
      reason: changed.has(id) ? 'changed' : 'downstream',
      distance: impact.distanceOf.get(id)!,
    })),
    unaffected: impact.unaffected,
    full: {
      taskCount: graph.vertexCount,
      totalWork: full.metrics.totalWork,
      makespan: full.metrics.makespan,
    },
    incremental: {
      taskCount: impact.affected.length,
      totalWork: incremental.metrics.totalWork,
      makespan: incremental.metrics.makespan,
      criticalPathLength: incremental.metrics.criticalPathLength,
    },
    savings: { ...result.savings },
    workers,
    strategy,
    tasks: incremental.schedule.tasks.map((task) => ({ ...task })),
    highlight: {
      nodes: impact.affected,
      edges: inducedSubgraph(graph, new Set(impact.affected)).edges(),
    },
  };
}

/** Most task differences returned by a what-if analysis. The count is always exact. */
export const DIFFERENCE_LIMIT = 500;

/**
 * @throws GraphError VERTEX_NOT_FOUND if a duration change names a missing node.
 * @throws GraphError CYCLE_DETECTED if the graph is cyclic.
 */
export function analyseWhatIf(graph: Graph, request: WhatIfRequest): WhatIfAnalysis {
  const { scenario } = request;
  const result = whatIf(graph, request.baseline, {
    workers: scenario.workers,
    strategy: scenario.strategy,
    durations: new Map(scenario.durations.map((entry) => [entry.id, entry.duration])),
  });

  // Largest movement first; ties keep graph order (the sort is stable).
  const ranked = [...result.differences].sort(
    (a, b) => Math.abs(b.finishShift) - Math.abs(a.finishShift),
  );

  return {
    baseline: toStrategySimulation(result.baseline),
    modified: toStrategySimulation(result.modified),
    delta: { ...result.delta },
    criticalPath: { ...result.criticalPath },
    changedDurations: result.changedDurations,
    differenceCount: ranked.length,
    differences: ranked.slice(0, DIFFERENCE_LIMIT).map((entry) => ({ ...entry })),
    differenceLimit: DIFFERENCE_LIMIT,
  };
}

/**
 * Makespan of each strategy for every worker count from 1 to `upTo`.
 * Costs `strategies * upTo` schedules, which is why it is a separate request
 * from the simulation: it does not depend on the worker count being viewed.
 *
 * @throws GraphError CYCLE_DETECTED if the graph is cyclic.
 */
export function analyseScaling(graph: Graph, request: ScalingRequest): ScalingAnalysis {
  return {
    upTo: request.upTo,
    series: request.strategies.map((strategy) => ({
      strategy,
      makespans: workerScaling(graph, strategy, request.upTo).map((point) => point.makespan),
    })),
    criticalPathLength: criticalPathAnalysis(graph).projectDuration,
  };
}
