import type { Graph } from '../graph/graph';
import { topologicalSortKahn } from '../sorting/kahn';
import { remainingPathLengths, scheduleTasks } from './scheduler';
import {
  SCHEDULING_STRATEGIES,
  type ScheduleOptions,
  type ScheduleResult,
  type SchedulingStrategy,
} from './types';

export interface WorkerUsage {
  readonly worker: number;
  readonly taskCount: number;
  /** Total time spent running tasks. */
  readonly busyTime: number;
  /** makespan - busyTime. */
  readonly idleTime: number;
  /** busyTime / makespan, between 0 and 1. 0 when the makespan is 0. */
  readonly utilization: number;
}

export interface SimulationMetrics {
  /** Time at which the last task finishes. */
  readonly makespan: number;
  /** Sum of all durations: the makespan on a single worker. */
  readonly totalWork: number;
  /** Longest chain of dependent work: the makespan with unlimited workers. */
  readonly criticalPathLength: number;
  /** max(criticalPathLength, totalWork / workers). No schedule can finish sooner. */
  readonly lowerBound: number;
  /**
   * (makespan - lowerBound) / lowerBound: how far the schedule is above the
   * bound, as a fraction. 0 means provably optimal. A positive value does not
   * mean a better schedule exists - the bound is not always reachable.
   */
  readonly gapToLowerBound: number;
  /** totalWork / makespan: how many times faster than one worker. 1 when the makespan is 0. */
  readonly speedup: number;
  /** totalWork / (workers * makespan): the share of worker time spent working. */
  readonly utilization: number;
  /** workers * makespan - totalWork. */
  readonly totalIdleTime: number;
  /** Mean time a task spent ready but not yet started. */
  readonly averageWaitTime: number;
  readonly maxWaitTime: number;
  /** Largest number of tasks (of non-zero duration) running at the same moment. */
  readonly peakParallelism: number;
}

export interface SimulationResult {
  readonly schedule: ScheduleResult;
  readonly metrics: SimulationMetrics;
  /**
   * One entry per worker that could be used: workers 0 .. min(workers, tasks) - 1.
   * Workers beyond the number of tasks are never used and are left out.
   */
  readonly workerUsage: WorkerUsage[];
}

/**
 * Runs the scheduler and measures the schedule it produces.
 *
 * Time: O(V log V + E) - the schedule itself, an O(V + E) pass for the
 *       critical path length, and a sort of the 2V start/finish events for the
 *       peak parallelism.
 * Auxiliary space: O(V + min(workers, V)).
 *
 * @throws GraphError CYCLE_DETECTED / INVALID_ARGUMENT, as `scheduleTasks`.
 */
export function simulateSchedule(graph: Graph, options: ScheduleOptions): SimulationResult {
  const schedule = scheduleTasks(graph, options);
  const { makespan, workers, tasks } = schedule;

  const order = topologicalSortKahn(graph).order;
  let criticalPathLength = 0;
  for (const length of remainingPathLengths(graph, order).values()) {
    if (length > criticalPathLength) criticalPathLength = length;
  }

  const listed = Math.min(workers, tasks.length);
  const busy = new Array<number>(listed).fill(0);
  const counts = new Array<number>(listed).fill(0);
  let totalWork = 0;
  let waitSum = 0;
  let maxWaitTime = 0;

  for (const task of tasks) {
    totalWork += task.duration;
    busy[task.worker]! += task.duration;
    counts[task.worker]! += 1;
    const wait = task.start - task.readyAt;
    waitSum += wait;
    if (wait > maxWaitTime) maxWaitTime = wait;
  }

  const workerUsage: WorkerUsage[] = busy.map((busyTime, worker) => ({
    worker,
    taskCount: counts[worker]!,
    busyTime,
    idleTime: makespan - busyTime,
    utilization: makespan > 0 ? busyTime / makespan : 0,
  }));

  const lowerBound = Math.max(criticalPathLength, totalWork / workers);

  return {
    schedule,
    workerUsage,
    metrics: {
      makespan,
      totalWork,
      criticalPathLength,
      lowerBound,
      gapToLowerBound: lowerBound > 0 ? Math.max(0, makespan - lowerBound) / lowerBound : 0,
      speedup: makespan > 0 ? totalWork / makespan : 1,
      utilization: makespan > 0 ? totalWork / (workers * makespan) : 0,
      totalIdleTime: workers * makespan - totalWork,
      averageWaitTime: tasks.length > 0 ? waitSum / tasks.length : 0,
      maxWaitTime,
      peakParallelism: peakParallelism(schedule),
    },
  };
}

/**
 * Sweep line over start (+1) and finish (-1) events in time order. At equal
 * times a finish is counted before a start, because a worker that finishes a
 * task at time t can begin the next one at t without the two overlapping.
 */
function peakParallelism(schedule: ScheduleResult): number {
  const events: { time: number; change: number }[] = [];
  for (const task of schedule.tasks) {
    if (task.duration > 0) {
      events.push({ time: task.start, change: 1 }, { time: task.finish, change: -1 });
    }
  }
  events.sort((a, b) => a.time - b.time || a.change - b.change);
  let running = 0;
  let peak = 0;
  for (const event of events) {
    running += event.change;
    if (running > peak) peak = running;
  }
  return peak;
}

export interface StrategyComparison {
  readonly results: SimulationResult[];
  /**
   * The strategy with the smallest makespan; on a tie, the one listed first.
   * `null` when no strategy was requested.
   */
  readonly best: SchedulingStrategy | null;
}

/**
 * Simulates several strategies on the same graph and worker count.
 * Time: O(S * (V log V + E)) for S strategies.
 */
export function compareStrategies(
  graph: Graph,
  workers: number,
  strategies: readonly SchedulingStrategy[] = SCHEDULING_STRATEGIES,
): StrategyComparison {
  const results = strategies.map((strategy) => simulateSchedule(graph, { strategy, workers }));
  let best: SimulationResult | null = null;
  for (const result of results) {
    if (best === null || result.metrics.makespan < best.metrics.makespan) best = result;
  }
  return { results, best: best?.schedule.strategy ?? null };
}

export interface ScalingPoint {
  readonly workers: number;
  readonly makespan: number;
  /** totalWork / makespan. */
  readonly speedup: number;
}

/**
 * Makespan of one strategy for every worker count from 1 to `maxWorkers`:
 * shows where adding workers stops helping (the makespan can never drop below
 * the critical path length).
 *
 * Adding a worker does not always help: list scheduling is subject to
 * Graham's scheduling anomalies, so the curve is not guaranteed to be
 * monotonic.
 *
 * Time: O(maxWorkers * (V log V + E)).
 */
export function workerScaling(
  graph: Graph,
  strategy: SchedulingStrategy,
  maxWorkers: number,
): ScalingPoint[] {
  const points: ScalingPoint[] = [];
  let totalWork = 0;
  for (const vertex of graph.vertices()) totalWork += graph.getDuration(vertex);
  for (let workers = 1; workers <= maxWorkers; workers++) {
    const { makespan } = scheduleTasks(graph, { strategy, workers });
    points.push({ workers, makespan, speedup: makespan > 0 ? totalWork / makespan : 1 });
  }
  return points;
}
