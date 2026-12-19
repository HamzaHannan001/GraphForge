import { describe, expect, it } from 'vitest';
import { Graph } from '../graph/graph';
import { GraphError } from '../graph/errors';
import { criticalPathAnalysis } from '../optimization/critical-path';
import { topologicalSortKahn } from '../sorting/kahn';
import { bandGraph, chainGraph, graphOf, randomGraph } from '../test-utils';
import { PriorityQueue } from './priority-queue';
import { remainingPathLengths, scheduleTasks } from './scheduler';
import { SCHEDULING_STRATEGIES, type ScheduleResult, type SchedulingStrategy } from './types';
import { findScheduleViolations } from './verify';

function weighted(
  nodes: readonly (readonly [string, number])[],
  edges: readonly (readonly [string, string])[],
): Graph {
  const graph = new Graph();
  for (const [id, duration] of nodes) graph.addVertex(id, duration);
  for (const [from, to] of edges) graph.addEdge(from, to);
  return graph;
}

/** The example from the project specification. Critical path DB -> AUTH -> DASH = 23. */
const specGraph = () =>
  weighted(
    [
      ['DB', 5],
      ['AUTH', 8],
      ['DASH', 10],
      ['ANALYTICS', 12],
      ['REPORT', 6],
    ],
    [
      ['DB', 'AUTH'],
      ['DB', 'ANALYTICS'],
      ['AUTH', 'DASH'],
      ['ANALYTICS', 'REPORT'],
    ],
  );

/** Random acyclic graph with varied, deterministic durations (all > 0). */
function randomWeightedDag(vertexTotal: number, edgeTotal: number, seed: number): Graph {
  const graph = randomGraph(vertexTotal, edgeTotal, seed, { acyclic: true });
  graph.vertices().forEach((vertex, index) => {
    graph.setDuration(vertex, ((index * 7 + seed) % 9) + 1 + (index % 4 === 0 ? 0.5 : 0));
  });
  return graph;
}

const totalWork = (graph: Graph) =>
  graph.vertices().reduce((sum, vertex) => sum + graph.getDuration(vertex), 0);

const compact = (schedule: ScheduleResult) =>
  schedule.tasks.map((task) => `${task.id}@w${task.worker}:${task.start}-${task.finish}`);

const PARALLEL: SchedulingStrategy[] = ['fifo', 'critical-path-first', 'longest-processing-time'];

describe('PriorityQueue', () => {
  it('returns elements in comparator order', () => {
    const queue = new PriorityQueue<number>((a, b) => a - b);
    for (const value of [5, 3, 8, 1, 9, 2, 7, 3]) queue.push(value);
    const out: number[] = [];
    while (!queue.isEmpty()) out.push(queue.pop()!);
    expect(out).toEqual([1, 2, 3, 3, 5, 7, 8, 9]);
  });

  it('handles empty, single element, peek and size', () => {
    const queue = new PriorityQueue<string>((a, b) => a.localeCompare(b));
    expect(queue.pop()).toBeUndefined();
    expect(queue.peek()).toBeUndefined();
    queue.push('b');
    expect(queue.peek()).toBe('b');
    expect(queue.size).toBe(1);
    expect(queue.pop()).toBe('b');
    expect(queue.isEmpty()).toBe(true);
  });

  it('sorts 20,000 pseudo-random values the same way as Array.sort, with interleaved pops', () => {
    let state = 42;
    const next = () => {
      state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
      return state >>> 8;
    };
    const queue = new PriorityQueue<number>((a, b) => a - b);
    const reference: number[] = [];
    const out: number[] = [];
    for (let i = 0; i < 20_000; i++) {
      const value = next();
      queue.push(value);
      reference.push(value);
      // Every fourth step, remove the current minimum from both.
      if (i % 4 === 3) {
        reference.sort((a, b) => b - a);
        expect(queue.pop()).toBe(reference.pop());
      }
    }
    while (!queue.isEmpty()) out.push(queue.pop()!);
    expect(out).toEqual(reference.sort((a, b) => a - b));
  });
});

describe('remainingPathLengths', () => {
  it('gives each task its own duration plus the longest chain after it', () => {
    const graph = specGraph();
    const remaining = remainingPathLengths(graph, topologicalSortKahn(graph).order);
    expect(Object.fromEntries(remaining)).toEqual({
      DB: 23,
      AUTH: 18,
      DASH: 10,
      ANALYTICS: 18,
      REPORT: 6,
    });
  });

  it('has the critical path length as its maximum', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const graph = randomWeightedDag(40, 90, seed);
      const remaining = remainingPathLengths(graph, topologicalSortKahn(graph).order);
      expect(Math.max(...remaining.values())).toBeCloseTo(
        criticalPathAnalysis(graph).projectDuration,
        9,
      );
    }
  });
});

describe('scheduleTasks: hand-calculated schedules', () => {
  it('specification example on 2 workers', () => {
    const schedule = scheduleTasks(specGraph(), { strategy: 'fifo', workers: 2 });
    expect(compact(schedule)).toEqual([
      'DB@w0:0-5',
      'AUTH@w0:5-13',
      'ANALYTICS@w1:5-17',
      'DASH@w0:13-23',
      'REPORT@w1:17-23',
    ]);
    expect(schedule.makespan).toBe(23);
    expect(schedule.taskOf.get('DASH')).toMatchObject({ readyAt: 13, start: 13, worker: 0 });
  });

  it('sequential runs one task at a time in topological order', () => {
    const graph = specGraph();
    const schedule = scheduleTasks(graph, { strategy: 'sequential', workers: 8 });
    expect(schedule.workers).toBe(1);
    expect(compact(schedule)).toEqual([
      'DB@w0:0-5',
      'AUTH@w0:5-13',
      'ANALYTICS@w0:13-25',
      'DASH@w0:25-35',
      'REPORT@w0:35-41',
    ]);
    expect(schedule.makespan).toBe(41);
    expect(schedule.tasks.map((task) => task.id)).toEqual(topologicalSortKahn(graph).order);
  });

  // S1 and S2 are short and independent; X is short but unlocks the long task Y.
  const hiddenLongChain = () =>
    weighted(
      [
        ['S1', 2],
        ['S2', 2],
        ['X', 1],
        ['Y', 10],
      ],
      [['X', 'Y']],
    );

  it('FIFO runs tasks in arrival order and starts the long chain late', () => {
    const schedule = scheduleTasks(hiddenLongChain(), { strategy: 'fifo', workers: 2 });
    expect(compact(schedule)).toEqual(['S1@w0:0-2', 'S2@w1:0-2', 'X@w0:2-3', 'Y@w0:3-13']);
    expect(schedule.makespan).toBe(13);
  });

  it('critical-path-first starts the task that unlocks the longest chain', () => {
    const schedule = scheduleTasks(hiddenLongChain(), {
      strategy: 'critical-path-first',
      workers: 2,
    });
    expect(compact(schedule)).toEqual(['X@w0:0-1', 'S1@w1:0-2', 'Y@w0:1-11', 'S2@w1:2-4']);
    expect(schedule.makespan).toBe(11);
  });

  it('longest-processing-time looks only at duration, so it misses the hidden chain', () => {
    const schedule = scheduleTasks(hiddenLongChain(), {
      strategy: 'longest-processing-time',
      workers: 2,
    });
    expect(schedule.makespan).toBe(13);
  });

  it('longest-processing-time beats FIFO on independent tasks', () => {
    const independent = () =>
      weighted(
        [
          ['a', 1],
          ['b', 1],
          ['c', 2],
        ],
        [],
      );
    const fifo = scheduleTasks(independent(), { strategy: 'fifo', workers: 2 });
    expect(compact(fifo)).toEqual(['a@w0:0-1', 'b@w1:0-1', 'c@w0:1-3']);
    const lpt = scheduleTasks(independent(), { strategy: 'longest-processing-time', workers: 2 });
    expect(compact(lpt)).toEqual(['c@w0:0-2', 'a@w1:0-1', 'b@w1:1-2']);
    expect([fifo.makespan, lpt.makespan]).toEqual([3, 2]);
  });

  it('breaks priority ties by arrival order', () => {
    const graph = weighted(
      [
        ['z', 3],
        ['a', 3],
        ['m', 3],
      ],
      [],
    );
    for (const strategy of PARALLEL) {
      const schedule = scheduleTasks(graph, { strategy, workers: 1 });
      expect(schedule.tasks.map((task) => task.id)).toEqual(['z', 'a', 'm']);
    }
  });
});

describe('scheduleTasks: edge cases', () => {
  it('empty graph', () => {
    for (const strategy of SCHEDULING_STRATEGIES) {
      const schedule = scheduleTasks(new Graph(), { strategy, workers: 3 });
      expect(schedule.tasks).toEqual([]);
      expect(schedule.makespan).toBe(0);
    }
  });

  it('single task', () => {
    const schedule = scheduleTasks(weighted([['only', 4]], []), { strategy: 'fifo', workers: 4 });
    expect(compact(schedule)).toEqual(['only@w0:0-4']);
    expect(schedule.workers).toBe(4);
  });

  it('a chain cannot be parallelised: makespan is the total work for any worker count', () => {
    const graph = chainGraph(50);
    for (const strategy of PARALLEL) {
      const schedule = scheduleTasks(graph, { strategy, workers: 8 });
      expect(schedule.makespan).toBe(50);
      expect(new Set(schedule.tasks.map((task) => task.worker))).toEqual(new Set([0]));
    }
  });

  it('independent equal tasks spread evenly over the workers', () => {
    const graph = graphOf(
      Array.from({ length: 12 }, (_, i) => `T${i}`),
      [],
    );
    const schedule = scheduleTasks(graph, { strategy: 'fifo', workers: 4 });
    expect(schedule.makespan).toBe(3);
    expect(schedule.tasks.filter((task) => task.worker === 3)).toHaveLength(3);
  });

  it('zero-duration tasks finish instantly and release their dependents at the same time', () => {
    const graph = weighted(
      [
        ['gate', 0],
        ['a', 2],
        ['join', 0],
        ['b', 3],
      ],
      [
        ['gate', 'a'],
        ['a', 'join'],
        ['join', 'b'],
      ],
    );
    const schedule = scheduleTasks(graph, { strategy: 'fifo', workers: 2 });
    expect(compact(schedule)).toEqual(['gate@w0:0-0', 'a@w0:0-2', 'join@w0:2-2', 'b@w0:2-5']);
    expect(findScheduleViolations(graph, schedule)).toEqual([]);
  });

  it('a graph of only zero-duration tasks has makespan 0', () => {
    const graph = weighted(
      [
        ['a', 0],
        ['b', 0],
        ['c', 0],
      ],
      [
        ['a', 'b'],
        ['b', 'c'],
      ],
    );
    const schedule = scheduleTasks(graph, { strategy: 'critical-path-first', workers: 2 });
    expect(schedule.makespan).toBe(0);
    expect(schedule.tasks.map((task) => task.id)).toEqual(['a', 'b', 'c']);
  });

  it('fractional durations', () => {
    const graph = weighted(
      [
        ['a', 0.1],
        ['b', 0.2],
        ['c', 0.3],
      ],
      [
        ['a', 'c'],
        ['b', 'c'],
      ],
    );
    const schedule = scheduleTasks(graph, { strategy: 'fifo', workers: 2 });
    expect(schedule.makespan).toBeCloseTo(0.5, 12);
    expect(findScheduleViolations(graph, schedule)).toEqual([]);
  });

  it('accepts far more workers than tasks', () => {
    const schedule = scheduleTasks(specGraph(), { strategy: 'fifo', workers: 1_000_000 });
    expect(schedule.workers).toBe(1_000_000);
    expect(schedule.makespan).toBe(23);
  });

  it('rejects an invalid worker count', () => {
    for (const workers of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => scheduleTasks(specGraph(), { strategy: 'fifo', workers })).toThrow(
        expect.objectContaining({ code: 'INVALID_ARGUMENT' }),
      );
    }
  });

  it('rejects a cyclic graph and names the blocked tasks', () => {
    const graph = graphOf(
      ['A', 'B', 'C', 'D'],
      [
        ['A', 'B'],
        ['B', 'C'],
        ['C', 'B'],
        ['C', 'D'],
      ],
    );
    try {
      scheduleTasks(graph, { strategy: 'fifo', workers: 2 });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(GraphError);
      expect((error as GraphError).code).toBe('CYCLE_DETECTED');
      expect((error as GraphError).details).toEqual({ unprocessed: ['B', 'C', 'D'] });
    }
  });

  it('does not modify the graph', () => {
    const graph = specGraph();
    const before = JSON.stringify(graph.toData());
    for (const strategy of SCHEDULING_STRATEGIES) scheduleTasks(graph, { strategy, workers: 2 });
    expect(JSON.stringify(graph.toData())).toBe(before);
  });
});

describe('scheduleTasks: properties on random graphs', () => {
  const cases = Array.from({ length: 12 }, (_, i) => ({
    seed: i + 1,
    graph: randomWeightedDag(30 + i * 5, 40 + i * 12, i + 1),
  }));

  it('every strategy produces a valid schedule for 1 to 6 workers', () => {
    for (const { graph } of cases) {
      for (const strategy of SCHEDULING_STRATEGIES) {
        for (let workers = 1; workers <= 6; workers++) {
          const schedule = scheduleTasks(graph, { strategy, workers });
          expect(findScheduleViolations(graph, schedule)).toEqual([]);
          expect(schedule.tasks).toHaveLength(graph.vertexCount);
        }
      }
    }
  });

  it('makespan lies between the lower bound and Graham’s upper bound', () => {
    for (const { graph } of cases) {
      const work = totalWork(graph);
      const critical = criticalPathAnalysis(graph).projectDuration;
      for (const strategy of PARALLEL) {
        for (let workers = 1; workers <= 6; workers++) {
          const { makespan } = scheduleTasks(graph, { strategy, workers });
          const epsilon = 1e-9 * work;
          expect(makespan).toBeGreaterThanOrEqual(Math.max(critical, work / workers) - epsilon);
          expect(makespan).toBeLessThanOrEqual(
            work / workers + (1 - 1 / workers) * critical + epsilon,
          );
        }
      }
    }
  });

  it('with one worker the makespan is the total work', () => {
    for (const { graph } of cases) {
      for (const strategy of SCHEDULING_STRATEGIES) {
        expect(scheduleTasks(graph, { strategy, workers: 1 }).makespan).toBeCloseTo(
          totalWork(graph),
          9,
        );
      }
    }
  });

  it('with a worker per task every task starts at its earliest start (critical path schedule)', () => {
    for (const { graph } of cases) {
      const critical = criticalPathAnalysis(graph);
      for (const strategy of PARALLEL) {
        const schedule = scheduleTasks(graph, { strategy, workers: graph.vertexCount });
        expect(schedule.makespan).toBeCloseTo(critical.projectDuration, 9);
        for (const task of schedule.tasks) {
          expect(task.start).toBeCloseTo(critical.timingOf.get(task.id)!.earliestStart, 9);
        }
      }
    }
  });

  it('never leaves a worker idle while a task is ready (work-conserving)', () => {
    for (const { graph } of cases.slice(0, 6)) {
      for (const strategy of PARALLEL) {
        const workers = 3;
        const schedule = scheduleTasks(graph, { strategy, workers });
        for (const waiting of schedule.tasks) {
          if (waiting.start === waiting.readyAt) continue;
          // While it waited, all workers must have been busy at every moment.
          // It is enough to check each moment a task started or the wait began.
          const moments = [
            waiting.readyAt,
            ...schedule.tasks
              .map((task) => task.start)
              .filter((start) => start > waiting.readyAt && start < waiting.start),
          ];
          for (const moment of moments) {
            const busy = schedule.tasks.filter(
              (task) => task.start <= moment && moment < task.finish,
            ).length;
            expect(busy).toBe(workers);
          }
        }
      }
    }
  });

  it('readyAt is the latest prerequisite finish, and no task starts before it', () => {
    for (const { graph } of cases) {
      const schedule = scheduleTasks(graph, { strategy: 'critical-path-first', workers: 3 });
      const latestPrerequisite = new Map<string, number>();
      for (const { from, to } of graph.edges()) {
        latestPrerequisite.set(
          to,
          Math.max(latestPrerequisite.get(to) ?? 0, schedule.taskOf.get(from)!.finish),
        );
      }
      for (const task of schedule.tasks) {
        expect(task.readyAt).toBe(latestPrerequisite.get(task.id) ?? 0);
        expect(task.start).toBeGreaterThanOrEqual(task.readyAt);
      }
    }
  });

  it('the random cases actually distinguish the strategies', () => {
    let differs = 0;
    for (const { graph } of cases) {
      const makespans = PARALLEL.map(
        (strategy) => scheduleTasks(graph, { strategy, workers: 3 }).makespan,
      );
      if (new Set(makespans).size > 1) differs += 1;
    }
    expect(differs).toBeGreaterThan(0);
  });

  it('is deterministic', () => {
    const graph = cases[5]!.graph;
    const first = compact(scheduleTasks(graph, { strategy: 'critical-path-first', workers: 4 }));
    const second = compact(scheduleTasks(graph, { strategy: 'critical-path-first', workers: 4 }));
    expect(second).toEqual(first);
  });
});

describe('findScheduleViolations', () => {
  const graph = specGraph();
  const valid = scheduleTasks(graph, { strategy: 'fifo', workers: 2 });
  const withTasks = (tasks: ScheduleResult['tasks']): ScheduleResult => ({ ...valid, tasks });

  it('accepts a valid schedule', () => {
    expect(findScheduleViolations(graph, valid)).toEqual([]);
  });

  it('reports a missing task and a duplicated task', () => {
    expect(findScheduleViolations(graph, withTasks(valid.tasks.slice(1)))).toContain(
      'Task "DB" is never scheduled',
    );
    expect(findScheduleViolations(graph, withTasks([...valid.tasks, valid.tasks[0]!]))).toContain(
      'Task "DB" is scheduled more than once',
    );
  });

  it('reports a task that starts before its prerequisite finishes', () => {
    const tasks = valid.tasks.map((task) =>
      task.id === 'AUTH' ? { ...task, start: 1, finish: 9 } : task,
    );
    expect(findScheduleViolations(graph, withTasks(tasks))).toContain(
      'Task "AUTH" starts before its prerequisite "DB" finishes',
    );
  });

  it('reports two tasks overlapping on one worker', () => {
    const tasks = valid.tasks.map((task) =>
      task.id === 'ANALYTICS' ? { ...task, worker: 0 } : task,
    );
    expect(
      findScheduleViolations(graph, withTasks(tasks)).some((v) => v.startsWith('Worker 0 runs')),
    ).toBe(true);
  });

  it('reports a wrong makespan and an out-of-range worker', () => {
    expect(findScheduleViolations(graph, { ...valid, makespan: 20 })).toContain(
      'Makespan does not equal the latest finish time',
    );
    const tasks = valid.tasks.map((task) => (task.id === 'DB' ? { ...task, worker: 2 } : task));
    expect(findScheduleViolations(graph, withTasks(tasks))[0]).toMatch(/worker 2/);
  });
});

describe('scheduleTasks: scale', () => {
  it('schedules 25,000 tasks with 74,994 dependencies for every strategy', () => {
    const graph = bandGraph(25_000);
    for (const strategy of SCHEDULING_STRATEGIES) {
      const schedule = scheduleTasks(graph, { strategy, workers: 8 });
      expect(schedule.tasks).toHaveLength(25_000);
      // Each task depends on the previous one, so the band is a chain in effect.
      expect(schedule.makespan).toBe(25_000);
    }
    const schedule = scheduleTasks(graph, { strategy: 'critical-path-first', workers: 8 });
    expect(findScheduleViolations(graph, schedule)).toEqual([]);
  });

  it('schedules 25,000 independent tasks on 16 workers', () => {
    const graph = new Graph();
    for (let i = 0; i < 25_000; i++) graph.addVertex(`T${i}`, (i % 7) + 1);
    const schedule = scheduleTasks(graph, { strategy: 'longest-processing-time', workers: 16 });
    expect(findScheduleViolations(graph, schedule)).toEqual([]);
    const work = totalWork(graph);
    expect(schedule.makespan).toBeGreaterThanOrEqual(work / 16);
    expect(schedule.makespan).toBeLessThanOrEqual(work / 16 + 7);
  });
});
