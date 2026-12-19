import type { VertexId } from '../graph/types';

/**
 * How the scheduler chooses among tasks that are ready to run.
 *
 *  - `sequential`: one worker, tasks in topological order. The baseline.
 *  - `fifo`: the task that became ready first runs first.
 *  - `critical-path-first`: the task with the longest chain of work still
 *    depending on it (itself included) runs first.
 *  - `longest-processing-time`: the task with the largest duration runs first.
 */
export type SchedulingStrategy =
  'sequential' | 'fifo' | 'critical-path-first' | 'longest-processing-time';

export const SCHEDULING_STRATEGIES: readonly SchedulingStrategy[] = [
  'sequential',
  'fifo',
  'critical-path-first',
  'longest-processing-time',
];

export interface ScheduleOptions {
  strategy: SchedulingStrategy;
  /** Number of identical workers (integer >= 1). Ignored by `sequential`, which uses one. */
  workers: number;
}

export interface ScheduledTask {
  readonly id: VertexId;
  /** Index of the worker that runs the task, from 0. */
  readonly worker: number;
  readonly duration: number;
  /** When all prerequisites had finished (0 for a task without prerequisites). */
  readonly readyAt: number;
  readonly start: number;
  /** start + duration. */
  readonly finish: number;
}

export interface ScheduleResult {
  readonly strategy: SchedulingStrategy;
  /** Workers actually available to the schedule (1 for `sequential`). */
  readonly workers: number;
  /** Time at which the last task finishes. 0 for an empty graph. */
  readonly makespan: number;
  /** Every task exactly once, in the order the scheduler started them. */
  readonly tasks: ScheduledTask[];
  /** The same assignments, by task id. */
  readonly taskOf: Map<VertexId, ScheduledTask>;
}
