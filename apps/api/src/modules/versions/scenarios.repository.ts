import type { SavedScenario, WhatIfRequest } from '@graphforge/shared';
import { and, desc, eq } from 'drizzle-orm';
import type { Database } from '../../db/client';
import { whatIfScenarios } from '../../db/schema';

type Row = typeof whatIfScenarios.$inferSelect;

const toScenario = (row: Row): SavedScenario => ({
  id: row.id,
  graphVersionId: row.graphVersionId,
  name: row.name,
  request: row.request,
  createdAt: row.createdAt.toISOString(),
});

/** Scenarios of one graph version, newest first. */
export async function listScenarios(db: Database, versionId: string): Promise<SavedScenario[]> {
  const rows = await db
    .select()
    .from(whatIfScenarios)
    .where(eq(whatIfScenarios.graphVersionId, versionId))
    .orderBy(desc(whatIfScenarios.createdAt), desc(whatIfScenarios.id));
  return rows.map(toScenario);
}

export async function saveScenario(
  db: Database,
  versionId: string,
  input: { name: string; request: WhatIfRequest },
): Promise<SavedScenario> {
  const [row] = await db
    .insert(whatIfScenarios)
    .values({ graphVersionId: versionId, name: input.name, request: input.request })
    .returning();
  return toScenario(row!);
}

/** `false` if the version has no scenario with this id. */
export async function deleteScenario(
  db: Database,
  versionId: string,
  scenarioId: string,
): Promise<boolean> {
  const rows = await db
    .delete(whatIfScenarios)
    .where(and(eq(whatIfScenarios.id, scenarioId), eq(whatIfScenarios.graphVersionId, versionId)))
    .returning({ id: whatIfScenarios.id });
  return rows.length > 0;
}
