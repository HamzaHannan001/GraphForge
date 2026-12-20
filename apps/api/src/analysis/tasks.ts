import { buildGraph } from '@graphforge/algorithms';
import type {
  GraphBenchmarkRequest,
  GraphInput,
  IncrementalRequest,
  ScalingRequest,
  SimulateRequest,
  TraversalAlgorithm,
  WhatIfRequest,
} from '@graphforge/shared';
import {
  analyseCriticalPath,
  analyseCycles,
  analyseOverview,
  analyseTopologicalSort,
  analyseTraversal,
  analyseValidation,
} from '../modules/analysis/analysis.service';
import { benchmarkGraph } from '../modules/benchmarks/benchmarks.service';
import { compareGraphs } from '../modules/versions/compare.service';
import {
  analyseIncremental,
  analyseScaling,
  analyseSimulation,
  analyseWhatIf,
} from '../modules/optimizer/optimizer.service';

/**
 * One unit of CPU work on a stored graph. Plain data only, so a task can be
 * posted to a worker thread (structured clone) as well as run in-process.
 */
export type AnalysisTask =
  | { kind: 'validate'; graph: GraphInput }
  | { kind: 'traverse'; graph: GraphInput; algorithm: TraversalAlgorithm; start: string }
  | { kind: 'topological-sort'; graph: GraphInput }
  | { kind: 'cycles'; graph: GraphInput }
  | { kind: 'critical-path'; graph: GraphInput }
  | { kind: 'simulate'; graph: GraphInput; request: SimulateRequest }
  | { kind: 'scaling'; graph: GraphInput; request: ScalingRequest }
  | { kind: 'incremental'; graph: GraphInput; request: IncrementalRequest }
  | { kind: 'what-if'; graph: GraphInput; request: WhatIfRequest }
  | { kind: 'benchmark'; graph: GraphInput; request: GraphBenchmarkRequest }
  | { kind: 'compare'; before: GraphInput; after: GraphInput; workers: number };

/** Runs a task with the analysis services. The same code runs inline and in workers. */
export function executeAnalysis(task: AnalysisTask): unknown {
  switch (task.kind) {
    case 'validate': {
      const validation = analyseValidation(task.graph);
      const overview = validation.valid ? analyseOverview(buildGraph(task.graph)) : null;
      return {
        ...validation,
        statistics: overview?.statistics ?? null,
        levels: overview?.levels ?? null,
      };
    }
    case 'traverse':
      return analyseTraversal(buildGraph(task.graph), task.algorithm, task.start);
    case 'topological-sort':
      return analyseTopologicalSort(buildGraph(task.graph));
    case 'cycles':
      return analyseCycles(buildGraph(task.graph));
    case 'critical-path':
      return analyseCriticalPath(buildGraph(task.graph));
    case 'simulate':
      return analyseSimulation(buildGraph(task.graph), task.request);
    case 'scaling':
      return analyseScaling(buildGraph(task.graph), task.request);
    case 'incremental':
      return analyseIncremental(buildGraph(task.graph), task.request);
    case 'what-if':
      return analyseWhatIf(buildGraph(task.graph), task.request);
    case 'benchmark':
      return benchmarkGraph(task.graph, task.request);
    case 'compare':
      return compareGraphs(task.before, task.after, task.workers);
  }
}
