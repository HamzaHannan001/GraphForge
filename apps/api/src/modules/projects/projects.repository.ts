import type { GraphVersionSummary, ProjectDetail, ProjectSummary } from '@graphforge/shared';
import { count, desc, eq, inArray } from 'drizzle-orm';
import type { Database } from '../../db/client';
import { graphEdges, graphNodes, graphVersions, projects } from '../../db/schema';
import { summariseVersions } from '../graphs/graphs.repository';

type ProjectRow = typeof projects.$inferSelect;

function toSummary(row: ProjectRow, versions: GraphVersionSummary[]): ProjectSummary {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    createdAt: row.createdAt.toISOString(),
    versionCount: versions.length,
    // `versions` is sorted newest first.
    latestVersion: versions[0] ?? null,
  };
}

export async function createProject(
  db: Database,
  input: { name: string; description: string },
): Promise<ProjectSummary> {
  const [row] = await db.insert(projects).values(input).returning();
  return toSummary(row!, []);
}

/**
 * Projects, newest first: all of them, or one page. The id breaks ties
 * between equal timestamps, so pages never overlap or skip a project.
 */
export async function listProjects(
  db: Database,
  page?: { limit: number; offset: number },
): Promise<ProjectSummary[]> {
  const query = db.select().from(projects).orderBy(desc(projects.createdAt), desc(projects.id));
  const rows = page === undefined ? await query : await query.limit(page.limit).offset(page.offset);
  const versions = await summariseVersions(
    db,
    rows.map((row) => row.id),
  );
  const versionsOf = new Map<string, GraphVersionSummary[]>();
  for (const version of versions) {
    const list = versionsOf.get(version.projectId);
    if (list === undefined) {
      versionsOf.set(version.projectId, [version]);
    } else {
      list.push(version);
    }
  }
  return rows.map((row) => toSummary(row, versionsOf.get(row.id) ?? []));
}

export async function countProjects(db: Database): Promise<number> {
  const [row] = await db.select({ value: count() }).from(projects);
  return row?.value ?? 0;
}

/** One project with all of its graph versions, or `null` if it does not exist. */
export async function getProject(db: Database, id: string): Promise<ProjectDetail | null> {
  const [row] = await db.select().from(projects).where(eq(projects.id, id));
  if (row === undefined) {
    return null;
  }
  const versions = await summariseVersions(db, [id]);
  return { ...toSummary(row, versions), versions };
}

/** Renames a project and/or changes its description; `null` if it does not exist. */
export async function updateProject(
  db: Database,
  id: string,
  changes: { name?: string; description?: string },
): Promise<ProjectDetail | null> {
  const [row] = await db.update(projects).set(changes).where(eq(projects.id, id)).returning();
  if (row === undefined) {
    return null;
  }
  return getProject(db, id);
}

/**
 * Deletes a project with all of its graph versions, nodes and edges, in one
 * transaction. Nodes and edges have no foreign keys (see schema.ts), so they
 * are deleted here explicitly; the versions then go with the project.
 * Returns `false` if the project did not exist.
 */
export async function deleteProject(db: Database, id: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const versionIds = tx
      .select({ id: graphVersions.id })
      .from(graphVersions)
      .where(eq(graphVersions.projectId, id));
    await tx.delete(graphEdges).where(inArray(graphEdges.graphVersionId, versionIds));
    await tx.delete(graphNodes).where(inArray(graphNodes.graphVersionId, versionIds));
    // Cascades to the (now empty) versions.
    const rows = await tx
      .delete(projects)
      .where(eq(projects.id, id))
      .returning({ id: projects.id });
    return rows.length > 0;
  });
}
