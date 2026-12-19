import { describe, expect, it } from 'vitest';
import { Graph } from '../graph/graph';
import { findScheduleViolations } from '../scheduling/verify';
import { SCHEDULING_STRATEGIES } from '../scheduling/types';
import { graphOf, randomGraph } from '../test-utils';
import { whatIf, withDurations } from './what-if';

/** DB -> AUTH -> DASH and DB -> ANALYTICS -> REPORT. Both chains are 23 long. */
function specGraph(): Graph {
  const graph = new Graph();
  graph.addVertex('DB', 5);
  graph.addVertex('AUTH', 8);
  graph.addVertex('DASH', 10);
  graph.addVertex('ANALYTICS', 12);
  graph.addVertex('REPORT', 6);
  graph.addEdge('DB', 'AUTH');
  graph.addEdge('DB', 'ANALYTICS');
  graph.addEdge('AUTH', 'DASH');
  graph.addEdge('ANALYTICS', 'REPORT');
  return graph;
}

/** S1 and S2 are independent; X is short but unlocks the long task Y. */
function hiddenChain(): Graph {
  const graph = new Graph();
  graph.addVertex('S1', 2);
  graph.addVertex('S2', 2);
  graph.addVertex('X', 1);
  graph.addVertex('Y', 10);
  graph.addEdge('X', 'Y');
  return graph;
}

const errorWithCode = (code: string) => expect.objectContaining({ code });

describe('withDurations', () => {
  it('returns a copy with the named durations replaced', () => {
    const graph = specGraph();
    const copy = withDurations(
      graph,
      new Map([
        ['ANALYTICS', 20],
        ['DB', 0],
      ]),
    );
    expect(copy.getDuration('ANALYTICS')).toBe(20);
    expect(copy.getDuration('DB')).toBe(0);
    expect(copy.getDuration('AUTH')).toBe(8);
    expect(copy.vertices()).toEqual(graph.vertices());
    expect(copy.edges()).toEqual(graph.edges());
  });

  it('does not modify the original graph', () => {
    const graph = specGraph();
    const before = JSON.stringify(graph.toData());
    withDurations(graph, new Map([['ANALYTICS', 20]]));
    expect(JSON.stringify(graph.toData())).toBe(before);
  });

  it('rejects an unknown task and an invalid duration', () => {
    const graph = specGraph();
    expect(() => withDurations(graph, new Map([['NOPE', 1]]))).toThrow(
      errorWithCode('VERTEX_NOT_FOUND'),
    );
    expect(() => withDurations(graph, new Map([['DB', -1]]))).toThrow(
      errorWithCode('INVALID_DURATION'),
    );
    expect(() => withDurations(graph, new Map([['DB', Number.NaN]]))).toThrow(
      errorWithCode('INVALID_DURATION'),
    );
  });
});

describe('whatIf', () => {
  it('reports no difference when the scenario equals the baseline', () => {
    const options = { strategy: 'fifo', workers: 2 } as const;
    const result = whatIf(specGraph(), options, options);
    expect(result.delta).toEqual({
      makespan: 0,
      makespanFraction: 0,
      totalWork: 0,
      criticalPathLength: 0,
      speedup: 0,
      utilization: 0,
      totalIdleTime: 0,
    });
    expect(result.differences).toEqual([]);
    expect(result.changedDurations).toEqual([]);
    expect(result.criticalPath.changed).toBe(false);
  });

  it('adding a worker: 41 on one worker becomes 23 on two', () => {
    const result = whatIf(
      specGraph(),
      { strategy: 'fifo', workers: 1 },
      { strategy: 'fifo', workers: 2 },
    );
    expect(result.baseline.metrics.makespan).toBe(41);
    expect(result.modified.metrics.makespan).toBe(23);
    expect(result.delta.makespan).toBe(-18);
    expect(result.delta.makespanFraction).toBeCloseTo(-18 / 41, 12);
    expect(result.delta.totalWork).toBe(0);
    expect(result.delta.criticalPathLength).toBe(0);
    expect(result.delta.speedup).toBeCloseTo(41 / 23 - 1, 12);
    expect(result.criticalPath.changed).toBe(false);
    expect(result.changedDurations).toEqual([]);
    expect(result.differences.length).toBeGreaterThan(0);
  });

  it('a slower task: the critical path moves and the build takes longer', () => {
    const options = { strategy: 'critical-path-first', workers: 2 } as const;
    const graph = specGraph();
    const result = whatIf(graph, options, { ...options, durations: new Map([['ANALYTICS', 20]]) });

    // DB 0-5, then AUTH 5-13 -> DASH 13-23 beside ANALYTICS 5-25 -> REPORT 25-31.
    expect(result.baseline.metrics.makespan).toBe(23);
    expect(result.modified.metrics.makespan).toBe(31);
    expect(result.delta).toMatchObject({ makespan: 8, totalWork: 8, criticalPathLength: 8 });
    expect(result.delta.makespanFraction).toBeCloseTo(8 / 23, 12);
    expect(result.changedDurations).toEqual(['ANALYTICS']);
    expect(result.criticalPath.before).toEqual(['DB', 'AUTH', 'DASH']);
    expect(result.criticalPath.after).toEqual(['DB', 'ANALYTICS', 'REPORT']);
    expect(result.criticalPath.changed).toBe(true);

    const shift = new Map(result.differences.map((entry) => [entry.id, entry.finishShift]));
    expect(shift.get('ANALYTICS')).toBe(8);
    expect(shift.get('REPORT')).toBe(8);
    for (const [id, value] of shift) {
      if (id !== 'ANALYTICS' && id !== 'REPORT') expect(value).toBe(0);
    }
    const analytics = result.differences.find((entry) => entry.id === 'ANALYTICS')!;
    expect(analytics).toMatchObject({
      durationBefore: 12,
      durationAfter: 20,
      startBefore: 5,
      startAfter: 5,
      finishBefore: 17,
      finishAfter: 25,
    });
    // The stored graph is untouched.
    expect(graph.getDuration('ANALYTICS')).toBe(12);
  });

  it('an override equal to the current duration changes nothing', () => {
    const options = { strategy: 'fifo', workers: 2 } as const;
    const result = whatIf(specGraph(), options, { ...options, durations: new Map([['DB', 5]]) });
    expect(result.changedDurations).toEqual([]);
    expect(result.differences).toEqual([]);
  });

  it('changing only the strategy: FIFO 13 against critical path first 11', () => {
    const result = whatIf(
      hiddenChain(),
      { strategy: 'fifo', workers: 2 },
      { strategy: 'critical-path-first', workers: 2 },
    );
    expect(result.baseline.metrics.makespan).toBe(13);
    expect(result.modified.metrics.makespan).toBe(11);
    expect(result.delta.makespan).toBe(-2);
    expect(result.delta.totalIdleTime).toBe(-4);
    expect(result.criticalPath.changed).toBe(false);
  });

  it('combines workers, strategy and durations in one scenario', () => {
    const result = whatIf(
      hiddenChain(),
      { strategy: 'sequential', workers: 1 },
      { strategy: 'critical-path-first', workers: 4, durations: new Map([['Y', 3]]) },
    );
    expect(result.baseline.metrics.makespan).toBe(15);
    // Everything can start at once: X 0-1 then Y 1-4 is the longest chain.
    expect(result.modified.metrics.makespan).toBe(4);
    expect(result.delta.totalWork).toBe(-7);
    expect(result.delta.criticalPathLength).toBe(-7);
  });

  it('handles an empty graph', () => {
    const options = { strategy: 'fifo', workers: 3 } as const;
    const result = whatIf(new Graph(), options, { ...options, durations: new Map() });
    expect(result.delta.makespan).toBe(0);
    expect(result.delta.makespanFraction).toBe(0);
    expect(result.differences).toEqual([]);
    expect(result.criticalPath).toEqual({ before: [], after: [], changed: false });
  });

  it('rejects a cyclic graph, an unknown task and a bad worker count', () => {
    const cyclic = graphOf(
      ['A', 'B'],
      [
        ['A', 'B'],
        ['B', 'A'],
      ],
    );
    const options = { strategy: 'fifo', workers: 2 } as const;
    expect(() => whatIf(cyclic, options, options)).toThrow(errorWithCode('CYCLE_DETECTED'));
    expect(() =>
      whatIf(specGraph(), options, { ...options, durations: new Map([['NOPE', 1]]) }),
    ).toThrow(errorWithCode('VERTEX_NOT_FOUND'));
    expect(() => whatIf(specGraph(), options, { ...options, workers: 0 })).toThrow(
      errorWithCode('INVALID_ARGUMENT'),
    );
  });

  it('random graphs: both schedules are valid and the deltas are consistent', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const graph = randomGraph(40, 90, seed, { acyclic: true });
      const vertices = graph.vertices();
      vertices.forEach((id, index) => graph.setDuration(id, 1 + ((index * 7 + seed) % 9)));
      const durations = new Map(
        vertices.filter((_, index) => index % 5 === seed % 5).map((id) => [id, seed % 4]),
      );
      const baseline = {
        strategy: SCHEDULING_STRATEGIES[seed % SCHEDULING_STRATEGIES.length]!,
        workers: 1 + (seed % 4),
      };
      const scenario = {
        strategy: SCHEDULING_STRATEGIES[(seed + 1) % SCHEDULING_STRATEGIES.length]!,
        workers: 1 + ((seed + 2) % 5),
        durations,
      };
      const result = whatIf(graph, baseline, scenario);

      expect(findScheduleViolations(graph, result.baseline.schedule)).toEqual([]);
      expect(
        findScheduleViolations(withDurations(graph, durations), result.modified.schedule),
      ).toEqual([]);
      expect(result.delta.makespan).toBe(
        result.modified.metrics.makespan - result.baseline.metrics.makespan,
      );
      // Every task named as different really is, and every other task is identical.
      const different = new Set(result.differences.map((entry) => entry.id));
      for (const id of vertices) {
        const a = result.baseline.schedule.taskOf.get(id)!;
        const b = result.modified.schedule.taskOf.get(id)!;
        const same =
          a.start === b.start &&
          a.finish === b.finish &&
          a.worker === b.worker &&
          a.duration === b.duration;
        expect(different.has(id)).toBe(!same);
      }
      for (const id of result.changedDurations) {
        expect(durations.get(id)).not.toBe(graph.getDuration(id));
      }
    }
  });

  it('handles a large graph', () => {
    const graph = randomGraph(5000, 15000, 11, { acyclic: true });
    const first = graph.vertices()[0]!;
    const result = whatIf(
      graph,
      { strategy: 'fifo', workers: 4 },
      { strategy: 'critical-path-first', workers: 8, durations: new Map([[first, 50]]) },
    );
    expect(result.modified.schedule.tasks).toHaveLength(5000);
    expect(result.delta.totalWork).toBe(49);
  });
});
