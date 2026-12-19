import { GraphError } from '../graph/errors';
import { Graph } from '../graph/graph';
import type { VertexId } from '../graph/types';
import { criticalPathAnalysis } from '../optimization/critical-path';
import { differenceOf, simulateSchedule, type SimulationResult } from '../scheduling/simulation';
import type { ScheduleOptions } from '../scheduling/types';

/** A build configuration to try: workers, strategy and, optionally, changed task durations. */
export interface Scenario extends ScheduleOptions {
  /** New durations for some tasks. Tasks not named keep their duration. */
  readonly durations?: ReadonlyMap<VertexId, number>;
}

/** How one task differs between the two schedules. */
export interface TaskDifference {
  readonly id: VertexId;
  readonly durationBefore: number;
  readonly durationAfter: number;
  readonly startBefore: number;
  readonly startAfter: number;
  readonly finishBefore: number;
  readonly finishAfter: number;
  readonly workerBefore: number;
  readonly workerAfter: number;
  /** finishAfter - finishBefore: negative when the task now finishes earlier. */
  readonly finishShift: number;
}

/** Modified minus baseline, for each headline metric. Negative makespan is an improvement. */
export interface ScenarioDelta {
  readonly makespan: number;
  /** makespan change as a fraction of the baseline makespan. 0 when that is 0. */
  readonly makespanFraction: number;
  readonly totalWork: number;
  readonly criticalPathLength: number;
  readonly speedup: number;
  readonly utilization: number;
  readonly totalIdleTime: number;
}

export interface WhatIfResult {
  readonly baseline: SimulationResult;
  readonly modified: SimulationResult;
  readonly delta: ScenarioDelta;
  readonly criticalPath: {
    readonly before: VertexId[];
    readonly after: VertexId[];
    /** True when the longest chain goes through different tasks. */
    readonly changed: boolean;
  };
  /** Tasks whose duration really differs from the original, in graph order. */
  readonly changedDurations: VertexId[];
  /**
   * Every task whose duration, start, finish or worker differs between the two
   * schedules, in graph order. Tasks that are scheduled identically are left out.
   */
  readonly differences: TaskDifference[];
}

/**
 * A copy of `graph` with some durations replaced. The original is not modified.
 * Vertex and edge order are preserved, so tie-breaking in the scheduler is
 * the same for both graphs.
 *
 * Time O(V + E), space O(V + E).
 *
 * @throws GraphError VERTEX_NOT_FOUND if an override names a missing vertex.
 * @throws GraphError INVALID_DURATION if a new duration is negative or not finite.
 */
export function withDurations(graph: Graph, durations: ReadonlyMap<VertexId, number>): Graph {
  for (const id of durations.keys()) {
    if (!graph.hasVertex(id)) {
      throw new GraphError('VERTEX_NOT_FOUND', `Vertex "${id}" does not exist`);
    }
  }
  const copy = new Graph();
  for (const vertex of graph.vertices()) {
    copy.addVertex(vertex, durations.get(vertex) ?? graph.getDuration(vertex));
  }
  for (const vertex of graph.vertices()) {
    for (const dependent of graph.getNeighbours(vertex)) copy.addEdge(vertex, dependent);
  }
  return copy;
}

/**
 * What-if analysis: schedules the graph twice, once as it is (`baseline`) and
 * once with a different worker count, strategy and/or task durations
 * (`scenario`), and reports what changed.
 *
 * Nothing is estimated: both schedules are produced by the same scheduler, so
 * the differences are exact for the model.
 *
 * Note that a change which looks like an improvement can make the schedule
 * longer. List scheduling is subject to Graham's anomalies: adding a worker
 * or shortening a task changes which tasks compete at each moment, and the
 * greedy choice can turn out worse. The result reports what actually happens.
 *
 * Time: O(V log V + E) - two schedules, two critical path passes and one
 *       pass over the tasks.
 * Auxiliary space: O(V + E) for the modified copy of the graph.
 *
 * @throws GraphError CYCLE_DETECTED if the graph is cyclic.
 * @throws GraphError VERTEX_NOT_FOUND / INVALID_DURATION, as `withDurations`.
 * @throws GraphError INVALID_ARGUMENT for an invalid worker count.
 */
export function whatIf(graph: Graph, baseline: ScheduleOptions, scenario: Scenario): WhatIfResult {
  const modifiedGraph =
    scenario.durations === undefined ? graph : withDurations(graph, scenario.durations);

  const before = simulateSchedule(graph, baseline);
  const after = simulateSchedule(modifiedGraph, {
    strategy: scenario.strategy,
    workers: scenario.workers,
  });

  const pathBefore = criticalPathAnalysis(graph).criticalPath;
  const pathAfter =
    modifiedGraph === graph ? pathBefore : criticalPathAnalysis(modifiedGraph).criticalPath;

  const changedDurations: VertexId[] = [];
  const differences: TaskDifference[] = [];
  for (const id of graph.vertices()) {
    const old = before.schedule.taskOf.get(id)!;
    const now = after.schedule.taskOf.get(id)!;
    if (old.duration !== now.duration) changedDurations.push(id);
    if (
      old.duration !== now.duration ||
      differenceOf(old.start, now.start) !== 0 ||
      differenceOf(old.finish, now.finish) !== 0 ||
      old.worker !== now.worker
    ) {
      differences.push({
        id,
        durationBefore: old.duration,
        durationAfter: now.duration,
        startBefore: old.start,
        startAfter: now.start,
        finishBefore: old.finish,
        finishAfter: now.finish,
        workerBefore: old.worker,
        workerAfter: now.worker,
        finishShift: differenceOf(old.finish, now.finish),
      });
    }
  }

  const a = before.metrics;
  const b = after.metrics;
  return {
    baseline: before,
    modified: after,
    delta: {
      // Equal figures summed in different orders can differ in the last bit;
      // differenceOf reports such a difference as exactly 0.
      makespan: differenceOf(a.makespan, b.makespan),
      makespanFraction: a.makespan > 0 ? differenceOf(a.makespan, b.makespan) / a.makespan : 0,
      totalWork: differenceOf(a.totalWork, b.totalWork),
      criticalPathLength: differenceOf(a.criticalPathLength, b.criticalPathLength),
      speedup: differenceOf(a.speedup, b.speedup),
      utilization: differenceOf(a.utilization, b.utilization),
      totalIdleTime: differenceOf(a.totalIdleTime, b.totalIdleTime),
    },
    criticalPath: {
      before: pathBefore,
      after: pathAfter,
      changed:
        pathBefore.length !== pathAfter.length ||
        pathBefore.some((id, index) => id !== pathAfter[index]),
    },
    changedDurations,
    differences,
  };
}
