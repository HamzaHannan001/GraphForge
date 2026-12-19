import { schedulingCsv, timingsCsv } from '@graphforge/benchmarks';
import { benchmarkCsvQuerySchema } from '@graphforge/shared';
import type { FastifyInstance } from 'fastify';
import { ok, parseInput } from '../../http';
import { loadBenchmarkReport } from './benchmarks.service';

/** Serves the benchmark report written by `pnpm benchmark`. Needs no database. */
export async function benchmarkRoutes(app: FastifyInstance, options: { resultsPath: string }) {
  app.get('/api/benchmarks', async () => ok(await loadBenchmarkReport(options.resultsPath)));

  // The same measurements as a CSV download.
  app.get('/api/benchmarks/csv', async (request, reply) => {
    const { table } = parseInput(benchmarkCsvQuerySchema, request.query);
    const report = await loadBenchmarkReport(options.resultsPath);
    return reply
      .header('content-type', 'text/csv; charset=utf-8')
      .header('content-disposition', `attachment; filename="graphforge-benchmark-${table}.csv"`)
      .send(table === 'scheduling' ? schedulingCsv(report) : timingsCsv(report));
  });
}
