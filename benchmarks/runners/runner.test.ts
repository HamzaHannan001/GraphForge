import { describe, expect, it } from 'vitest';
import { BENCHMARK_CASES } from './cases';
import { buildReport, collectEnvironment } from './report';
import { runBenchmarks } from './runner';
import { mean, measure, median, sampleStandardDeviation, summarise } from './timing';

/** A clock that advances by the next value of `steps` every time it is read. */
function fakeClock(steps: number[]) {
  let time = 0;
  let index = 0;
  return () => {
    const current = time;
    time += steps[index++ % steps.length]!;
    return current;
  };
}

describe('statistics', () => {
  it('median of odd and even counts, unsorted input', () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([7])).toBe(7);
  });

  it('does not reorder the caller’s array', () => {
    const values = [3, 1, 2];
    median(values);
    expect(values).toEqual([3, 1, 2]);
  });

  it('mean and sample standard deviation', () => {
    expect(mean([2, 4, 4, 4, 5, 5, 7, 9])).toBe(5);
    // Sum of squared deviations 32, divided by n - 1 = 7.
    expect(sampleStandardDeviation([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(Math.sqrt(32 / 7), 12);
    expect(sampleStandardDeviation([42])).toBe(0);
  });

  it('rejects empty input', () => {
    expect(() => median([])).toThrow(RangeError);
    expect(() => mean([])).toThrow(RangeError);
    expect(() => sampleStandardDeviation([])).toThrow(RangeError);
  });

  it('summarise: the median resists an outlier, the mean does not', () => {
    const stats = summarise([10, 11, 9, 10, 100]);
    expect(stats).toMatchObject({ runs: 5, minMs: 9, medianMs: 10, meanMs: 28, maxMs: 100 });
  });
});

describe('measure', () => {
  it('runs warm-up untimed, then times each measured run', () => {
    let calls = 0;
    // Each timed run reads the clock twice; the first read advances it by the run's duration.
    const result = measure(() => ++calls, {
      warmupRuns: 2,
      measuredRuns: 3,
      now: fakeClock([4, 0, 6, 0, 5, 0]),
    });
    expect(calls).toBe(5);
    expect(result.samples).toEqual([4, 6, 5]);
    expect(result.stats.medianMs).toBe(5);
    expect(result.lastResult).toBe(5);
  });

  it('works without warm-up and with the real clock', () => {
    const result = measure(() => 'done', { warmupRuns: 0, measuredRuns: 2 });
    expect(result.samples).toHaveLength(2);
    expect(result.samples.every((sample) => sample >= 0)).toBe(true);
    expect(result.lastResult).toBe('done');
  });

  it('rejects invalid run counts', () => {
    expect(() => measure(() => 0, { warmupRuns: 0, measuredRuns: 0 })).toThrow(RangeError);
    expect(() => measure(() => 0, { warmupRuns: -1, measuredRuns: 1 })).toThrow(RangeError);
    expect(() => measure(() => 0, { warmupRuns: 0, measuredRuns: 1.5 })).toThrow(RangeError);
  });
});

describe('benchmark cases', () => {
  it('have unique ids and a documented complexity', () => {
    const ids = BENCHMARK_CASES.map((benchmarkCase) => benchmarkCase.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(BENCHMARK_CASES.every((c) => /^O\(.+\)$/.test(c.expected))).toBe(true);
  });
});

describe('runBenchmarks', () => {
  const base = { warmupRuns: 0, measuredRuns: 2, seed: 1, now: fakeClock([3, 0]) };

  it('measures every algorithm on every shape and size, and verifies the results', () => {
    const outcome = runBenchmarks({ ...base, shapes: ['random', 'chain'], sizes: [30, 60] });
    expect(outcome.rows).toHaveLength(2 * 2 * BENCHMARK_CASES.length);
    expect(outcome.skipped).toEqual([]);
    const first = outcome.rows[0]!;
    expect(first).toMatchObject({
      algorithm: 'build-graph',
      expected: 'O(V + E)',
      shape: 'random',
      nodeCount: 30,
      edgeCount: 90,
      runs: 2,
      medianMs: 3,
      minMs: 3,
      maxMs: 3,
      stddevMs: 0,
    });
    expect(
      outcome.rows.find((row) => row.shape === 'chain' && row.nodeCount === 60)!.edgeCount,
    ).toBe(59);
  });

  it('skips algorithms that need an acyclic graph on the cyclic shape, and says so', () => {
    const outcome = runBenchmarks({ ...base, shapes: ['cyclic'], sizes: [40] });
    const acceptsCyclic = BENCHMARK_CASES.filter((c) => c.acceptsCyclic).map((c) => c.id);
    expect(outcome.rows.map((row) => row.algorithm)).toEqual(acceptsCyclic);
    expect(outcome.skipped.map((skip) => skip.algorithm)).toEqual(
      BENCHMARK_CASES.filter((c) => !c.acceptsCyclic).map((c) => c.id),
    );
    expect(outcome.skipped.every((skip) => skip.shape === 'cyclic')).toBe(true);
    // Listed once per shape, not once per size.
    const twoSizes = runBenchmarks({ ...base, shapes: ['cyclic'], sizes: [40, 80] });
    expect(twoSizes.skipped).toHaveLength(outcome.skipped.length);
  });

  it('runs only the requested algorithms, in the requested order', () => {
    const outcome = runBenchmarks({
      ...base,
      shapes: ['tree'],
      sizes: [25],
      algorithms: ['tarjan-scc', 'bfs'],
    });
    expect(outcome.rows.map((row) => row.algorithm)).toEqual(['tarjan-scc', 'bfs']);
  });

  it('rejects an unknown algorithm', () => {
    expect(() =>
      runBenchmarks({ ...base, shapes: ['tree'], sizes: [25], algorithms: ['quicksort'] }),
    ).toThrow(/Unknown algorithm "quicksort"/);
  });

  it('reports progress row by row', () => {
    const seen: string[] = [];
    runBenchmarks({
      ...base,
      shapes: ['fanout'],
      sizes: [25],
      algorithms: ['bfs', 'dfs'],
      onRow: (row) => seen.push(row.algorithm),
    });
    expect(seen).toEqual(['bfs', 'dfs']);
  });

  it('every case passes its own verification on every shape (real clock)', () => {
    const outcome = runBenchmarks({
      shapes: ['random', 'layered', 'chain', 'fanout', 'tree', 'cyclic'],
      sizes: [120],
      warmupRuns: 0,
      measuredRuns: 1,
      seed: 9,
    });
    expect(outcome.rows.length).toBeGreaterThan(60);
    expect(outcome.rows.every((row) => Number.isFinite(row.medianMs) && row.medianMs >= 0)).toBe(
      true,
    );
  });
});

describe('report', () => {
  it('describes the machine without identifying it', () => {
    const environment = collectEnvironment();
    expect(environment.node).toBe(process.version);
    expect(environment.logicalCores).toBeGreaterThan(0);
    expect(Object.keys(environment).sort()).toEqual([
      'arch',
      'cpuModel',
      'logicalCores',
      'node',
      'osRelease',
      'platform',
      'totalMemoryGb',
    ]);
  });

  it('combines settings, environment and measurements into one serialisable document', () => {
    const outcome = runBenchmarks({
      shapes: ['chain'],
      sizes: [25],
      algorithms: ['bfs'],
      warmupRuns: 0,
      measuredRuns: 1,
      seed: 1,
      now: fakeClock([2, 0]),
    });
    const settings = {
      shapes: ['chain' as const],
      sizes: [25],
      warmupRuns: 0,
      measuredRuns: 1,
      seed: 1,
      workers: 8,
    };
    const report = buildReport(settings, outcome, {
      environment: collectEnvironment(),
      generatedAt: new Date('2026-12-19T10:00:00.000Z'),
      totalSeconds: 1.23456,
    });
    expect(report.schemaVersion).toBe(1);
    expect(report.generatedAt).toBe('2026-12-19T10:00:00.000Z');
    expect(report.totalSeconds).toBe(1.23);
    expect(report.settings).toEqual(settings);
    expect(JSON.parse(JSON.stringify(report)).rows).toEqual([
      {
        algorithm: 'bfs',
        expected: 'O(V + E)',
        shape: 'chain',
        nodeCount: 25,
        edgeCount: 24,
        runs: 1,
        minMs: 2,
        medianMs: 2,
        meanMs: 2,
        maxMs: 2,
        stddevMs: 0,
      },
    ]);
  });
});
