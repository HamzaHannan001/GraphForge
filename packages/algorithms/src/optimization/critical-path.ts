import { GraphError } from '../graph/errors';
import type { Graph } from '../graph/graph';
import type { VertexId } from '../graph/types';
import { topologicalSortKahn } from '../sorting/kahn';

export interface TaskTiming {
  readonly id: VertexId;
  readonly duration: number;
  /** ES: the earliest time the task can begin (all prerequisites finished). */
  readonly earliestStart: number;
  /** EF = ES + duration. */
  readonly earliestFinish: number;
  /** LS = LF - duration: the latest it can begin without delaying the project. */
  readonly latestStart: number;
  /** LF: the latest it can finish without delaying the project. */
  readonly latestFinish: number;
  /** Slack = LS - ES: how long the task can slip without delaying the project. */
  readonly slack: number;
  /** True when slack is zero: any delay to this task delays the whole project. */
  readonly isCritical: boolean;
}

export interface CriticalPathResult {
  /**
   * Minimum time to complete everything when there is no limit on how many
   * tasks run at once (unlimited workers). Equals the largest earliest finish.
   */
  readonly projectDuration: number;
  /** Timing of every task, in topological (execution) order. */
  readonly tasks: TaskTiming[];
  /** The same timings, by task id. */
  readonly timingOf: Map<VertexId, TaskTiming>;
  /** All tasks with zero slack, in topological order. */
  readonly criticalTasks: VertexId[];
  /**
   * One longest chain of dependent tasks, from a task with no prerequisites to
   * a task that finishes at `projectDuration`. Its durations add up to
   * `projectDuration`. When several chains tie, the first in topological /
   * insertion order is returned. Empty for an empty graph.
   */
  readonly criticalPath: VertexId[];
}

/**
 * Critical path analysis (CPM) by dynamic programming over a topological order.
 *
 * Model: every task takes its duration, a task may start as soon as all of
 * its prerequisites have finished, and any number of tasks can run at once.
 *
 * Forward pass - in topological order, so every prerequisite is final first:
 *     ES(v) = max over prerequisites u of EF(u)      (0 if none)
 *     EF(v) = ES(v) + duration(v)
 *   projectDuration = max over all v of EF(v)
 *
 * Backward pass - in reverse topological order, so every dependent is final first:
 *     LF(v) = min over dependents w of LS(w)         (projectDuration if none)
 *     LS(v) = LF(v) - duration(v)
 *
 * Slack(v) = LS(v) - ES(v). Tasks with zero slack are critical.
 *
 * Why this is dynamic programming: ES(v) is the length of the longest path
 * ending just before v. The longest path to v must arrive through one of its
 * prerequisites, and must itself be a longest path to that prerequisite
 * (optimal substructure). Processing vertices in topological order guarantees
 * each sub-result is computed once and is ready when needed. Longest path is
 * NP-hard on general graphs; it is linear here only because the graph is
 * acyclic.
 *
 * The implementation "pushes" values along outgoing edges (ES of each
 * dependent is raised when a task is processed), so it never needs the
 * reversed graph or a list of prerequisites.
 *
 * Time: O(V + E) - one topological sort, then each vertex and edge is handled
 *       once in the forward pass and once in the backward pass.
 * Auxiliary space: O(V) for the timing tables.
 *
 * @throws GraphError CYCLE_DETECTED - a cyclic graph has no schedule.
 */
export function criticalPathAnalysis(graph: Graph): CriticalPathResult {
  const sorted = topologicalSortKahn(graph);
  if (sorted.hasCycle) {
    throw new GraphError(
      'CYCLE_DETECTED',
      'Critical path analysis requires an acyclic graph; resolve circular dependencies first',
      { unprocessed: sorted.unprocessed },
    );
  }
  const order = sorted.order;

  // Forward pass.
  const earliestStart = new Map<VertexId, number>();
  const earliestFinish = new Map<VertexId, number>();
  const hasPrerequisite = new Set<VertexId>();
  let projectDuration = 0;

  for (const vertex of order) {
    const start = earliestStart.get(vertex) ?? 0;
    const finish = start + graph.getDuration(vertex);
    earliestStart.set(vertex, start);
    earliestFinish.set(vertex, finish);
    if (finish > projectDuration) {
      projectDuration = finish;
    }
    for (const dependent of graph.getNeighbours(vertex)) {
      hasPrerequisite.add(dependent);
      if (finish > (earliestStart.get(dependent) ?? 0)) {
        earliestStart.set(dependent, finish);
      }
    }
  }

  // Backward pass.
  const latestStart = new Map<VertexId, number>();
  const latestFinish = new Map<VertexId, number>();

  for (let i = order.length - 1; i >= 0; i--) {
    const vertex = order[i]!;
    let finish = projectDuration;
    for (const dependent of graph.getNeighbours(vertex)) {
      const dependentStart = latestStart.get(dependent)!;
      if (dependentStart < finish) {
        finish = dependentStart;
      }
    }
    latestFinish.set(vertex, finish);
    latestStart.set(vertex, finish - graph.getDuration(vertex));
  }

  // Fractional durations accumulate floating-point error, so "zero slack"
  // and "starts exactly when the previous task ends" use a small tolerance,
  // relative to the size of the numbers. Whole-number durations need none:
  // their sums are exact (up to 2^53), and a relative tolerance would be
  // wrong for them at large scales - at a project duration of 1e9 it is a
  // whole time unit, which made tasks with a slack of 1 look critical.
  let exact = Number.isSafeInteger(projectDuration);
  for (let i = 0; exact && i < order.length; i++) {
    exact = Number.isInteger(graph.getDuration(order[i]!));
  }
  const tolerance = exact ? 0 : 1e-9 * Math.max(1, projectDuration);

  const tasks: TaskTiming[] = [];
  const timingOf = new Map<VertexId, TaskTiming>();
  const criticalTasks: VertexId[] = [];

  for (const vertex of order) {
    const es = earliestStart.get(vertex)!;
    const ls = latestStart.get(vertex)!;
    const rawSlack = ls - es;
    const isCritical = rawSlack <= tolerance;
    const timing: TaskTiming = {
      id: vertex,
      duration: graph.getDuration(vertex),
      earliestStart: es,
      earliestFinish: earliestFinish.get(vertex)!,
      latestStart: ls,
      latestFinish: latestFinish.get(vertex)!,
      slack: isCritical ? 0 : rawSlack,
      isCritical,
    };
    tasks.push(timing);
    timingOf.set(vertex, timing);
    if (isCritical) {
      criticalTasks.push(vertex);
    }
  }

  // Trace one critical path: start at a critical task without prerequisites,
  // then repeatedly step to a critical dependent that starts exactly when the
  // current task finishes. Such a dependent always exists until the project
  // end is reached (see docs/algorithms.md).
  const criticalPath: VertexId[] = [];
  let current = criticalTasks.find((vertex) => !hasPrerequisite.has(vertex));
  while (current !== undefined) {
    criticalPath.push(current);
    const finish = earliestFinish.get(current)!;
    current = graph
      .getNeighbours(current)
      .find(
        (dependent) =>
          timingOf.get(dependent)!.isCritical &&
          Math.abs(earliestStart.get(dependent)! - finish) <= tolerance,
      );
  }

  return { projectDuration, tasks, timingOf, criticalTasks, criticalPath };
}
