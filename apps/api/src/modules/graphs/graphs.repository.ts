import type {
  GraphInput,
  GraphNodeInput,
  GraphVersionDetail,
  GraphVersionSummary,
} from '@graphforge/shared';
import { asc, count, eq, inArray, max } from 'drizzle-orm';
import type { Database } from '../../db/client';
import { graphEdges, graphNodes, graphVersions, projects } from '../../db/schema';

/** Rows per INSERT statement; keeps each statement well under PostgreSQL's parameter limit. */
const INSERT_CHUNK_SIZE = 1000;

function chunks<T>(items: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    result.push(items.slice(i, i + size));
  }
  return result;
}

/**
 * Stores `graph` as the next version of a project.
 *
 * Everything happens in one transaction: either the version with all of its
 * nodes and edges exists afterwards, or nothing does. The project row is
 * locked first, so two concurrent requests cannot both compute the same next
 * version number.
 *
 * The caller must have validated the graph (unique node ids, valid edge
 * references, no duplicate edges); the database constraints are a second
 * line of defence.
 *
 * @returns the new version, or `null` if the project does not exist.
 */
export async function createGraphVersion(
  db: Database,
  projectId: string,
  graph: GraphInput,
): Promise<GraphVersionSummary | null> {
  return db.transaction(async (tx) => {
    const [project] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, projectId))
      .for('update');
    if (project === undefined) {
      return null;
    }

    const [latest] = await tx
      .select({ value: max(graphVersions.version) })
      .from(graphVersions)
      .where(eq(graphVersions.projectId, projectId));
    const version = (latest?.value ?? 0) + 1;

    const [created] = await tx.insert(graphVersions).values({ projectId, version }).returning();
    const versionId = created!.id;

    // Insert nodes, remembering the database id generated for each node name.
    const nodeIdByName = new Map<string, string>();
    const nodeRows = graph.nodes.map((node, position) => ({
      graphVersionId: versionId,
      name: node.id,
      duration: node.duration,
      metadata: node.metadata ?? null,
      position,
    }));
    for (const batch of chunks(nodeRows, INSERT_CHUNK_SIZE)) {
      const inserted = await tx
        .insert(graphNodes)
        .values(batch)
        .returning({ id: graphNodes.id, name: graphNodes.name });
      for (const row of inserted) {
        nodeIdByName.set(row.name, row.id);
      }
    }

    const edgeRows = graph.edges.map((edge, position) => ({
      graphVersionId: versionId,
      sourceId: nodeIdByName.get(edge.from)!,
      targetId: nodeIdByName.get(edge.to)!,
      position,
    }));
    for (const batch of chunks(edgeRows, INSERT_CHUNK_SIZE)) {
      await tx.insert(graphEdges).values(batch);
    }

    return {
      id: versionId,
      projectId,
      version,
      nodeCount: graph.nodes.length,
      edgeCount: graph.edges.length,
      createdAt: created!.createdAt.toISOString(),
    };
  });
}

/** Loads a graph version with its full content, or `null` if it does not exist. */
export async function getGraphVersion(
  db: Database,
  versionId: string,
): Promise<GraphVersionDetail | null> {
  const [version] = await db.select().from(graphVersions).where(eq(graphVersions.id, versionId));
  if (version === undefined) {
    return null;
  }

  const nodeRows = await db
    .select()
    .from(graphNodes)
    .where(eq(graphNodes.graphVersionId, versionId))
    .orderBy(asc(graphNodes.position));
  const edgeRows = await db
    .select()
    .from(graphEdges)
    .where(eq(graphEdges.graphVersionId, versionId))
    .orderBy(asc(graphEdges.position));

  const nameById = new Map(nodeRows.map((row) => [row.id, row.name]));

  const nodes: GraphNodeInput[] = nodeRows.map((row) => {
    const node: GraphNodeInput = { id: row.name, duration: row.duration };
    if (row.metadata !== null) {
      node.metadata = row.metadata;
    }
    return node;
  });

  return {
    id: version.id,
    projectId: version.projectId,
    version: version.version,
    nodeCount: nodeRows.length,
    edgeCount: edgeRows.length,
    createdAt: version.createdAt.toISOString(),
    graph: {
      nodes,
      edges: edgeRows.map((row) => ({
        from: nameById.get(row.sourceId)!,
        to: nameById.get(row.targetId)!,
      })),
    },
  };
}

/**
 * Summaries (with node and edge counts) of the given versions, newest first
 * within each project. Uses three queries regardless of how many versions.
 */
export async function summariseVersions(
  db: Database,
  projectIds: readonly string[],
): Promise<GraphVersionSummary[]> {
  if (projectIds.length === 0) {
    return [];
  }
  const versions = await db
    .select()
    .from(graphVersions)
    .where(inArray(graphVersions.projectId, [...projectIds]));
  if (versions.length === 0) {
    return [];
  }
  const versionIds = versions.map((version) => version.id);

  const nodeCounts = await db
    .select({ versionId: graphNodes.graphVersionId, value: count() })
    .from(graphNodes)
    .where(inArray(graphNodes.graphVersionId, versionIds))
    .groupBy(graphNodes.graphVersionId);
  const edgeCounts = await db
    .select({ versionId: graphEdges.graphVersionId, value: count() })
    .from(graphEdges)
    .where(inArray(graphEdges.graphVersionId, versionIds))
    .groupBy(graphEdges.graphVersionId);

  const nodeCountOf = new Map(nodeCounts.map((row) => [row.versionId, row.value]));
  const edgeCountOf = new Map(edgeCounts.map((row) => [row.versionId, row.value]));

  return versions
    .sort((a, b) => b.version - a.version)
    .map((version) => ({
      id: version.id,
      projectId: version.projectId,
      version: version.version,
      nodeCount: nodeCountOf.get(version.id) ?? 0,
      edgeCount: edgeCountOf.get(version.id) ?? 0,
      createdAt: version.createdAt.toISOString(),
    }));
}
