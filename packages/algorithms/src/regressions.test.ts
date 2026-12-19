import { describe, expect, it } from 'vitest';
import {
  buildGraph,
  compareStrategies,
  criticalPathAnalysis,
  findScheduleViolations,
  incrementalRebuild,
  scheduleTasks,
  simulateSchedule,
  validateGraphData,
  whatIf,
  workerScaling,
  type ScheduleResult,
  type ScheduledTask,
} from './index';

// Defects found by a code review after the main test suites were complete.
// Each test failed before its fix. Most concern floating-point rounding:
// 0.1 + 0.2 + 0.3 is 0.6000000000000001 but 0.3 + 0.2 + 0.1 is 0.6, so two
// figures that are equal on paper can differ in the last bit when they are
// summed in different orders.

type Node = [id: string, duration: number];
const g = (nodes: Node[], edges: [string, string][] = []) =>
  buildGraph({
    nodes: nodes.map(([id, duration]) => ({ id, duration })),
    edges: edges.map(([from, to]) => ({ from, to })),
  });

describe('critical path with very large durations', () => {
  // The tolerance for "zero slack" was relative to the project duration, so
  // at 1e9 it was a whole time unit and tasks with real slack became critical.

  it('does not call a task critical when it has a slack of 1', () => {
    const result = criticalPathAnalysis(
      g(
        [
          ['B', 5],
          ['C', 999_999_994],
          ['X', 1_000_000_000],
        ],
        [['B', 'C']],
      ),
    );
    expect(result.projectDuration).toBe(1_000_000_000);
    expect(result.criticalTasks).toEqual(['X']);
    expect(result.criticalPath).toEqual(['X']);
    expect(result.timingOf.get('B')).toMatchObject({ slack: 1, isCritical: false });
    expect(result.timingOf.get('C')).toMatchObject({ slack: 1, isCritical: false });
  });

  it('reports the longer of two independent tasks', () => {
    const result = criticalPathAnalysis(
      g([
        ['B', 999_999_999],
        ['A', 1_000_000_000],
      ]),
    );
    expect(result.criticalPath).toEqual(['A']);
    expect(result.criticalTasks).toEqual(['A']);
  });

  it('still tolerates rounding with fractional durations', () => {
    // Two chains of the same length on paper, summed in different orders.
    const result = criticalPathAnalysis(
      g(
        [
          ['a', 0.1],
          ['b', 0.2],
          ['c', 0.3],
          ['x', 0.3],
          ['y', 0.2],
          ['z', 0.1],
        ],
        [
          ['a', 'b'],
          ['b', 'c'],
          ['x', 'y'],
          ['y', 'z'],
        ],
      ),
    );
    expect(result.criticalTasks).toHaveLength(6);
    for (const task of result.tasks) expect(task.slack).toBe(0);
  });
});

describe('schedule verifier with non-finite numbers', () => {
  const graph = g(
    [
      ['A', 1],
      ['B', 1],
    ],
    [['A', 'B']],
  );
  // Wrong on purpose: B runs at the same time as its prerequisite, on the same worker.
  const overlapping = (makespan: number, second?: Partial<ScheduledTask>): ScheduleResult => {
    const tasks: ScheduledTask[] = [
      { id: 'A', worker: 0, start: 0, finish: 1, duration: 1, readyAt: 0 },
      { id: 'B', worker: 0, start: 0, finish: 1, duration: 1, readyAt: 0, ...second },
    ];
    return {
      strategy: 'fifo',
      workers: 1,
      makespan,
      tasks,
      taskOf: new Map(tasks.map((task) => [task.id, task])),
    };
  };

  it('finds the violations when the makespan is a normal number (control)', () => {
    expect(findScheduleViolations(graph, overlapping(1)).length).toBeGreaterThan(0);
  });

  it.each([Infinity, NaN, -1])('rejects a makespan of %s', (makespan) => {
    const violations = findScheduleViolations(graph, overlapping(makespan));
    expect(violations.length).toBeGreaterThan(0);
    expect(violations.join(' ')).toContain('Makespan');
  });

  it('rejects a task whose times are not numbers', () => {
    const schedule = overlapping(2, { start: NaN, finish: NaN });
    expect(findScheduleViolations(graph, schedule).join(' ')).toContain(
      'Task "B" has inconsistent times',
    );
  });

  it('still accepts every schedule the scheduler produces', () => {
    for (const workers of [1, 2, 3]) {
      expect(
        findScheduleViolations(graph, scheduleTasks(graph, { strategy: 'fifo', workers })),
      ).toEqual([]);
    }
  });
});

describe('metrics are not disturbed by floating-point rounding', () => {
  const fractions = g([
    ['a', 0.1],
    ['b', 0.2],
    ['c', 0.3],
  ]);

  it('one worker: all strategies tie, so the first listed is the best', () => {
    const comparison = compareStrategies(fractions, 1);
    expect(comparison.best).toBe('sequential');
  });

  it('a real difference still decides the best strategy', () => {
    // X is short but unlocks the long task Y; only critical-path-first starts X at once.
    const chain = g(
      [
        ['S1', 2],
        ['S2', 2],
        ['X', 1],
        ['Y', 10],
      ],
      [['X', 'Y']],
    );
    expect(compareStrategies(chain, 2).best).toBe('critical-path-first');
  });

  it('utilisation never exceeds 1 and idle time is never negative', () => {
    const six = g(Array.from({ length: 6 }, (_, i): Node => [`t${i}`, 0.3]));
    const { metrics } = simulateSchedule(six, { strategy: 'fifo', workers: 6 });
    expect(metrics.utilization).toBe(1);
    expect(metrics.totalIdleTime).toBe(0);
  });

  it.each([
    [
      [
        ['a', 0.3],
        ['b', 0.2],
        ['c', 0.1],
      ] as Node[],
    ],
    [
      [
        ['a', 0.1],
        ['b', 0.2],
        ['c', 0.3],
      ] as Node[],
    ],
  ])('a chain is scheduled optimally: makespan, bound and critical path agree', (nodes) => {
    const chain = g(nodes, [
      ['a', 'b'],
      ['b', 'c'],
    ]);
    const { metrics } = simulateSchedule(chain, { strategy: 'fifo', workers: 2 });
    expect(metrics.makespan).toBeGreaterThanOrEqual(metrics.lowerBound);
    expect(metrics.lowerBound).toBe(metrics.makespan);
    expect(metrics.criticalPathLength).toBe(metrics.makespan);
    expect(metrics.gapToLowerBound).toBe(0);
    expect(metrics.criticalPathLength).toBe(criticalPathAnalysis(chain).projectDuration);
  });

  it('one worker has a speed-up of exactly 1 on the scaling curve', () => {
    for (const strategy of ['fifo', 'critical-path-first', 'longest-processing-time'] as const) {
      expect(workerScaling(fractions, strategy, 1)).toEqual([
        { workers: 1, makespan: expect.closeTo(0.6, 12), speedup: 1 },
      ]);
    }
    expect(
      simulateSchedule(fractions, { strategy: 'sequential', workers: 1 }).metrics.speedup,
    ).toBe(1);
  });

  it('rebuilding everything that has work saves exactly nothing', () => {
    const graph = g(
      [
        ['Z', 0],
        ['A', 0.1],
        ['B', 0.2],
        ['C', 0.3],
      ],
      [['Z', 'A']],
    );
    const { savings } = incrementalRebuild(graph, ['A', 'B', 'C'], {
      strategy: 'sequential',
      workers: 1,
    });
    expect(savings.workSaved).toBe(0);
    expect(savings.timeSaved).toBe(0);
    expect(savings.timeSavedFraction).toBe(0);
  });

  it('a real saving is reported unchanged', () => {
    const graph = g(
      [
        ['A', 3],
        ['B', 4],
        ['C', 5],
      ],
      [['A', 'B']],
    );
    const { savings } = incrementalRebuild(graph, ['C'], { strategy: 'sequential', workers: 1 });
    expect(savings).toMatchObject({ workSaved: 7, timeSaved: 7 });
  });
});

describe('validation reports every problem of a node', () => {
  it('reports the duration of a node whose id is empty', () => {
    const { issues } = validateGraphData({ nodes: [{ id: '', duration: -1 }], edges: [] });
    expect(issues.map((issue) => [issue.code, issue.path])).toEqual([
      ['EMPTY_NODE_ID', 'nodes[0]'],
      ['INVALID_DURATION', 'nodes[0]'],
    ]);
  });
});

describe('what-if ignores differences that are only rounding', () => {
  // One worker, three independent tasks: FIFO runs 0.1, 0.2, 0.3 and
  // longest-task-first runs 0.3, 0.2, 0.1. Same length, different last bit.
  const graph = g([
    ['a', 0.1],
    ['b', 0.2],
    ['c', 0.3],
  ]);

  it('reports no change in makespan between two orders of the same work', () => {
    const { delta } = whatIf(
      graph,
      { strategy: 'fifo', workers: 1 },
      { strategy: 'longest-processing-time', workers: 1 },
    );
    expect(delta.makespan).toBe(0);
    expect(delta.makespanFraction).toBe(0);
    expect(delta.totalWork).toBe(0);
    expect(Object.is(delta.makespan, -0)).toBe(false);
  });

  it('still reports a real change', () => {
    const { delta } = whatIf(
      graph,
      { strategy: 'fifo', workers: 1 },
      { strategy: 'fifo', workers: 3 },
    );
    expect(delta.makespan).toBeCloseTo(-0.3, 12);
  });
});
