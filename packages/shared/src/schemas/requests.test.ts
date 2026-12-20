import { describe, expect, it } from 'vitest';
import { traverseRequestSchema } from './analysis';
import {
  BENCHMARK_ELEMENT_RUN_BUDGET,
  MAX_BENCHMARK_RUNS,
  benchmarkCsvQuerySchema,
  graphBenchmarkRequestSchema,
  maxTotalBenchmarkRuns,
} from './benchmark';
import {
  MAX_WORKERS,
  SCHEDULING_STRATEGY_IDS,
  incrementalRequestSchema,
  scalingRequestSchema,
  simulateRequestSchema,
  whatIfRequestSchema,
} from './optimizer';
import { MAX_DURATION, graphInputSchema } from './graph';
import { createProjectSchema, idParamSchema, updateProjectSchema } from './project';
import { isStorableJson, isStorableText } from './text';

const ok = (schema: { safeParse: (value: unknown) => { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;

describe('updateProjectSchema', () => {
  it('accepts a name, a description or both, trimmed', () => {
    expect(updateProjectSchema.parse({ name: ' A ' })).toEqual({ name: 'A' });
    expect(updateProjectSchema.parse({ description: '' })).toEqual({ description: '' });
    expect(updateProjectSchema.parse({ name: 'A', description: 'B' })).toEqual({
      name: 'A',
      description: 'B',
    });
  });

  it('rejects an empty change and the same bad values as creation', () => {
    for (const body of [{}, { name: '' }, { name: '  ' }, { name: 'x'.repeat(121) }, { name: 1 }]) {
      expect(ok(updateProjectSchema, body)).toBe(false);
    }
    expect(ok(updateProjectSchema, { description: 'x'.repeat(2001) })).toBe(false);
  });
});

describe('createProjectSchema', () => {
  it('trims the name and defaults the description', () => {
    expect(createProjectSchema.parse({ name: '  Build  ' })).toEqual({
      name: 'Build',
      description: '',
    });
  });

  it('rejects an empty, whitespace-only, missing or over-long name', () => {
    for (const name of ['', '   ', undefined, 42, 'x'.repeat(121)]) {
      expect(ok(createProjectSchema, { name })).toBe(false);
    }
    expect(ok(createProjectSchema, { name: 'x'.repeat(120) })).toBe(true);
  });

  it('limits the description to 2000 characters', () => {
    expect(ok(createProjectSchema, { name: 'a', description: 'd'.repeat(2000) })).toBe(true);
    expect(ok(createProjectSchema, { name: 'a', description: 'd'.repeat(2001) })).toBe(false);
  });
});

describe('idParamSchema', () => {
  it('accepts a UUID and nothing else', () => {
    expect(ok(idParamSchema, { id: '00000000-0000-4000-8000-000000000000' })).toBe(true);
    for (const id of ['1', 'not-a-uuid', '', "1' OR '1'='1", undefined]) {
      expect(ok(idParamSchema, { id })).toBe(false);
    }
  });
});

describe('traverseRequestSchema', () => {
  it('accepts bfs and dfs with a start node', () => {
    expect(traverseRequestSchema.parse({ algorithm: 'bfs', start: ' A ' })).toEqual({
      algorithm: 'bfs',
      start: 'A',
    });
    expect(ok(traverseRequestSchema, { algorithm: 'dfs', start: 'A' })).toBe(true);
  });

  it('rejects another algorithm or a missing start', () => {
    expect(ok(traverseRequestSchema, { algorithm: 'dijkstra', start: 'A' })).toBe(false);
    expect(ok(traverseRequestSchema, { algorithm: 'bfs' })).toBe(false);
    expect(ok(traverseRequestSchema, { algorithm: 'bfs', start: '  ' })).toBe(false);
  });
});

describe('simulateRequestSchema', () => {
  it('defaults to all strategies', () => {
    expect(simulateRequestSchema.parse({ workers: 4 })).toEqual({
      workers: 4,
      strategies: [...SCHEDULING_STRATEGY_IDS],
    });
  });

  it('accepts worker counts from 1 to the maximum only', () => {
    expect(ok(simulateRequestSchema, { workers: 1 })).toBe(true);
    expect(ok(simulateRequestSchema, { workers: MAX_WORKERS })).toBe(true);
    for (const workers of [0, -1, MAX_WORKERS + 1, 2.5, '4', null, undefined, Infinity, NaN]) {
      expect(ok(simulateRequestSchema, { workers })).toBe(false);
    }
  });

  it('rejects empty, repeated or unknown strategies', () => {
    expect(ok(simulateRequestSchema, { workers: 2, strategies: [] })).toBe(false);
    expect(ok(simulateRequestSchema, { workers: 2, strategies: ['fifo', 'fifo'] })).toBe(false);
    expect(ok(simulateRequestSchema, { workers: 2, strategies: ['magic'] })).toBe(false);
    expect(ok(simulateRequestSchema, { workers: 2, strategies: ['fifo', 'sequential'] })).toBe(
      true,
    );
  });

  it('limits the scaling range like the worker count', () => {
    expect(ok(simulateRequestSchema, { workers: 2, scalingUpTo: 16 })).toBe(true);
    expect(ok(simulateRequestSchema, { workers: 2, scalingUpTo: MAX_WORKERS + 1 })).toBe(false);
    expect(ok(simulateRequestSchema, { workers: 2, scalingUpTo: 0 })).toBe(false);
  });
});

describe('incrementalRequestSchema', () => {
  it('defaults to one worker and critical path first', () => {
    expect(incrementalRequestSchema.parse({ changed: ['A'] })).toEqual({
      changed: ['A'],
      workers: 1,
      strategy: 'critical-path-first',
    });
  });

  it('needs at least one non-empty node id', () => {
    for (const changed of [[], [''], ['  '], 'A', undefined, [1]]) {
      expect(ok(incrementalRequestSchema, { changed })).toBe(false);
    }
  });

  it('limits the number of changed nodes', () => {
    const many = (count: number) => Array.from({ length: count }, (_, index) => `n${index}`);
    expect(ok(incrementalRequestSchema, { changed: many(10_000) })).toBe(true);
    expect(ok(incrementalRequestSchema, { changed: many(10_001) })).toBe(false);
  });
});

describe('whatIfRequestSchema', () => {
  const settings = { workers: 2, strategy: 'fifo' };

  it('defaults the duration changes to none', () => {
    expect(whatIfRequestSchema.parse({ baseline: settings, scenario: settings })).toEqual({
      baseline: settings,
      scenario: { ...settings, durations: [] },
    });
  });

  it('needs both configurations in full', () => {
    expect(ok(whatIfRequestSchema, { baseline: settings })).toBe(false);
    expect(ok(whatIfRequestSchema, { scenario: settings })).toBe(false);
    expect(ok(whatIfRequestSchema, { baseline: { workers: 2 }, scenario: settings })).toBe(false);
    expect(ok(whatIfRequestSchema, { baseline: settings, scenario: { strategy: 'fifo' } })).toBe(
      false,
    );
  });

  it('accepts zero and fractional durations, rejects negative, huge and non-numeric ones', () => {
    const withDuration = (duration: unknown) => ({
      baseline: settings,
      scenario: { ...settings, durations: [{ id: 'A', duration }] },
    });
    expect(ok(whatIfRequestSchema, withDuration(0))).toBe(true);
    expect(ok(whatIfRequestSchema, withDuration(2.5))).toBe(true);
    for (const duration of [-1, 1e10, '3', null, NaN, Infinity]) {
      expect(ok(whatIfRequestSchema, withDuration(duration))).toBe(false);
    }
  });

  it('allows a node only one new duration', () => {
    const durations = [
      { id: 'A', duration: 1 },
      { id: 'A', duration: 2 },
    ];
    expect(
      ok(whatIfRequestSchema, { baseline: settings, scenario: { ...settings, durations } }),
    ).toBe(false);
  });
});

describe('graphBenchmarkRequestSchema', () => {
  it('uses the defaults for a missing or empty body', () => {
    expect(graphBenchmarkRequestSchema.parse(undefined)).toEqual({ runs: 10, warmup: 2 });
    expect(graphBenchmarkRequestSchema.parse({})).toEqual({ runs: 10, warmup: 2 });
  });

  it('caps the run counts, because the work blocks the server', () => {
    expect(ok(graphBenchmarkRequestSchema, { runs: 30, warmup: 10 })).toBe(true);
    expect(ok(graphBenchmarkRequestSchema, { warmup: 0 })).toBe(true);
    for (const body of [{ runs: 31 }, { runs: 0 }, { warmup: 11 }, { warmup: -1 }, { runs: 1.5 }]) {
      expect(ok(graphBenchmarkRequestSchema, body)).toBe(false);
    }
  });

  it('needs at least one algorithm when the list is given', () => {
    expect(ok(graphBenchmarkRequestSchema, { algorithms: ['bfs'] })).toBe(true);
    expect(ok(graphBenchmarkRequestSchema, { algorithms: [] })).toBe(false);
    expect(ok(graphBenchmarkRequestSchema, { algorithms: [' '] })).toBe(false);
  });
});

describe('benchmarkCsvQuerySchema', () => {
  it('defaults to the timings table and rejects unknown tables', () => {
    expect(benchmarkCsvQuerySchema.parse({})).toEqual({ table: 'timings' });
    expect(benchmarkCsvQuerySchema.parse({ table: 'scheduling' })).toEqual({ table: 'scheduling' });
    expect(ok(benchmarkCsvQuerySchema, { table: '../../etc/passwd' })).toBe(false);
  });
});

describe('scalingRequestSchema', () => {
  const parallel = ['fifo', 'critical-path-first', 'longest-processing-time'];

  it('defaults to 16 workers and the parallel strategies, with or without a body', () => {
    expect(scalingRequestSchema.parse(undefined)).toEqual({ upTo: 16, strategies: parallel });
    expect(scalingRequestSchema.parse({})).toEqual({ upTo: 16, strategies: parallel });
    expect(scalingRequestSchema.parse({ upTo: 4 })).toEqual({ upTo: 4, strategies: parallel });
  });

  it('limits the range like any worker count', () => {
    expect(ok(scalingRequestSchema, { upTo: MAX_WORKERS })).toBe(true);
    for (const upTo of [0, MAX_WORKERS + 1, 1.5, '8']) {
      expect(ok(scalingRequestSchema, { upTo })).toBe(false);
    }
  });
});

describe('maxTotalBenchmarkRuns', () => {
  it('divides the budget by the graph size, rounding down', () => {
    expect(maxTotalBenchmarkRuns(40_000, 0)).toBe(10);
    expect(maxTotalBenchmarkRuns(25_000, 75_000)).toBe(4);
    expect(maxTotalBenchmarkRuns(50_000, 150_000)).toBe(2);
    expect(maxTotalBenchmarkRuns(20_000, 19_999)).toBe(10);
    expect(maxTotalBenchmarkRuns(400_001, 0)).toBe(0);
  });

  it('never limits a small graph below the largest request the schema accepts', () => {
    // 30 timed + 10 warm-up runs.
    expect(maxTotalBenchmarkRuns(1000, 3000)).toBeGreaterThanOrEqual(MAX_BENCHMARK_RUNS + 10);
    expect(maxTotalBenchmarkRuns(0, 0)).toBe(BENCHMARK_ELEMENT_RUN_BUDGET);
  });
});

describe('text the database cannot store', () => {
  const NUL = String.fromCharCode(0);
  const HALF = String.fromCharCode(0xd83d); // first half of an emoji, alone

  it('recognises NUL and unpaired surrogates, and nothing else', () => {
    expect(isStorableText('plain')).toBe(true);
    expect(isStorableText('')).toBe(true);
    expect(isStorableText('emoji 😀 and accents é')).toBe(true);
    expect(isStorableText('a' + NUL + 'b')).toBe(false);
    expect(isStorableText(HALF)).toBe(false);
    expect(isStorableText('x' + String.fromCharCode(0xde00))).toBe(false);
    // The text backslash-u-0000 is six ordinary characters, not a NUL.
    expect(isStorableText('\\u0000')).toBe(true);
  });

  it('checks keys and nested strings of JSON values', () => {
    expect(isStorableJson({ a: [1, 'x', { b: null, c: true }] })).toBe(true);
    expect(isStorableJson({ a: [{ b: 'x' + NUL }] })).toBe(false);
    expect(isStorableJson({ ['k' + HALF]: 1 })).toBe(false);
  });

  it('is refused in project names, descriptions, node ids and metadata', () => {
    expect(ok(createProjectSchema, { name: 'a' + NUL })).toBe(false);
    expect(ok(createProjectSchema, { name: 'a', description: HALF })).toBe(false);
    const node = (extra: object) => ({ nodes: [{ id: 'A', duration: 1, ...extra }], edges: [] });
    expect(ok(graphInputSchema, node({}))).toBe(true);
    expect(ok(graphInputSchema, node({ id: 'A' + NUL }))).toBe(false);
    expect(ok(graphInputSchema, node({ id: HALF }))).toBe(false);
    expect(ok(graphInputSchema, node({ metadata: { owner: 'team', tags: ['x'] } }))).toBe(true);
    expect(ok(graphInputSchema, node({ metadata: { owner: NUL } }))).toBe(false);
  });
});

describe('duration limit', () => {
  it('accepts up to one billion and refuses more', () => {
    const node = (duration: number) => ({ nodes: [{ id: 'A', duration }], edges: [] });
    expect(ok(graphInputSchema, node(MAX_DURATION))).toBe(true);
    expect(ok(graphInputSchema, node(MAX_DURATION + 1))).toBe(false);
    expect(ok(graphInputSchema, node(1e308))).toBe(false);
  });
});

describe('benchmark algorithms', () => {
  it('may not repeat', () => {
    expect(ok(graphBenchmarkRequestSchema, { algorithms: ['bfs', 'dfs'] })).toBe(true);
    expect(ok(graphBenchmarkRequestSchema, { algorithms: ['bfs', 'bfs'] })).toBe(false);
  });
});
