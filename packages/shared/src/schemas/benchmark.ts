import { z } from 'zod';

/** Body of `POST /api/graphs/:id/benchmark`. Counts are capped because the work blocks the server. */
export const graphBenchmarkRequestSchema = z
  .object({
    /** Timed runs per algorithm. */
    runs: z.number().int().min(1).max(30).default(10),
    /** Untimed runs before measuring. */
    warmup: z.number().int().min(0).max(10).default(2),
    /** Algorithm ids to measure. Defaults to all of them. */
    algorithms: z.array(z.string().trim().min(1)).min(1).max(20).optional(),
  })
  // A POST without a body means "use the defaults".
  .default({ runs: 10, warmup: 2 });

export type GraphBenchmarkRequest = z.infer<typeof graphBenchmarkRequestSchema>;

/** Query of `GET /api/benchmarks/csv`. */
export const benchmarkCsvQuerySchema = z.object({
  table: z.enum(['timings', 'scheduling']).default('timings'),
});
