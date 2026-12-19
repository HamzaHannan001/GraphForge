import type { Graph } from '../graph/graph';
import type { VertexId } from '../graph/types';
import { scheduleForWorkerCounts, scheduleTasks } from './scheduler';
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

  // Critical path length by the forward pass of critical path analysis. The
  // schedule lists tasks in the order they were started, which is a
  // topological order (a task starts only after its prerequisites finished),
  // so no second sort is needed. Summing in this direction gives exactly the
  // number criticalPathAnalysis reports, and never more than the makespan:
  // every scheduled finish is at least the task's earliest possible finish.
  const earliestStart = new Map<VertexId, number>();
  let criticalPathLength = 0;
  for (const task of tasks) {
    const finish = (earliestStart.get(task.id) ?? 0) + task.duration;
    if (finish > criticalPathLength) criticalPathLength = finish;
    for (const dependent of graph.getNeighbours(task.id)) {
      if (finish > (earliestStart.get(dependent) ?? 0)) earliestStart.set(dependent, finish);
    }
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

  // On paper these three always hold: lowerBound <= makespan,
  // totalWork <= workers * makespan and so speed-up <= workers. totalWork is
  // summed in a different order from the makespan, though, so in floating
  // point it can come out one bit too large (0.1 + 0.2 + 0.3 against
  // 0.3 + 0.2 + 0.1). The limits are applied so that rounding cannot produce
  // a utilisation above 1, negative idle time or a bound above the makespan.
  const lowerBound = Math.min(makespan, Math.max(criticalPathLength, totalWork / workers));

  return {
    schedule,
    workerUsage,
    metrics: {
      makespan,
      totalWork,
      criticalPathLength,
      lowerBound,
      gapToLowerBound: lowerBound > 0 ? Math.max(0, makespan - lowerBound) / lowerBound : 0,
      speedup: makespan > 0 ? Math.min(workers, totalWork / makespan) : 1,
      utilization: makespan > 0 ? Math.min(1, totalWork / (workers * makespan)) : 0,
      totalIdleTime: Math.max(0, workers * makespan - totalWork),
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
    // Shorter by more than rounding: equal schedules summed in different
    // orders must count as a tie, which the first listed strategy wins.
    if (best === null || isClearlyLess(result.metrics.makespan, best.metrics.makespan)) {
      best = result;
    }
  }
  return { results, best: best?.schedule.strategy ?? null };
}

/**
 * Relative size of the rounding error allowed when two times that are equal on
 * paper were summed in different orders. Far below any real difference: at a
 * makespan of one billion it is a thousandth of a time unit.
 */
const ROUNDING = 1e-12;

/** True if `a` is less than `b` by more than rounding error. */
export function isClearlyLess(a: number, b: number): boolean {
  return b - a > ROUNDING * Math.max(Math.abs(a), Math.abs(b));
}

/** `b - a`, or exactly 0 when the two differ only by rounding error. */
export function differenceOf(a: number, b: number): number {
  return isClearlyLess(a, b) || isClearlyLess(b, a) ? b - a : 0;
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
  const counts = Array.from({ length: Math.max(0, maxWorkers) }, (_, index) => index + 1);
  // One preparation for all worker counts; see scheduleForWorkerCounts.
  for (const schedule of scheduleForWorkerCounts(graph, strategy, counts)) {
    const { makespan } = schedule;
    // Never above the number of workers used; see simulateSchedule.
    const speedup = makespan > 0 ? Math.min(schedule.workers, totalWork / makespan) : 1;
    points.push({ workers: points.length + 1, makespan, speedup });
  }
  return points;
}
