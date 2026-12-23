import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { buildGraph, topologicalSortKahn, type GraphData } from '@graphforge/algorithms';
import {
  BENCHMARK_CASES,
  collectEnvironment,
  isBenchmarkReport,
  measureGraph,
} from '@graphforge/benchmarks';
import {
  maxTotalBenchmarkRuns,
  type BenchmarkReport,
  type GraphBenchmark,
  type GraphBenchmarkRequest,
} from '@graphforge/shared';
import { AppError } from '../../errors';

/** The file `pnpm benchmark` writes, relative to this source file. */
export const DEFAULT_RESULTS_PATH = fileURLToPath(
  new URL('../../../../../benchmarks/results/benchmark-results.json', import.meta.url),
);

/**
 * Reads the published benchmark report. The API never produces these numbers
 * itself and has no built-in copy: if the file is missing, it says so.
 */
export async function loadBenchmarkReport(path: string): Promise<BenchmarkReport> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch {
    throw new AppError(
      404,
      'BENCHMARKS_NOT_AVAILABLE',
      'No benchmark results have been published. Run `pnpm benchmark` to create them.',
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  if (!isBenchmarkReport(parsed)) {
    throw new AppError(
      500,
      'BENCHMARKS_UNREADABLE',
      'The benchmark results file is not in the expected format. Run `pnpm benchmark` again.',
    );
  }
  return parsed;
}

/**
 * Times the algorithms on one stored graph, inside this process.
 *
 * Each timing surrounds only the algorithm call, so it contains no HTTP or
 * database time. The work runs on the server's single thread: other requests
 * wait until it finishes, which is why the run counts are capped by the
 * request schema and, for large graphs, by `maxTotalBenchmarkRuns`.
 */
export function benchmarkGraph(data: GraphData, request: GraphBenchmarkRequest): GraphBenchmark {
  const known = new Set(BENCHMARK_CASES.map((benchmarkCase) => benchmarkCase.id));
  const unknown = request.algorithms?.filter((id) => !known.has(id)) ?? [];
  if (unknown.length > 0) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Request validation failed', [
      {
        path: 'algorithms',
        message: `Unknown algorithm: ${unknown.join(', ')}. Known: ${[...known].join(', ')}`,
      },
    ]);
  }

  if (data.nodes.length === 0) {
    throw new AppError(
      422,
      'EMPTY_GRAPH',
      'The graph has no nodes, so there is nothing to measure.',
    );
  }

  // The measurement occupies one of the few analysis workers, so its size is limited.
  const requested = request.warmup + request.runs;
  const allowed = maxTotalBenchmarkRuns(data.nodes.length, data.edges.length);
  if (requested > allowed) {
    const size = `${data.nodes.length} nodes and ${data.edges.length} edges`;
    throw new AppError(
      422,
      'BENCHMARK_TOO_LARGE',
      allowed === 0
        ? `This graph (${size}) is too large to benchmark through the API. Use \`pnpm benchmark\` instead.`
        : `This graph has ${size}, so one request may ask for at most ${allowed} runs in total (warm-up + timed); ${requested} were requested. Ask for fewer runs, or use \`pnpm benchmark\`.`,
      { maxTotalRuns: allowed, requestedRuns: requested },
    );
  }
  const graph = buildGraph(data);
  const cyclic = topologicalSortKahn(graph).hasCycle;
  const { rows, skipped } = measureGraph(
    { data, graph, cyclic },
    { warmupRuns: request.warmup, measuredRuns: request.runs },
    request.algorithms,
  );

  return {
    nodeCount: graph.vertexCount,
    edgeCount: graph.edgeCount,
    cyclic,
    warmupRuns: request.warmup,
    measuredRuns: request.runs,
    environment: collectEnvironment(),
    rows,
    skipped,
  };
}
