export type * from './graph/types';
export { GraphError, type GraphErrorCode } from './graph/errors';
export { Graph } from './graph/graph';
export { Queue } from './traversal/queue';
export { bfs, bfsAll, isReachable, type BfsAllResult, type BfsResult } from './traversal/bfs';
export { dfs, dfsAll, type DfsAllResult, type DfsResult } from './traversal/dfs';
export type { TopologicalSortResult } from './sorting/types';
export { topologicalSortKahn, type KahnResult } from './sorting/kahn';
export { topologicalSortDfs } from './sorting/dfs-topological';
export { isValidTopologicalOrder } from './sorting/verify';
export { detectCycle, type CycleDetectionResult } from './cycle-detection/detect-cycle';
export { tarjanScc, type SccResult } from './scc/tarjan';
export {
  criticalPathAnalysis,
  type CriticalPathResult,
  type TaskTiming,
} from './optimization/critical-path';
export { dependencyDepth, type DependencyDepthResult } from './optimization/dependency-depth';
export { PriorityQueue } from './scheduling/priority-queue';
export {
  remainingPathLengths,
  scheduleForWorkerCounts,
  scheduleTasks,
} from './scheduling/scheduler';
export { findScheduleViolations } from './scheduling/verify';
export {
  compareStrategies,
  simulateSchedule,
  workerScaling,
  type ScalingPoint,
  type SimulationMetrics,
  type SimulationResult,
  type StrategyComparison,
  type WorkerUsage,
} from './scheduling/simulation';
export {
  SCHEDULING_STRATEGIES,
  type ScheduleOptions,
  type ScheduleResult,
  type ScheduledTask,
  type SchedulingStrategy,
} from './scheduling/types';
export {
  impactAnalysis,
  incrementalRebuild,
  inducedSubgraph,
  type ImpactResult,
  type IncrementalRebuildResult,
  type RebuildSavings,
} from './incremental/incremental-rebuild';
export {
  whatIf,
  withDurations,
  type Scenario,
  type ScenarioDelta,
  type TaskDifference,
  type WhatIfResult,
} from './scenario/what-if';
export {
  buildGraph,
  validateGraphData,
  type GraphIssue,
  type GraphIssueCode,
  type GraphValidationResult,
} from './graph/validation';
