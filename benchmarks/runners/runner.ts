import { buildGraph, compareStrategies } from '@graphforge/algorithms';
import type {
  AlgorithmTiming,
  BenchmarkRow,
  SchedulingBenchmarkRow,
  SkippedCombination,
} from '@graphforge/shared';
import { CYCLIC_SHAPES, generateShape, type GraphShape } from '../generators/shapes';
import {
  BENCHMARK_CASES,
  BENCHMARK_WORKERS,
  type BenchmarkCase,
  type BenchmarkInput,
} from './cases';
import { measure, measureRetainedHeap } from './timing';

export interface MeasureSettings {
  warmupRuns: number;
  measuredRuns: number;
  /** Clock override for tests. */
  now?: () => number;
  /**
   * Forces a garbage collection (Node's `global.gc`, available with
   * `--expose-gc`). When given, the heap retained by each result is measured.
   */
  gc?: () => void;
}

export interface BenchmarkConfig extends MeasureSettings {
  shapes: readonly GraphShape[];
  /** Node counts to generate for each shape. */
  sizes: readonly number[];
  /** Case ids to run; all cases when omitted. */
  algorithms?: readonly string[];
  /** Seed for the graph generators. */
  seed: number;
  /** Called after each measurement, e.g. to print progress. */
  onRow?: (row: BenchmarkRow) => void;
}

export interface BenchmarkOutcome {
  rows: BenchmarkRow[];
  scheduling: SchedulingBenchmarkRow[];
  skipped: SkippedCombination[];
}

/**
 * Measures the selected algorithms on one already-built graph.
 *
 * Each algorithm is warmed up, timed, and its last result verified. A failed
 * verification throws: a wrong answer must not become a published number.
 * Algorithms that need an acyclic graph are skipped on a cyclic one.
 *
 * @throws Error if an algorithm id is unknown or a result fails verification.
 */
export function measureGraph(
  input: BenchmarkInput,
  settings: MeasureSettings,
  algorithms?: readonly string[],
): { rows: AlgorithmTiming[]; skipped: string[] } {
  const rows: AlgorithmTiming[] = [];
  const skipped: string[] = [];
  const elements = input.data.nodes.length + input.data.edges.length;

  for (const benchmarkCase of selectCases(algorithms)) {
    if (input.cyclic && !benchmarkCase.acceptsCyclic) {
      skipped.push(benchmarkCase.id);
      continue;
    }
    const task = () => benchmarkCase.run(input);
    const { stats, lastResult } = measure(task, settings);
    const problem = benchmarkCase.verify(lastResult, input);
    if (problem !== null) {
      throw new Error(`Benchmark "${benchmarkCase.id}" produced a wrong result: ${problem}`);
    }
    rows.push({
      algorithm: benchmarkCase.id,
      expected: benchmarkCase.expected,
      nodeCount: input.data.nodes.length,
      edgeCount: input.data.edges.length,
      ...stats,
      nsPerElement: elements > 0 ? (stats.medianMs * 1e6) / elements : 0,
      retainedHeapKb: measureRetainedHeap(task, settings.gc),
    });
  }
  return { rows, skipped };
}

/**
 * Runs every selected algorithm on every (shape, size) combination, and
 * compares the scheduling strategies on every acyclic one.
 *
 * For each combination the graph is generated and built once, outside the
 * timed region (except for the `build-graph` case, which times exactly that).
 */
export function runBenchmarks(config: BenchmarkConfig): BenchmarkOutcome {
  const cases = selectCases(config.algorithms);
  const rows: BenchmarkRow[] = [];
  const scheduling: SchedulingBenchmarkRow[] = [];
  const skipped: SkippedCombination[] = [];

  for (const shape of config.shapes) {
    const cyclic = CYCLIC_SHAPES.has(shape);
    for (const benchmarkCase of cases) {
      if (cyclic && !benchmarkCase.acceptsCyclic) {
        skipped.push({
          algorithm: benchmarkCase.id,
          shape,
          reason: 'the algorithm requires an acyclic graph',
        });
      }
    }

    for (const nodeCount of config.sizes) {
      const data = generateShape(shape, nodeCount, config.seed);
      const input: BenchmarkInput = { data, graph: buildGraph(data), cyclic };

      let measured;
      try {
        measured = measureGraph(input, config, config.algorithms);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(`${reason} (shape ${shape}, ${nodeCount} nodes)`, { cause: error });
      }
      for (const timing of measured.rows) {
        const row: BenchmarkRow = { ...timing, shape };
        rows.push(row);
        config.onRow?.(row);
      }

      if (!cyclic) {
        scheduling.push(...compareScheduling(shape, input));
      }
    }
  }
  return { rows, scheduling, skipped };
}

/**
 * Schedule quality of each strategy on one graph: makespan, speed-up,
 * utilisation and idle time. These are exact results of the scheduler, not
 * timings, so they are the same on every machine.
 */
export function compareScheduling(
  shape: GraphShape,
  input: BenchmarkInput,
): SchedulingBenchmarkRow[] {
  return compareStrategies(input.graph, BENCHMARK_WORKERS).results.map((result) => ({
    shape,
    nodeCount: input.data.nodes.length,
    edgeCount: input.data.edges.length,
    strategy: result.schedule.strategy,
    workers: result.schedule.workers,
    makespan: result.metrics.makespan,
    speedup: result.metrics.speedup,
    utilization: result.metrics.utilization,
    totalIdleTime: result.metrics.totalIdleTime,
    lowerBound: result.metrics.lowerBound,
    gapToLowerBound: result.metrics.gapToLowerBound,
  }));
}

function selectCases(ids: readonly string[] | undefined): readonly BenchmarkCase[] {
  if (ids === undefined) return BENCHMARK_CASES;
  const known = new Map(BENCHMARK_CASES.map((benchmarkCase) => [benchmarkCase.id, benchmarkCase]));
  return ids.map((id) => {
    const found = known.get(id);
    if (found === undefined) {
      throw new Error(`Unknown algorithm "${id}". Known: ${[...known.keys()].join(', ')}`);
    }
    return found;
  });
}
