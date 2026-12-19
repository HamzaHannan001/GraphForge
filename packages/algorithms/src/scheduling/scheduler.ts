import { GraphError } from '../graph/errors';
import type { Graph } from '../graph/graph';
import type { VertexId } from '../graph/types';
import { topologicalSortKahn } from '../sorting/kahn';
import { PriorityQueue } from './priority-queue';
import type { ScheduleOptions, ScheduleResult, ScheduledTask, SchedulingStrategy } from './types';

/**
 * Length of the longest chain of work that starts at each task, the task's own
 * duration included (its "bottom level"):
 *
 *     remaining(v) = duration(v) + max over dependents w of remaining(w)
 *
 * Computed by dynamic programming in reverse topological order, so every
 * dependent is final before the task that needs it. The largest value over
 * all tasks is the critical path length.
 *
 * Time O(V + E), space O(V). `order` must be a topological order of `graph`.
 */
export function remainingPathLengths(
  graph: Graph,
  order: readonly VertexId[],
): Map<VertexId, number> {
  const remaining = new Map<VertexId, number>();
  for (let i = order.length - 1; i >= 0; i--) {
    const vertex = order[i]!;
    let longestAfter = 0;
    for (const dependent of graph.getNeighbours(vertex)) {
      const length = remaining.get(dependent)!;
      if (length > longestAfter) longestAfter = length;
    }
    remaining.set(vertex, graph.getDuration(vertex) + longestAfter);
  }
  return remaining;
}

interface ReadyTask {
  id: VertexId;
  /** Larger runs first. 0 for strategies that only use arrival order. */
  priority: number;
  /** Order in which tasks became ready; breaks every tie, so results are deterministic. */
  sequence: number;
  readyAt: number;
}

interface RunningTask {
  id: VertexId;
  worker: number;
  finish: number;
}

/**
 * Schedules the tasks of a dependency graph on identical workers.
 *
 * Model: a task can start once all of its prerequisites have finished; a
 * worker runs one task at a time and never interrupts it; tasks cannot be
 * split. The scheduler is *work-conserving*: it never leaves a worker idle
 * while a task is ready.
 *
 * Method - event-driven list scheduling:
 *   1. Count the unfinished prerequisites of every task (its in-degree).
 *      Tasks with none are ready at time 0.
 *   2. While a worker is idle and a task is ready, give the highest-priority
 *      ready task to the lowest-numbered idle worker.
 *   3. Jump to the next time a running task finishes. Free its worker and
 *      lower the count of each dependent; a dependent that reaches zero
 *      becomes ready. Repeat from step 2 until every task has run.
 *
 * The strategy only decides the priority in step 2:
 *   fifo / sequential            arrival order
 *   critical-path-first          longest remaining path (see remainingPathLengths)
 *   longest-processing-time      largest duration
 *
 * Finding the schedule with the smallest makespan is NP-hard for two or more
 * workers, so these are heuristics. Because the scheduler is work-conserving,
 * Graham's bound holds for every strategy:
 *
 *     makespan <= totalWork / m + (1 - 1/m) * criticalPathLength  <=  (2 - 1/m) * optimum
 *
 * Time: O(V log V + E). Every task enters and leaves the ready queue and the
 *       running queue once (O(log V) each), worker numbers are kept in a heap
 *       (O(log m), m <= V useful workers), and every edge is examined once.
 * Auxiliary space: O(V + m).
 *
 * @throws GraphError INVALID_ARGUMENT - `workers` is not an integer >= 1.
 * @throws GraphError CYCLE_DETECTED - a cyclic graph has no schedule.
 */
export function scheduleTasks(graph: Graph, options: ScheduleOptions): ScheduleResult {
  const { strategy } = options;
  if (!Number.isInteger(options.workers) || options.workers < 1) {
    throw new GraphError('INVALID_ARGUMENT', 'Worker count must be an integer of at least 1');
  }

  const sorted = topologicalSortKahn(graph);
  if (sorted.hasCycle) {
    throw new GraphError(
      'CYCLE_DETECTED',
      'Scheduling requires an acyclic graph; resolve circular dependencies first',
      { unprocessed: sorted.unprocessed },
    );
  }

  // More workers than tasks can never be used, so only that many are tracked. This keeps
  // the work proportional to the graph even for an absurdly large request.
  const workers = strategy === 'sequential' ? 1 : options.workers;
  const usableWorkers = Math.max(1, Math.min(workers, graph.vertexCount));

  const priorityOf = priorityFunction(graph, strategy, sorted.order);

  const ready = new PriorityQueue<ReadyTask>(
    (a, b) => b.priority - a.priority || a.sequence - b.sequence,
  );
  const running = new PriorityQueue<RunningTask>(
    (a, b) => a.finish - b.finish || a.worker - b.worker,
  );
  const idleWorkers = new PriorityQueue<number>((a, b) => a - b);
  for (let worker = 0; worker < usableWorkers; worker++) idleWorkers.push(worker);

  const vertices = graph.vertices();
  const unfinishedPrerequisites = new Map<VertexId, number>();
  for (const vertex of vertices) unfinishedPrerequisites.set(vertex, 0);
  for (const vertex of vertices) {
    for (const dependent of graph.getNeighbours(vertex)) {
      unfinishedPrerequisites.set(dependent, unfinishedPrerequisites.get(dependent)! + 1);
    }
  }

  let sequence = 0;
  const makeReady = (id: VertexId, readyAt: number) => {
    ready.push({ id, priority: priorityOf(id), sequence: sequence++, readyAt });
  };
  for (const vertex of vertices) {
    if (unfinishedPrerequisites.get(vertex) === 0) makeReady(vertex, 0);
  }

  const tasks: ScheduledTask[] = [];
  const taskOf = new Map<VertexId, ScheduledTask>();
  let time = 0;
  let makespan = 0;

  while (tasks.length < vertices.length || !running.isEmpty()) {
    // Step 2: fill idle workers.
    while (!idleWorkers.isEmpty() && !ready.isEmpty()) {
      const next = ready.pop()!;
      const worker = idleWorkers.pop()!;
      const duration = graph.getDuration(next.id);
      const task: ScheduledTask = {
        id: next.id,
        worker,
        duration,
        readyAt: next.readyAt,
        start: time,
        finish: time + duration,
      };
      tasks.push(task);
      taskOf.set(next.id, task);
      running.push({ id: next.id, worker, finish: task.finish });
    }

    // Step 3: advance to the next completion and release dependents.
    const nextFinish = running.peek();
    if (nextFinish === undefined) break;
    time = nextFinish.finish;
    if (time > makespan) makespan = time;
    while (!running.isEmpty() && running.peek()!.finish <= time) {
      const finished = running.pop()!;
      idleWorkers.push(finished.worker);
      for (const dependent of graph.getNeighbours(finished.id)) {
        const left = unfinishedPrerequisites.get(dependent)! - 1;
        unfinishedPrerequisites.set(dependent, left);
        if (left === 0) makeReady(dependent, time);
      }
    }
  }

  return { strategy, workers, makespan, tasks, taskOf };
}

function priorityFunction(
  graph: Graph,
  strategy: SchedulingStrategy,
  order: readonly VertexId[],
): (id: VertexId) => number {
  switch (strategy) {
    case 'critical-path-first': {
      const remaining = remainingPathLengths(graph, order);
      return (id) => remaining.get(id)!;
    }
    case 'longest-processing-time':
      return (id) => graph.getDuration(id);
    case 'fifo':
    case 'sequential':
      return () => 0;
  }
}
