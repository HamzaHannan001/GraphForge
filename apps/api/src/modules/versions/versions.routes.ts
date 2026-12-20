import {
  compareVersionsRequestSchema,
  idParamSchema,
  saveScenarioSchema,
  type VersionComparison,
} from '@graphforge/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AnalysisRunner } from '../../analysis/runner';
import type { Database } from '../../db/client';
import { AppError } from '../../errors';
import { ok, parseInput } from '../../http';
import { getGraphVersion } from '../graphs/graphs.repository';
import type { VersionDiff } from './compare.service';
import { deleteScenario, listScenarios, saveScenario } from './scenarios.repository';

const scenarioParamsSchema = z.object({
  id: z.uuid('Id must be a valid UUID'),
  scenarioId: z.uuid('Scenario id must be a valid UUID'),
});

/** Comparing graph versions, and what-if scenarios kept per version. */
export async function versionRoutes(
  app: FastifyInstance,
  options: { db: Database; analysis: AnalysisRunner },
) {
  const { db, analysis } = options;

  async function loadVersion(id: string, what = 'Graph') {
    const version = await getGraphVersion(db, id);
    if (version === null) throw AppError.notFound(what);
    return version;
  }

  // Differences from this version (before) to `other` (after).
  app.post('/api/graphs/:id/compare', async (request) => {
    const { id } = parseInput(idParamSchema, request.params);
    const body = parseInput(compareVersionsRequestSchema, request.body);
    const [before, after] = await Promise.all([
      loadVersion(id),
      loadVersion(body.other, 'Graph to compare with'),
    ]);
    const diff = await analysis.run<VersionDiff>({
      kind: 'compare',
      before: before.graph,
      after: after.graph,
      workers: body.workers,
    });
    const summary = ({ graph: _graph, ...rest }: typeof before) => rest;
    const result: VersionComparison = { before: summary(before), after: summary(after), ...diff };
    return ok(result);
  });

  app.get('/api/graphs/:id/scenarios', async (request) => {
    const { id } = parseInput(idParamSchema, request.params);
    await loadVersion(id);
    return ok(await listScenarios(db, id));
  });

  app.post('/api/graphs/:id/scenarios', async (request, reply) => {
    const { id } = parseInput(idParamSchema, request.params);
    const body = parseInput(saveScenarioSchema, request.body);
    const version = await loadVersion(id);
    // Duration changes must name tasks of this graph, as for the what-if analysis itself.
    const ids = new Set(version.graph.nodes.map((node) => node.id));
    const unknown = body.request.scenario.durations.filter((entry) => !ids.has(entry.id));
    if (unknown.length > 0) {
      throw new AppError(
        404,
        'VERTEX_NOT_FOUND',
        `Task "${unknown[0]!.id}" is not in this graph`,
        unknown.map((entry) => entry.id),
      );
    }
    return reply.status(201).send(ok(await saveScenario(db, id, body)));
  });

  app.delete('/api/graphs/:id/scenarios/:scenarioId', async (request, reply) => {
    const { id, scenarioId } = parseInput(scenarioParamsSchema, request.params);
    if (!(await deleteScenario(db, id, scenarioId))) throw AppError.notFound('Scenario');
    return reply.status(204).send();
  });
}
