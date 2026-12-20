import { z } from 'zod';

const MAX_RUNS = 30;

/** Body of `POST /api/graphs/:id/benchmark`. Counts are capped because the work blocks the server. */
export const graphBenchmarkRequestSchema = z
  .object({
    /** Timed runs per algorithm. */
    runs: z.number().int().min(1).max(MAX_RUNS).default(10),
    /** Untimed runs before measuring. */
    warmup: z.number().int().min(0).max(10).default(2),
    /** Algorithm ids to measure. Defaults to all of them. */
    algorithms: z
      .array(z.string().trim().min(1))
      .min(1)
      .max(20)
      // A repeated id would be measured again, outside the size budget.
      .refine((list) => new Set(list).size === list.length, 'Algorithms must not repeat')
      .optional(),
  })
  // A POST without a body means "use the defaults".
  .default({ runs: 10, warmup: 2 });

export type GraphBenchmarkRequest = z.infer<typeof graphBenchmarkRequestSchema>;

/** Query of `GET /api/benchmarks/csv`. */
export const benchmarkCsvQuerySchema = z.object({
  table: z.enum(['timings', 'scheduling']).default('timings'),
});

/**
 * Benchmarking a stored graph occupies one of the API's analysis worker
 * threads for its whole duration, so the work one request may ask for is limited: runs (warm-up + timed)
 * multiplied by graph size (nodes + edges) may not exceed this number.
 * On the development machine that is a few seconds of work.
 */
export const BENCHMARK_ELEMENT_RUN_BUDGET = 400_000;

/** Largest total of timed runs in one request (the schema's own cap). */
export const MAX_BENCHMARK_RUNS = MAX_RUNS;

/**
 * The most runs (warm-up + timed) one benchmark request may ask for on a
 * graph with this many nodes and edges. 0 means the graph is too large to
 * benchmark through the API at all.
 */
export function maxTotalBenchmarkRuns(nodeCount: number, edgeCount: number): number {
  const elements = Math.max(1, nodeCount + edgeCount);
  return Math.floor(BENCHMARK_ELEMENT_RUN_BUDGET / elements);
}
