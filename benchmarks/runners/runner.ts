import { buildGraph } from '@graphforge/algorithms';
import { CYCLIC_SHAPES, generateShape, type GraphShape } from '../generators/shapes';
import { BENCHMARK_CASES, type BenchmarkCase, type BenchmarkInput } from './cases';
import { measure, type TimingStats } from './timing';

export interface BenchmarkConfig {
  shapes: readonly GraphShape[];
  /** Node counts to generate for each shape. */
  sizes: readonly number[];
  /** Case ids to run; all cases when omitted. */
  algorithms?: readonly string[];
  warmupRuns: number;
  measuredRuns: number;
  /** Seed for the graph generators. */
  seed: number;
  /** Clock override for tests. */
  now?: () => number;
  /** Called after each measurement, e.g. to print progress. */
  onRow?: (row: BenchmarkRow) => void;
}

export interface BenchmarkRow extends TimingStats {
  algorithm: string;
  /** Complexity claimed in the documentation for this algorithm. */
  expected: string;
  shape: GraphShape;
  nodeCount: number;
  edgeCount: number;
}

export interface SkippedCombination {
  algorithm: string;
  shape: GraphShape;
  reason: string;
}

export interface BenchmarkOutcome {
  rows: BenchmarkRow[];
  skipped: SkippedCombination[];
}

/**
 * Runs every selected algorithm on every (shape, size) combination.
 *
 * For each combination the graph is generated and built once, outside the
 * timed region (except for the `build-graph` case, which times exactly that).
 * Each algorithm is then measured and its last result verified. A failed
 * verification aborts the whole run: a wrong answer must not become a
 * published number.
 *
 * @throws Error if an algorithm id is unknown or a result fails verification.
 */
export function runBenchmarks(config: BenchmarkConfig): BenchmarkOutcome {
  const cases = selectCases(config.algorithms);
  const rows: BenchmarkRow[] = [];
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

      for (const benchmarkCase of cases) {
        if (cyclic && !benchmarkCase.acceptsCyclic) continue;

        const { stats, lastResult } = measure(() => benchmarkCase.run(input), {
          warmupRuns: config.warmupRuns,
          measuredRuns: config.measuredRuns,
          now: config.now,
        });
        const problem = benchmarkCase.verify(lastResult, input);
        if (problem !== null) {
          throw new Error(
            `Benchmark "${benchmarkCase.id}" on ${shape} (${nodeCount} nodes) produced a wrong result: ${problem}`,
          );
        }

        const row: BenchmarkRow = {
          algorithm: benchmarkCase.id,
          expected: benchmarkCase.expected,
          shape,
          nodeCount: data.nodes.length,
          edgeCount: data.edges.length,
          ...stats,
        };
        rows.push(row);
        config.onRow?.(row);
      }
    }
  }
  return { rows, skipped };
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
