import type { z } from 'zod';
import type { schedulingStrategySchema } from '../schemas/optimizer';
import type { GraphHighlight } from './analysis';

export type SchedulingStrategyId = z.infer<typeof schedulingStrategySchema>;

/** One bar of the timeline: a task on a worker between two times. */
export interface SimulationTask {
  id: string;
  /** Worker index, from 0. */
  worker: number;
  duration: number;
  /** When the task's prerequisites had all finished. */
  readyAt: number;
  start: number;
  finish: number;
}

export interface SimulationMetricsInfo {
  makespan: number;
  /** Sum of all durations: the time one worker needs. */
  totalWork: number;
  /** The makespan with unlimited workers. */
  criticalPathLength: number;
  /** max(criticalPathLength, totalWork / workers): no schedule can be faster. */
  lowerBound: number;
  /** (makespan - lowerBound) / lowerBound. 0 means provably optimal. */
  gapToLowerBound: number;
  /** totalWork / makespan. */
  speedup: number;
  /** Share of worker time spent working, 0 to 1. */
  utilization: number;
  totalIdleTime: number;
  averageWaitTime: number;
  maxWaitTime: number;
  peakParallelism: number;
}

export interface WorkerUsageInfo {
  worker: number;
  taskCount: number;
  busyTime: number;
  idleTime: number;
  utilization: number;
}

export interface StrategySimulation {
  strategy: SchedulingStrategyId;
  /** Workers available to this strategy (always 1 for `sequential`). */
  workers: number;
  metrics: SimulationMetricsInfo;
  /** Workers 0 .. min(workers, tasks) - 1; unused extra workers are omitted. */
  workerUsage: WorkerUsageInfo[];
  /** Every task, in the order the scheduler started them. */
  tasks: SimulationTask[];
}

export interface ScalingSeries {
  strategy: SchedulingStrategyId;
  /** `makespans[i]` is the makespan with `i + 1` workers. */
  makespans: number[];
}

export interface SimulationAnalysis {
  /** Worker count requested. */
  workers: number;
  results: StrategySimulation[];
  /** Strategy with the smallest makespan; on a tie, the first one requested. */
  best: SchedulingStrategyId;
  /** Present only when `scalingUpTo` was requested. */
  scaling: ScalingSeries[] | null;
}

export interface IncrementalNode {
  id: string;
  duration: number;
  /** `changed`: named in the request. `downstream`: depends on a changed node. */
  reason: 'changed' | 'downstream';
  /** Fewest dependency steps from a changed node (0 for a changed node). */
  distance: number;
}

export interface IncrementalAnalysis {
  /** The changed nodes, de-duplicated, in graph order. */
  changed: string[];
  /** Every node that must be rebuilt, in a valid rebuild order. */
  affected: IncrementalNode[];
  /** Ids of nodes whose previous result can be reused. */
  unaffected: string[];
  full: {
    taskCount: number;
    totalWork: number;
    /** Makespan of a full build with the requested workers and strategy. */
    makespan: number;
  };
  incremental: {
    taskCount: number;
    totalWork: number;
    /** Makespan of rebuilding only the affected nodes. */
    makespan: number;
    criticalPathLength: number;
  };
  savings: {
    /** Tasks that do not need to run. */
    tasksSkipped: number;
    /** full.totalWork - incremental.totalWork. */
    workSaved: number;
    /** full.makespan - incremental.makespan. */
    timeSaved: number;
    /** timeSaved / full.makespan, 0 to 1. 0 when the full makespan is 0. */
    timeSavedFraction: number;
  };
  workers: number;
  strategy: SchedulingStrategyId;
  /** Timeline of the incremental rebuild. */
  tasks: SimulationTask[];
  /** The affected nodes and the dependencies between them. */
  highlight: GraphHighlight;
}

/** How one task differs between the baseline and the scenario schedule. */
export interface TaskDifferenceInfo {
  id: string;
  durationBefore: number;
  durationAfter: number;
  startBefore: number;
  startAfter: number;
  finishBefore: number;
  finishAfter: number;
  workerBefore: number;
  workerAfter: number;
  /** finishAfter - finishBefore: negative when the task now finishes earlier. */
  finishShift: number;
}

export interface WhatIfAnalysis {
  baseline: StrategySimulation;
  modified: StrategySimulation;
  /** Modified minus baseline. A negative makespan is an improvement. */
  delta: {
    makespan: number;
    /** Makespan change as a fraction of the baseline makespan. */
    makespanFraction: number;
    totalWork: number;
    criticalPathLength: number;
    speedup: number;
    utilization: number;
    totalIdleTime: number;
  };
  criticalPath: { before: string[]; after: string[]; changed: boolean };
  /** Tasks whose duration really differs from the stored graph. */
  changedDurations: string[];
  /** Number of tasks scheduled differently (duration, start, finish or worker). */
  differenceCount: number;
  /**
   * The tasks scheduled differently, largest finish shift first. At most
   * `differenceLimit` are listed; `differenceCount` is the full number.
   */
  differences: TaskDifferenceInfo[];
  differenceLimit: number;
}

/** Result of `POST /api/graphs/:id/scaling`. */
export interface ScalingAnalysis {
  /** Largest worker count reported. */
  upTo: number;
  series: ScalingSeries[];
  /** The makespan no number of workers can go below. */
  criticalPathLength: number;
}
