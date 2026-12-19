import type { Graph } from '../graph/graph';
import type { ScheduleResult } from './types';

/**
 * Checks a schedule against the rules of the model, independently of how it
 * was produced. Returns a description of every violation; an empty array
 * means the schedule is valid.
 *
 * Rules:
 *  1. every task of the graph appears exactly once
 *  2. worker numbers are within range, and times are consistent
 *     (start >= 0, finish = start + duration, duration matches the graph)
 *  3. a task starts no earlier than each of its prerequisites finishes
 *  4. no worker runs two tasks at the same time
 *  5. the makespan is the latest finish
 *
 * Time O(V log V + E) (sorting each worker's tasks), space O(V).
 */
export function findScheduleViolations(graph: Graph, schedule: ScheduleResult): string[] {
  const violations: string[] = [];
  // The schedule is untrusted input: a makespan of Infinity or NaN would turn
  // the tolerance below into Infinity or NaN and switch every check off.
  const makespanValid = Number.isFinite(schedule.makespan) && schedule.makespan >= 0;
  if (!makespanValid) violations.push('Makespan must be a finite number >= 0');
  const tolerance = 1e-9 * Math.max(1, makespanValid ? schedule.makespan : 0);

  const seen = new Set<string>();
  for (const task of schedule.tasks) {
    if (seen.has(task.id)) violations.push(`Task "${task.id}" is scheduled more than once`);
    seen.add(task.id);
    if (!graph.hasVertex(task.id)) {
      violations.push(`Task "${task.id}" is not in the graph`);
      continue;
    }
    if (!Number.isInteger(task.worker) || task.worker < 0 || task.worker >= schedule.workers) {
      violations.push(`Task "${task.id}" runs on worker ${task.worker}, which does not exist`);
    }
    if (task.duration !== graph.getDuration(task.id)) {
      violations.push(`Task "${task.id}" has the wrong duration`);
    }
    // Written so that NaN fails: every comparison with NaN is false.
    const timesValid =
      Number.isFinite(task.start) &&
      Number.isFinite(task.finish) &&
      task.start >= 0 &&
      Math.abs(task.finish - (task.start + task.duration)) <= tolerance;
    if (!timesValid) {
      violations.push(`Task "${task.id}" has inconsistent times`);
    }
  }
  for (const vertex of graph.vertices()) {
    if (!seen.has(vertex)) violations.push(`Task "${vertex}" is never scheduled`);
  }
  if (violations.length > 0) return violations;

  const byId = new Map(schedule.tasks.map((task) => [task.id, task]));
  for (const { from, to } of graph.edges()) {
    if (byId.get(to)!.start < byId.get(from)!.finish - tolerance) {
      violations.push(`Task "${to}" starts before its prerequisite "${from}" finishes`);
    }
  }

  const perWorker = new Map<number, typeof schedule.tasks>();
  for (const task of schedule.tasks) {
    const list = perWorker.get(task.worker) ?? [];
    list.push(task);
    perWorker.set(task.worker, list);
  }
  for (const [worker, list] of perWorker) {
    const ordered = [...list].sort((a, b) => a.start - b.start || a.finish - b.finish);
    for (let i = 1; i < ordered.length; i++) {
      if (ordered[i]!.start < ordered[i - 1]!.finish - tolerance) {
        violations.push(
          `Worker ${worker} runs "${ordered[i - 1]!.id}" and "${ordered[i]!.id}" at the same time`,
        );
      }
    }
  }

  const latestFinish = schedule.tasks.reduce((latest, task) => Math.max(latest, task.finish), 0);
  if (makespanValid && Math.abs(latestFinish - schedule.makespan) > tolerance) {
    violations.push('Makespan does not equal the latest finish time');
  }
  return violations;
}
