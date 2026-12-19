import { buildGraph } from '@graphforge/algorithms';
import type { DashboardSummary, GraphStatistics, RecentGraphVersion } from '@graphforge/shared';
import type { FastifyInstance } from 'fastify';
import type { Database } from '../../db/client';
import { ok } from '../../http';
import { analyseStatistics } from '../analysis/analysis.service';
import { getGraphVersion, summariseVersions } from '../graphs/graphs.repository';
import { listProjects } from '../projects/projects.repository';

const RECENT_LIMIT = 8;

/**
 * Statistics of graph versions already analysed, by version id. A version
 * never changes once stored, so its statistics never do either, and the
 * dashboard only has to load and analyse a graph the first time it sees it.
 * Entries are small (nine numbers); the oldest is dropped beyond the limit.
 */
export class StatisticsCache {
  private readonly entries = new Map<string, GraphStatistics>();

  constructor(private readonly limit = 1000) {}

  get(versionId: string): GraphStatistics | undefined {
    return this.entries.get(versionId);
  }

  set(versionId: string, statistics: GraphStatistics): void {
    if (this.entries.size >= this.limit && !this.entries.has(versionId)) {
      // A Map iterates in insertion order, so the first key is the oldest.
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    this.entries.set(versionId, statistics);
  }

  get size(): number {
    return this.entries.size;
  }
}

/**
 * Builds the dashboard figures from stored data.
 *
 * The cycle and depth figures require running the analysis on the current
 * graph of every project: O(total nodes + total edges). With a `cache` that
 * is paid once per graph version instead of on every request.
 */
export async function buildDashboard(
  db: Database,
  cache: StatisticsCache = new StatisticsCache(),
): Promise<DashboardSummary> {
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
    let statistics = cache.get(project.latestVersion.id);
    if (statistics === undefined) {
      const version = await getGraphVersion(db, project.latestVersion.id);
      if (version === null) continue;
      statistics = analyseStatistics(buildGraph(version.graph));
      cache.set(version.id, statistics);
    }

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
  const cache = new StatisticsCache();
  app.get('/api/dashboard', async () => ok(await buildDashboard(options.db, cache)));
}
