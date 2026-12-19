import { buildGraph } from '@graphforge/algorithms';
import type { DashboardSummary, RecentGraphVersion } from '@graphforge/shared';
import type { FastifyInstance } from 'fastify';
import type { Database } from '../../db/client';
import { ok } from '../../http';
import { analyseStatistics } from '../analysis/analysis.service';
import { getGraphVersion, summariseVersions } from '../graphs/graphs.repository';
import { listProjects } from '../projects/projects.repository';

const RECENT_LIMIT = 8;

/**
 * Builds the dashboard figures from stored data.
 *
 * The cycle and depth figures require running the analysis on the current
 * graph of every project, so this costs O(total nodes + total edges) per
 * request. That is fine at the scale of this application; if it ever is not,
 * the per-version statistics can be cached, because versions are immutable.
 */
export async function buildDashboard(db: Database): Promise<DashboardSummary> {
  const projects = await listProjects(db);
  const nameOf = new Map(projects.map((project) => [project.id, project.name]));

  let totalNodes = 0;
  let totalEdges = 0;
  let projectsWithCycles = 0;
  let cyclicComponentCount = 0;
  let depthSum = 0;
  let depthSamples = 0;

  for (const project of projects) {
    if (project.latestVersion === null) continue;
    const version = await getGraphVersion(db, project.latestVersion.id);
    if (version === null) continue;
    const statistics = analyseStatistics(buildGraph(version.graph));

    totalNodes += statistics.nodeCount;
    totalEdges += statistics.edgeCount;
    cyclicComponentCount += statistics.cyclicComponentCount;
    if (!statistics.isAcyclic) {
      projectsWithCycles += 1;
    } else if (statistics.nodeCount > 0 && statistics.maxDepth !== null) {
      depthSum += statistics.maxDepth;
      depthSamples += 1;
    }
  }

  const versions = await summariseVersions(
    db,
    projects.map((project) => project.id),
  );
  const recentVersions: RecentGraphVersion[] = versions
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, RECENT_LIMIT)
    .map((version) => ({ ...version, projectName: nameOf.get(version.projectId) ?? '' }));

  return {
    projectCount: projects.length,
    graphVersionCount: versions.length,
    totalNodes,
    totalEdges,
    projectsWithCycles,
    cyclicComponentCount,
    averageGraphDepth: depthSamples === 0 ? null : depthSum / depthSamples,
    recentVersions,
  };
}

export async function dashboardRoutes(app: FastifyInstance, options: { db: Database }) {
  app.get('/api/dashboard', async () => ok(await buildDashboard(options.db)));
}
