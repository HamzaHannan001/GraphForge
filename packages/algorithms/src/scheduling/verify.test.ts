import { describe, expect, it } from 'vitest';
import { Graph } from '../graph/graph';
import { scheduleTasks } from './scheduler';
import type { ScheduledTask, ScheduleResult } from './types';
import { findScheduleViolations } from './verify';

// The verifier is what every scheduling test relies on, so it is tested
// here by handing it schedules that break one rule each.

/** A (2) -> C (3), and an independent B (4). */
function sample(): Graph {
  const graph = new Graph();
  graph.addVertex('A', 2);
  graph.addVertex('B', 4);
  graph.addVertex('C', 3);
  graph.addEdge('A', 'C');
  return graph;
}

const task = (id: string, worker: number, start: number, duration: number): ScheduledTask => ({
  id,
  worker,
  duration,
  readyAt: 0,
  start,
  finish: start + duration,
});

function schedule(tasks: ScheduledTask[], makespan: number, workers = 2): ScheduleResult {
  return {
    strategy: 'fifo',
    workers,
    makespan,
    tasks,
    taskOf: new Map(tasks.map((entry) => [entry.id, entry])),
  };
}

/** A correct schedule: A then C on worker 0, B on worker 1. */
const valid = () => [task('A', 0, 0, 2), task('C', 0, 2, 3), task('B', 1, 0, 4)];

describe('findScheduleViolations', () => {
  it('accepts a correct hand-written schedule', () => {
    expect(findScheduleViolations(sample(), schedule(valid(), 5))).toEqual([]);
  });

  it('accepts what the scheduler produces', () => {
    const graph = sample();
    expect(
      findScheduleViolations(graph, scheduleTasks(graph, { strategy: 'fifo', workers: 2 })),
    ).toEqual([]);
  });

  it('accepts an empty schedule of an empty graph', () => {
    expect(findScheduleViolations(new Graph(), schedule([], 0))).toEqual([]);
  });

  it('rule: every task runs exactly once (a task is missing)', () => {
    const tasks = valid().filter((entry) => entry.id !== 'B');
    expect(findScheduleViolations(sample(), schedule(tasks, 5))).toEqual([
      'Task "B" is never scheduled',
    ]);
  });

  it('rule: every task runs exactly once (a task is repeated)', () => {
    const tasks = [...valid(), task('B', 1, 4, 4)];
    expect(findScheduleViolations(sample(), schedule(tasks, 8))).toEqual([
      'Task "B" is scheduled more than once',
    ]);
  });

  it('rejects a task that is not in the graph', () => {
    const tasks = [...valid(), task('GHOST', 1, 4, 1)];
    expect(findScheduleViolations(sample(), schedule(tasks, 5))).toEqual([
      'Task "GHOST" is not in the graph',
    ]);
  });

  it.each([2, -1, 0.5])('rejects worker number %s when there are 2 workers', (worker) => {
    const tasks = [task('A', 0, 0, 2), task('C', 0, 2, 3), task('B', worker, 0, 4)];
    expect(findScheduleViolations(sample(), schedule(tasks, 5))).toEqual([
      `Task "B" runs on worker ${worker}, which does not exist`,
    ]);
  });

  it('rejects a duration that differs from the graph', () => {
    const tasks = [task('A', 0, 0, 2), task('C', 0, 2, 3), task('B', 1, 0, 1)];
    expect(findScheduleViolations(sample(), schedule(tasks, 5))).toEqual([
      'Task "B" has the wrong duration',
    ]);
  });

  it('rejects inconsistent times', () => {
    const negative = [task('A', 0, 0, 2), task('C', 0, 2, 3), task('B', 1, -1, 4)];
    expect(findScheduleViolations(sample(), schedule(negative, 5))).toEqual([
      'Task "B" has inconsistent times',
    ]);
    const wrongFinish = valid();
    wrongFinish[2] = { ...wrongFinish[2]!, finish: 9 };
    expect(findScheduleViolations(sample(), schedule(wrongFinish, 9))).toEqual([
      'Task "B" has inconsistent times',
    ]);
  });

  it('rule: no task begins before its dependencies finish', () => {
    // C starts at 1, but A finishes at 2.
    const tasks = [task('A', 0, 0, 2), task('C', 1, 1, 3), task('B', 1, 4, 4)];
    expect(findScheduleViolations(sample(), schedule(tasks, 8))).toEqual([
      'Task "C" starts before its prerequisite "A" finishes',
    ]);
  });

  it('rule: no worker executes two tasks simultaneously', () => {
    // B (0-4) overlaps A (0-2) and C (2-5) on worker 0.
    const tasks = [task('A', 0, 0, 2), task('C', 0, 2, 3), task('B', 0, 0, 4)];
    const violations = findScheduleViolations(sample(), schedule(tasks, 5));
    expect(violations).toContain('Worker 0 runs "A" and "B" at the same time');
    expect(violations.every((text) => text.startsWith('Worker 0 runs'))).toBe(true);
  });

  it('allows a task to start at the moment the previous one finishes', () => {
    const tasks = [task('A', 0, 0, 2), task('C', 0, 2, 3), task('B', 0, 5, 4)];
    expect(findScheduleViolations(sample(), schedule(tasks, 9, 1))).toEqual([]);
  });

  it('rule: makespan equals the maximum task completion time', () => {
    expect(findScheduleViolations(sample(), schedule(valid(), 6))).toEqual([
      'Makespan does not equal the latest finish time',
    ]);
    expect(findScheduleViolations(sample(), schedule(valid(), 4))).toEqual([
      'Makespan does not equal the latest finish time',
    ]);
  });

  it('reports several problems at once', () => {
    const tasks = [task('A', 5, 0, 9), task('C', 0, 2, 3)];
    expect(findScheduleViolations(sample(), schedule(tasks, 5))).toEqual([
      'Task "A" runs on worker 5, which does not exist',
      'Task "A" has the wrong duration',
      'Task "B" is never scheduled',
    ]);
  });
});
