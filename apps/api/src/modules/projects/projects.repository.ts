import type { GraphVersionSummary, ProjectDetail, ProjectSummary } from '@graphforge/shared';
import { desc, eq } from 'drizzle-orm';
import type { Database } from '../../db/client';
import { projects } from '../../db/schema';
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

/** All projects, newest first. */
export async function listProjects(db: Database): Promise<ProjectSummary[]> {
  const rows = await db.select().from(projects).orderBy(desc(projects.createdAt));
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

/** One project with all of its graph versions, or `null` if it does not exist. */
export async function getProject(db: Database, id: string): Promise<ProjectDetail | null> {
  const [row] = await db.select().from(projects).where(eq(projects.id, id));
  if (row === undefined) {
    return null;
  }
  const versions = await summariseVersions(db, [id]);
  return { ...toSummary(row, versions), versions };
}
