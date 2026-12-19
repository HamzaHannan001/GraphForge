import { describe, expect, it } from 'vitest';
import { BENCHMARK_CASES } from './cases';
import { growthFactor, isNoisy, referenceSize, renderMarkdownReport } from './markdown';
import { buildReport, collectEnvironment, isBenchmarkReport } from './report';
import { buildGraph } from '@graphforge/algorithms';
import { generateShape } from '../generators/shapes';
import { csvCell, schedulingCsv, timingsCsv, toCsv } from './csv';
import { compareScheduling, measureGraph, runBenchmarks } from './runner';
import {
  mean,
  measure,
  measureRetainedHeap,
  median,
  sampleStandardDeviation,
  summarise,
} from './timing';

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
      memoryMeasured: false,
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
        // 2 ms over 25 nodes + 24 edges.
        nsPerElement: 2e6 / 49,
        retainedHeapKb: null,
      },
    ]);
  });
});

describe('measureRetainedHeap', () => {
  it('returns null when garbage collection cannot be forced', () => {
    expect(measureRetainedHeap(() => new Array(1000).fill(0), undefined)).toBeNull();
  });

  it('collects before and after the task and never reports a negative size', () => {
    let collections = 0;
    let ran = 0;
    const size = measureRetainedHeap(
      () => ++ran,
      () => {
        collections += 1;
      },
    );
    expect(collections).toBe(2);
    expect(ran).toBe(1);
    expect(size).toBeGreaterThanOrEqual(0);
  });
});

describe('measureGraph', () => {
  const data = generateShape('layered', 120, 3);
  const input = { data, graph: buildGraph(data), cyclic: false };

  it('times one graph and derives time per element', () => {
    const { rows, skipped } = measureGraph(
      input,
      { warmupRuns: 0, measuredRuns: 1, now: fakeClock([6, 0]) },
      ['bfs', 'critical-path'],
    );
    expect(skipped).toEqual([]);
    expect(rows.map((row) => row.algorithm)).toEqual(['bfs', 'critical-path']);
    const elements = data.nodes.length + data.edges.length;
    expect(rows[0]).toMatchObject({
      nodeCount: 120,
      edgeCount: data.edges.length,
      medianMs: 6,
      nsPerElement: 6e6 / elements,
      retainedHeapKb: null,
    });
  });

  it('lists the algorithms it skips on a cyclic graph', () => {
    const cyclicData = generateShape('cyclic', 60, 3);
    const { rows, skipped } = measureGraph(
      { data: cyclicData, graph: buildGraph(cyclicData), cyclic: true },
      { warmupRuns: 0, measuredRuns: 1 },
      ['bfs', 'critical-path', 'schedule-fifo'],
    );
    expect(rows.map((row) => row.algorithm)).toEqual(['bfs']);
    expect(skipped).toEqual(['critical-path', 'schedule-fifo']);
  });

  it('refuses to report a result that fails verification', () => {
    // Claiming a cyclic graph is acyclic makes the topological sort's answer "wrong".
    const cyclicData = generateShape('cyclic', 60, 3);
    expect(() =>
      measureGraph(
        { data: cyclicData, graph: buildGraph(cyclicData), cyclic: false },
        { warmupRuns: 0, measuredRuns: 1 },
        ['topological-kahn'],
      ),
    ).toThrow(/produced a wrong result: hasCycle should be false/);
  });
});

describe('scheduling comparison', () => {
  it('reports each strategy once per acyclic graph, and nothing for cyclic shapes', () => {
    const outcome = runBenchmarks({
      shapes: ['chain', 'cyclic'],
      sizes: [40],
      algorithms: ['bfs'],
      warmupRuns: 0,
      measuredRuns: 1,
      seed: 2,
    });
    expect(outcome.scheduling.map((row) => [row.shape, row.strategy, row.workers])).toEqual([
      ['chain', 'sequential', 1],
      ['chain', 'fifo', 8],
      ['chain', 'critical-path-first', 8],
      ['chain', 'longest-processing-time', 8],
    ]);
    // A chain cannot be parallelised: every strategy takes the total work.
    const makespans = new Set(outcome.scheduling.map((row) => row.makespan));
    expect(makespans.size).toBe(1);
    expect(outcome.scheduling[1]!.speedup).toBe(1);
    expect(outcome.scheduling[1]!.gapToLowerBound).toBe(0);
  });

  it('is independent of timing: identical on every call', () => {
    const data = generateShape('layered', 200, 4);
    const input = { data, graph: buildGraph(data), cyclic: false };
    expect(compareScheduling('layered', input)).toEqual(compareScheduling('layered', input));
  });
});

describe('CSV export', () => {
  it('quotes only the fields that need it', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('O(V + E)')).toBe('O(V + E)');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(1.5)).toBe('1.5');
    expect(csvCell(false)).toBe('false');
  });

  it('writes a header, one line per row, and CRLF line endings', () => {
    expect(
      toCsv(
        ['a', 'b'],
        [
          [1, 'x,y'],
          [2, null],
        ],
      ),
    ).toBe('a,b\r\n1,"x,y"\r\n2,\r\n');
    expect(toCsv(['only'], [])).toBe('only\r\n');
  });

  it('exports every timing and scheduling row of a report', () => {
    const outcome = runBenchmarks({
      shapes: ['tree'],
      sizes: [30],
      algorithms: ['bfs', 'schedule-fifo'],
      warmupRuns: 0,
      measuredRuns: 1,
      seed: 1,
      now: fakeClock([2, 0]),
    });
    const report = buildReport(
      {
        shapes: ['tree'],
        sizes: [30],
        warmupRuns: 0,
        measuredRuns: 1,
        seed: 1,
        workers: 8,
        memoryMeasured: false,
      },
      outcome,
      { environment: collectEnvironment(), generatedAt: new Date(0), totalSeconds: 0 },
    );
    const timings = timingsCsv(report).trimEnd().split('\r\n');
    expect(timings).toHaveLength(3);
    expect(timings[0]).toBe(
      'algorithm,expected_complexity,shape,nodes,edges,runs,median_ms,min_ms,mean_ms,max_ms,stddev_ms,ns_per_element,retained_heap_kb',
    );
    expect(timings[1]).toBe(`bfs,O(V + E),tree,30,29,1,2,2,2,2,0,${2e6 / 59},`);
    const scheduling = schedulingCsv(report).trimEnd().split('\r\n');
    expect(scheduling).toHaveLength(5);
    expect(scheduling[1]!.startsWith('tree,30,29,sequential,1,')).toBe(true);
    expect(isBenchmarkReport(JSON.parse(JSON.stringify(report)))).toBe(true);
  });

  it('recognises what is not a report', () => {
    for (const value of [null, 'text', {}, { schemaVersion: 2, rows: [] }, { schemaVersion: 1 }]) {
      expect(isBenchmarkReport(value)).toBe(false);
    }
    // Right outer shape, but nothing to render: these crashed the report writer.
    const lists = { schemaVersion: 1, rows: [], scheduling: [], skipped: [] };
    expect(isBenchmarkReport({ ...lists, environment: null, settings: null })).toBe(false);
    expect(isBenchmarkReport({ ...lists, environment: {}, settings: {} })).toBe(false);
  });
});

describe('Markdown report', () => {
  const row = (algorithm: string, nodeCount: number, medianMs: number, stddevMs = 0) => ({
    algorithm,
    expected: 'O(V + E)',
    shape: 'chain' as const,
    nodeCount,
    edgeCount: nodeCount - 1,
    runs: 3,
    minMs: medianMs,
    medianMs,
    meanMs: medianMs,
    maxMs: medianMs,
    stddevMs,
    nsPerElement: (medianMs * 1e6) / (2 * nodeCount - 1),
    retainedHeapKb: 12.4,
  });

  it('measures growth from the smallest size of at least 1,000 nodes', () => {
    expect(referenceSize([100, 1000, 5000, 50000])).toBe(1000);
    expect(referenceSize([50000, 2500, 100])).toBe(2500);
    expect(referenceSize([100, 200])).toBe(100);
    expect(referenceSize([5000])).toBe(5000);
  });

  it('growth is 1 for exactly linear timings and 2 when time per element doubles', () => {
    const linear = [row('bfs', 1000, 1999e-6 * 100), row('bfs', 4000, 7999e-6 * 100)];
    expect(growthFactor(linear, 1000)).toBeCloseTo(1, 12);
    const doubled = [row('bfs', 1000, 1999e-6 * 100), row('bfs', 4000, 7999e-6 * 200)];
    expect(growthFactor(doubled, 1000)).toBeCloseTo(2, 12);
    expect(growthFactor([row('bfs', 1000, 1)], 1000)).toBeNull();
    expect(growthFactor([row('bfs', 1000, 0), row('bfs', 4000, 1)], 1000)).toBeNull();
  });

  it('flags a measurement whose deviation is more than a fifth of its median', () => {
    expect(isNoisy(row('bfs', 1000, 10, 2))).toBe(false);
    expect(isNoisy(row('bfs', 1000, 10, 2.1))).toBe(true);
    expect(isNoisy(row('bfs', 1000, 0, 1))).toBe(false);
  });

  it('copies every figure from the report and marks noisy cells', () => {
    const report = buildReport(
      {
        shapes: ['chain'],
        sizes: [1000, 4000],
        warmupRuns: 1,
        measuredRuns: 3,
        seed: 7,
        workers: 8,
        memoryMeasured: true,
      },
      {
        rows: [row('bfs', 1000, 1.5), row('bfs', 4000, 12.25, 5)],
        scheduling: [
          {
            shape: 'chain',
            nodeCount: 4000,
            edgeCount: 3999,
            strategy: 'fifo',
            workers: 8,
            makespan: 41234,
            speedup: 1,
            utilization: 0.125,
            totalIdleTime: 288638,
            lowerBound: 41234,
            gapToLowerBound: 0,
          },
        ],
        skipped: [
          { algorithm: 'critical-path', shape: 'cyclic', reason: 'needs an acyclic graph' },
        ],
      },
      { environment: collectEnvironment(), generatedAt: new Date(0), totalSeconds: 12.5 },
    );
    const text = renderMarkdownReport(report);
    expect(text).toContain('| `bfs` | O(V + E) | 1.500 | ~12.250 | 2.04x |');
    expect(text).toContain('| Generator seed | 7 |');
    expect(text).toContain('| Duration of the run | 12.5 s |');
    expect(text).toContain('In this run 1 of 2 measurements are noisy');
    expect(text).toContain('Edges: 999 at 1,000 nodes, 3,999 at 4,000 nodes.');
    expect(text).toContain('| chain | fifo | 8 | 41,234 | 1.00x | 12.5% | 288,638 | 0.00% |');
    expect(text).toContain('- `critical-path` on `cyclic`: needs an acyclic graph.');
    expect(text).toContain('| `bfs` | 12 | 12 |');
    expect(text).toContain(process.version);
    expect(text.startsWith('# Benchmark results\n\n> **Generated file.**')).toBe(true);
  });

  it('leaves out the sections it has no data for', () => {
    const report = buildReport(
      {
        shapes: ['chain'],
        sizes: [1000],
        warmupRuns: 0,
        measuredRuns: 1,
        seed: 1,
        workers: 8,
        memoryMeasured: false,
      },
      { rows: [row('bfs', 1000, 1)], scheduling: [], skipped: [] },
      { environment: collectEnvironment(), generatedAt: new Date(0), totalSeconds: 1 },
    );
    const text = renderMarkdownReport(report);
    expect(text).not.toContain('## Size of the results');
    expect(text).not.toContain('## Scheduling strategies');
    expect(text).not.toContain('## Not measured');
    expect(text).toContain('| `bfs` | O(V + E) | 1.000 | - |');
  });
});
