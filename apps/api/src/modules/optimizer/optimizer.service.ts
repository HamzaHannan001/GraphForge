import {
  compareStrategies,
  workerScaling,
  type Graph,
  type SimulationResult,
} from '@graphforge/algorithms';
import type { SimulateRequest, SimulationAnalysis, StrategySimulation } from '@graphforge/shared';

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
