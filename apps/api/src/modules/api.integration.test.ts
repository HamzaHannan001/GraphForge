import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app';
import type { DatabaseConnection } from '../db/client';
import { createTestDatabase } from '../db/test-database';
import { createGraphVersion } from './graphs/graphs.repository';

// Integration tests: real Fastify app + real SQL against an in-process PostgreSQL.

const specGraph = {
  nodes: [
    { id: 'DB', duration: 5 },
    { id: 'AUTH', duration: 8 },
    { id: 'DASH', duration: 10 },
    { id: 'ANALYTICS', duration: 12 },
    { id: 'REPORT', duration: 6 },
  ],
  edges: [
    { from: 'DB', to: 'AUTH' },
    { from: 'DB', to: 'ANALYTICS' },
    { from: 'AUTH', to: 'DASH' },
    { from: 'ANALYTICS', to: 'REPORT' },
  ],
};

const cyclicGraph = {
  nodes: ['A', 'B', 'C'].map((id) => ({ id, duration: 1 })),
  edges: [
    { from: 'A', to: 'B' },
    { from: 'B', to: 'C' },
    { from: 'C', to: 'A' },
  ],
};

const MISSING_ID = '00000000-0000-4000-8000-000000000000';

let database: DatabaseConnection;
let app: FastifyInstance;

beforeAll(async () => {
  database = await createTestDatabase();
  app = await buildApp({ corsOrigin: 'http://localhost:3000', db: database.db });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await database.close();
});

async function post(url: string, payload?: unknown) {
  return app.inject({ method: 'POST', url, payload: payload as object | undefined });
}

async function createProject(name = 'Demo'): Promise<string> {
  const response = await post('/api/projects', { name });
  expect(response.statusCode).toBe(201);
  return response.json().data.id;
}

async function createGraph(projectId: string, graph: unknown): Promise<string> {
  const response = await post(`/api/projects/${projectId}/graphs`, graph);
  expect(response.statusCode).toBe(201);
  return response.json().data.id;
}

describe('projects', () => {
  it('creates a project and returns it', async () => {
    const response = await post('/api/projects', {
      name: '  Payments  ',
      description: 'Billing services',
    });
    expect(response.statusCode).toBe(201);
    const { success, data } = response.json();
    expect(success).toBe(true);
    expect(data).toMatchObject({
      name: 'Payments',
      description: 'Billing services',
      versionCount: 0,
      latestVersion: null,
    });
    expect(data.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(Number.isNaN(Date.parse(data.createdAt))).toBe(false);
  });

  it('rejects an invalid project with field-level details', async () => {
    const response = await post('/api/projects', { name: '   ' });
    expect(response.statusCode).toBe(400);
    const body = response.json();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.details[0].path).toBe('name');

    expect((await post('/api/projects', {})).statusCode).toBe(400);
    expect((await post('/api/projects', { name: 'x'.repeat(121) })).statusCode).toBe(400);
  });

  it('lists projects with their latest version', async () => {
    const withGraph = await createProject('Listed with graph');
    const empty = await createProject('Listed empty');
    await createGraph(withGraph, specGraph);

    const response = await app.inject({ method: 'GET', url: '/api/projects' });
    expect(response.statusCode).toBe(200);
    const projects: { id: string; versionCount: number; latestVersion: unknown }[] =
      response.json().data;
    expect(projects.find((p) => p.id === withGraph)).toMatchObject({
      versionCount: 1,
      latestVersion: { version: 1, nodeCount: 5, edgeCount: 4 },
    });
    expect(projects.find((p) => p.id === empty)).toMatchObject({
      versionCount: 0,
      latestVersion: null,
    });
  });

  it('pages the project list, newest first, with the total in a header', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push(await createProject(`Paged ${i}`));
    const first = await app.inject({ method: 'GET', url: '/api/projects?limit=2' });
    const second = await app.inject({ method: 'GET', url: '/api/projects?limit=2&offset=2' });
    const total = Number(first.headers['x-total-count']);
    expect(total).toBeGreaterThanOrEqual(5);
    const page1 = first.json().data.map((p: { id: string }) => p.id);
    const page2 = second.json().data.map((p: { id: string }) => p.id);
    expect(page1).toEqual([ids[4], ids[3]]);
    expect(page2).toEqual([ids[2], ids[1]]);

    const all = await app.inject({ method: 'GET', url: '/api/projects?limit=200' });
    expect(all.json().data).toHaveLength(Math.min(total, 200));
    for (const bad of ['limit=0', 'limit=201', 'offset=-1', 'limit=abc']) {
      const response = await app.inject({ method: 'GET', url: `/api/projects?${bad}` });
      expect(response.statusCode).toBe(400);
    }
  });

  it('gets one project with all versions, newest first', async () => {
    const projectId = await createProject('Versioned');
    await createGraph(projectId, specGraph);
    await createGraph(projectId, cyclicGraph);

    const response = await app.inject({ method: 'GET', url: `/api/projects/${projectId}` });
    expect(response.statusCode).toBe(200);
    const { data } = response.json();
    expect(data.versionCount).toBe(2);
    expect(data.versions.map((v: { version: number }) => v.version)).toEqual([2, 1]);
    expect(data.versions[0]).toMatchObject({ nodeCount: 3, edgeCount: 3 });
    expect(data.versions[1]).toMatchObject({ nodeCount: 5, edgeCount: 4 });
    expect(data.latestVersion.version).toBe(2);
  });

  it('returns 404 for an unknown project and 400 for a malformed id', async () => {
    const missing = await app.inject({ method: 'GET', url: `/api/projects/${MISSING_ID}` });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error).toEqual({ code: 'NOT_FOUND', message: 'Project not found' });

    const malformed = await app.inject({ method: 'GET', url: '/api/projects/not-a-uuid' });
    expect(malformed.statusCode).toBe(400);
    expect(malformed.json().error.code).toBe('VALIDATION_ERROR');
  });
});

describe('renaming and deleting projects', () => {
  async function patch(url: string, payload: unknown) {
    return app.inject({ method: 'PATCH', url, payload: payload as object });
  }

  it('renames a project, changes its description, and keeps its versions', async () => {
    const projectId = await createProject('Old name');
    await createGraph(projectId, specGraph);

    const renamed = await patch(`/api/projects/${projectId}`, { name: '  New name  ' });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json().data).toMatchObject({
      name: 'New name',
      description: '',
      versionCount: 1,
    });

    const described = await patch(`/api/projects/${projectId}`, { description: 'Shop build' });
    expect(described.json().data).toMatchObject({ name: 'New name', description: 'Shop build' });

    const fetched = await app.inject({ method: 'GET', url: `/api/projects/${projectId}` });
    expect(fetched.json().data).toMatchObject({ name: 'New name', description: 'Shop build' });
  });

  it('rejects an empty change, an empty name and a malformed id with 400', async () => {
    const projectId = await createProject();
    for (const body of [{}, { name: '   ' }, { name: 'x'.repeat(121) }]) {
      const response = await patch(`/api/projects/${projectId}`, body);
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe('VALIDATION_ERROR');
    }
    expect((await patch('/api/projects/not-a-uuid', { name: 'X' })).statusCode).toBe(400);
  });

  it('returns 404 when renaming or deleting an unknown project', async () => {
    expect((await patch(`/api/projects/${MISSING_ID}`, { name: 'X' })).statusCode).toBe(404);
    const deleted = await app.inject({ method: 'DELETE', url: `/api/projects/${MISSING_ID}` });
    expect(deleted.statusCode).toBe(404);
    expect(deleted.json().error).toEqual({ code: 'NOT_FOUND', message: 'Project not found' });
  });

  it('deletes a project with all of its graph versions, nodes and edges', async () => {
    const keptId = await createProject('Kept');
    const keptVersion = await createGraph(keptId, specGraph);
    const projectId = await createProject('Doomed');
    const versionIds = [
      await createGraph(projectId, specGraph),
      await createGraph(projectId, cyclicGraph),
    ];

    const deleted = await app.inject({ method: 'DELETE', url: `/api/projects/${projectId}` });
    expect(deleted.statusCode).toBe(204);
    expect(deleted.body).toBe('');

    expect(
      (await app.inject({ method: 'GET', url: `/api/projects/${projectId}` })).statusCode,
    ).toBe(404);
    for (const id of versionIds) {
      expect((await app.inject({ method: 'GET', url: `/api/graphs/${id}` })).statusCode).toBe(404);
    }
    const list = await app.inject({ method: 'GET', url: '/api/projects' });
    const ids = list.json().data.map((project: { id: string }) => project.id);
    expect(ids).not.toContain(projectId);
    expect(ids).toContain(keptId);

    // Nothing else was touched, and a second delete is a 404.
    const kept = await app.inject({ method: 'GET', url: `/api/graphs/${keptVersion}` });
    expect(kept.json().data.graph).toEqual(specGraph);
    const again = await app.inject({ method: 'DELETE', url: `/api/projects/${projectId}` });
    expect(again.statusCode).toBe(404);
  });

  it('leaves no node, edge or version rows behind (they have no foreign keys)', async () => {
    const projectId = await createProject('Orphan check');
    await createGraph(projectId, specGraph);
    await createGraph(projectId, cyclicGraph);
    const counts = async () => {
      const result = await database.db.execute(sql`
        select
          (select count(*) from graph_versions where project_id = ${projectId})::int as versions,
          (select count(*) from graph_nodes n where not exists
             (select 1 from graph_versions v where v.id = n.graph_version_id))::int as orphan_nodes,
          (select count(*) from graph_edges e where not exists
             (select 1 from graph_versions v where v.id = e.graph_version_id))::int as orphan_edges
      `);
      return (result as unknown as { rows: Record<string, number>[] }).rows[0];
    };
    expect(await counts()).toEqual({ versions: 2, orphan_nodes: 0, orphan_edges: 0 });
    await app.inject({ method: 'DELETE', url: `/api/projects/${projectId}` });
    expect(await counts()).toEqual({ versions: 0, orphan_nodes: 0, orphan_edges: 0 });
  });

  it('an edge to an unknown node is refused by the store itself and nothing is kept', async () => {
    // The route validates first; this calls the repository directly to prove
    // the second line of defence (NOT NULL on the resolved node ids).
    const projectId = await createProject('Store guard');
    const broken = { nodes: [{ id: 'A', duration: 1 }], edges: [{ from: 'A', to: 'GHOST' }] };
    const nodeCount = async () => {
      const result = await database.db.execute(sql`select count(*)::int as n from graph_nodes`);
      return (result as unknown as { rows: { n: number }[] }).rows[0]!.n;
    };
    const before = await nodeCount();
    await expect(createGraphVersion(database.db, projectId, broken)).rejects.toThrow();
    expect(await nodeCount()).toBe(before);
    const project = await app.inject({ method: 'GET', url: `/api/projects/${projectId}` });
    expect(project.json().data.versionCount).toBe(0);
  });

  it('compresses large answers when the client accepts it', async () => {
    const big = {
      nodes: Array.from({ length: 2000 }, (_, i) => ({ id: `task-${i}`, duration: 1 + (i % 9) })),
      edges: Array.from({ length: 1999 }, (_, i) => ({ from: `task-${i}`, to: `task-${i + 1}` })),
    };
    const versionId = await createGraph(await createProject('Compression'), big);
    const plain = await app.inject({
      method: 'POST',
      url: `/api/graphs/${versionId}/simulate`,
      payload: { workers: 4 },
    });
    const zipped = await app.inject({
      method: 'POST',
      url: `/api/graphs/${versionId}/simulate`,
      payload: { workers: 4 },
      headers: { 'accept-encoding': 'gzip' },
    });
    expect(zipped.statusCode).toBe(200);
    expect(zipped.headers['content-encoding']).toBe('gzip');
    expect(zipped.rawPayload.length).toBeLessThan(plain.rawPayload.length / 4);
    const { gunzipSync } = await import('node:zlib');
    expect(JSON.parse(gunzipSync(zipped.rawPayload).toString())).toEqual(plain.json());
  });

  it('allows PATCH and DELETE from the web origin (CORS preflight)', async () => {
    const response = await app.inject({
      method: 'OPTIONS',
      url: `/api/projects/${MISSING_ID}`,
      headers: {
        origin: 'http://localhost:3000',
        'access-control-request-method': 'DELETE',
      },
    });
    expect(response.statusCode).toBe(204);
    const allowed = String(response.headers['access-control-allow-methods']);
    expect(allowed).toContain('PATCH');
    expect(allowed).toContain('DELETE');
  });
});

describe('graph versions (import / export)', () => {
  it('imports a graph and exports it unchanged', async () => {
    const projectId = await createProject();
    const created = await post(`/api/projects/${projectId}/graphs`, specGraph);
    expect(created.statusCode).toBe(201);
    expect(created.json().data).toMatchObject({
      projectId,
      version: 1,
      nodeCount: 5,
      edgeCount: 4,
    });

    const fetched = await app.inject({
      method: 'GET',
      url: `/api/graphs/${created.json().data.id}`,
    });
    expect(fetched.statusCode).toBe(200);
    expect(fetched.json().data.graph).toEqual(specGraph);
    expect(fetched.json().data.version).toBe(1);
  });

  it('preserves node order, edge order, metadata and fractional durations', async () => {
    const graph = {
      nodes: [
        { id: 'zeta', duration: 0.5, metadata: { owner: 'core', tags: ['a', 'b'] } },
        { id: 'alpha', duration: 0 },
        { id: 'mid', duration: 2.25 },
      ],
      edges: [
        { from: 'mid', to: 'alpha' },
        { from: 'zeta', to: 'mid' },
      ],
    };
    const versionId = await createGraph(await createProject(), graph);
    const fetched = await app.inject({ method: 'GET', url: `/api/graphs/${versionId}` });
    expect(fetched.json().data.graph).toEqual(graph);
  });

  it('numbers versions 1, 2, 3 and never changes an existing version', async () => {
    const projectId = await createProject();
    const first = await createGraph(projectId, specGraph);
    const second = await createGraph(projectId, cyclicGraph);
    const third = await createGraph(projectId, { nodes: [], edges: [] });

    const versions = await Promise.all(
      [first, second, third].map(async (id) => {
        const response = await app.inject({ method: 'GET', url: `/api/graphs/${id}` });
        return response.json().data;
      }),
    );
    expect(versions.map((v) => v.version)).toEqual([1, 2, 3]);
    // Version 1 still holds its original content after later versions were created.
    expect(versions[0].graph).toEqual(specGraph);
    expect(versions[1].graph).toEqual(cyclicGraph);
    expect(versions[2].graph).toEqual({ nodes: [], edges: [] });
  });

  it('keeps version numbers independent between projects', async () => {
    const a = await createProject('A');
    const b = await createProject('B');
    await createGraph(a, specGraph);
    const response = await post(`/api/projects/${b}/graphs`, specGraph);
    expect(response.json().data.version).toBe(1);
  });

  it('assigns distinct version numbers to concurrent imports', async () => {
    const projectId = await createProject();
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => post(`/api/projects/${projectId}/graphs`, specGraph)),
    );
    expect(responses.every((r) => r.statusCode === 201)).toBe(true);
    const numbers = responses.map((r) => r.json().data.version).sort();
    expect(numbers).toEqual([1, 2, 3, 4, 5]);
  });

  it('rejects a malformed document (shape) with 400', async () => {
    const projectId = await createProject();
    const response = await post(`/api/projects/${projectId}/graphs`, {
      nodes: [{ id: 'A', duration: 'five' }],
      edges: [],
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION_ERROR');
    expect((await post(`/api/projects/${projectId}/graphs`, {})).statusCode).toBe(400);
  });

  it('rejects duplicate ids, duplicate edges and unknown references with 422 and stores nothing', async () => {
    const projectId = await createProject();
    const response = await post(`/api/projects/${projectId}/graphs`, {
      nodes: [
        { id: 'A', duration: 1 },
        { id: 'A', duration: 2 },
        { id: 'B', duration: 1 },
      ],
      edges: [
        { from: 'A', to: 'B' },
        { from: 'A', to: 'B' },
        { from: 'A', to: 'GHOST' },
      ],
    });
    expect(response.statusCode).toBe(422);
    const { error } = response.json();
    expect(error.code).toBe('INVALID_GRAPH');
    expect(error.message).toBe('Graph is invalid (3 problems)');
    expect(error.details.map((issue: { code: string }) => issue.code)).toEqual([
      'DUPLICATE_NODE_ID',
      'DUPLICATE_EDGE',
      'INVALID_EDGE_REFERENCE',
    ]);

    const project = await app.inject({ method: 'GET', url: `/api/projects/${projectId}` });
    expect(project.json().data.versionCount).toBe(0);
  });

  it('accepts a cyclic graph: cycles are reported by analysis, not rejected at import', async () => {
    const response = await post(`/api/projects/${await createProject()}/graphs`, cyclicGraph);
    expect(response.statusCode).toBe(201);
  });

  it('returns 404 when the project or graph does not exist', async () => {
    expect((await post(`/api/projects/${MISSING_ID}/graphs`, specGraph)).statusCode).toBe(404);
    const graph = await app.inject({ method: 'GET', url: `/api/graphs/${MISSING_ID}` });
    expect(graph.statusCode).toBe(404);
    expect(graph.json().error.message).toBe('Graph not found');
  });

  it('stores and returns a 5,000-node graph with 15,000 edges', async () => {
    const nodes = Array.from({ length: 5000 }, (_, i) => ({ id: `N${i}`, duration: (i % 9) + 1 }));
    const edges = [];
    for (let i = 0; i < 5000; i++) {
      for (const step of [1, 2, 3]) {
        if (i + step < 5000) edges.push({ from: `N${i}`, to: `N${i + step}` });
      }
    }
    const versionId = await createGraph(await createProject('Large'), { nodes, edges });
    const fetched = await app.inject({ method: 'GET', url: `/api/graphs/${versionId}` });
    const data = fetched.json().data;
    expect(data.nodeCount).toBe(5000);
    expect(data.edgeCount).toBe(14994);
    expect(data.graph.nodes[4999]).toEqual({ id: 'N4999', duration: 5 });
    expect(data.graph.edges[14993]).toEqual({ from: 'N4998', to: 'N4999' });

    const sorted = await post(`/api/graphs/${versionId}/topological-sort`);
    expect(sorted.json().data.order).toHaveLength(5000);
  }, 60_000);
});

describe('analysis endpoints', () => {
  let acyclicId: string;
  let cyclicId: string;

  beforeAll(async () => {
    const projectId = await createProject('Analysis');
    acyclicId = await createGraph(projectId, specGraph);
    cyclicId = await createGraph(projectId, cyclicGraph);
  });

  it('validate: reports validity and statistics', async () => {
    const response = await post(`/api/graphs/${acyclicId}/validate`);
    expect(response.statusCode).toBe(200);
    expect(response.json().data).toEqual({
      valid: true,
      issues: [],
      statistics: {
        nodeCount: 5,
        edgeCount: 4,
        totalDuration: 41,
        isAcyclic: true,
        cyclicComponentCount: 0,
        maxDepth: 2,
        averageDepth: 1.2,
        sourceCount: 1,
        sinkCount: 2,
      },
      // Tasks by dependency depth; the graph view draws one row per level.
      levels: [['DB'], ['AUTH', 'ANALYTICS'], ['DASH', 'REPORT']],
    });
    const cyclic = await post(`/api/graphs/${cyclicId}/validate`);
    expect(cyclic.json().data.valid).toBe(true);
    expect(cyclic.json().data.statistics.isAcyclic).toBe(false);
    // Depth is undefined when there is a cycle.
    expect(cyclic.json().data.levels).toBeNull();
  });

  it('traverse: BFS and DFS from a start node', async () => {
    const breadth = await post(`/api/graphs/${acyclicId}/traverse`, {
      algorithm: 'bfs',
      start: 'DB',
    });
    expect(breadth.statusCode).toBe(200);
    expect(breadth.json().data.order).toEqual(['DB', 'AUTH', 'ANALYTICS', 'DASH', 'REPORT']);
    expect(breadth.json().data.nodes[3]).toEqual({ id: 'DASH', step: 3, parent: 'AUTH', level: 2 });

    const depth = await post(`/api/graphs/${acyclicId}/traverse`, {
      algorithm: 'dfs',
      start: 'DB',
    });
    expect(depth.json().data.order).toEqual(['DB', 'AUTH', 'DASH', 'ANALYTICS', 'REPORT']);
    expect(depth.json().data.postOrder).toEqual(['DASH', 'AUTH', 'REPORT', 'ANALYTICS', 'DB']);
  });

  it('traverse: 400 for a bad request body, 404 for an unknown start node', async () => {
    const badAlgorithm = await post(`/api/graphs/${acyclicId}/traverse`, {
      algorithm: 'dijkstra',
      start: 'DB',
    });
    expect(badAlgorithm.statusCode).toBe(400);
    expect((await post(`/api/graphs/${acyclicId}/traverse`, {})).statusCode).toBe(400);
    expect((await post(`/api/graphs/${acyclicId}/traverse`)).statusCode).toBe(400);

    const unknownStart = await post(`/api/graphs/${acyclicId}/traverse`, {
      algorithm: 'bfs',
      start: 'NOPE',
    });
    expect(unknownStart.statusCode).toBe(404);
    expect(unknownStart.json().error.code).toBe('VERTEX_NOT_FOUND');
  });

  it('topological-sort: an order for a DAG, the blocked set for a cyclic graph', async () => {
    const sorted = await post(`/api/graphs/${acyclicId}/topological-sort`);
    expect(sorted.json().data).toEqual({
      hasCycle: false,
      order: ['DB', 'AUTH', 'ANALYTICS', 'DASH', 'REPORT'],
      unprocessed: [],
    });
    const blocked = await post(`/api/graphs/${cyclicId}/topological-sort`);
    expect(blocked.statusCode).toBe(200);
    expect(blocked.json().data).toEqual({
      hasCycle: true,
      order: [],
      unprocessed: ['A', 'B', 'C'],
    });
  });

  it('cycles: reports the cycle path, components and highlight', async () => {
    const clean = await post(`/api/graphs/${acyclicId}/cycles`);
    expect(clean.json().data).toMatchObject({ hasCycle: false, cycle: null, cyclicComponents: [] });

    const cyclic = await post(`/api/graphs/${cyclicId}/cycles`);
    expect(cyclic.statusCode).toBe(200);
    expect(cyclic.json().data).toEqual({
      hasCycle: true,
      cycle: ['A', 'B', 'C', 'A'],
      components: [['A', 'B', 'C']],
      cyclicComponents: [['A', 'B', 'C']],
      highlight: { nodes: ['A', 'B', 'C'], edges: cyclicGraph.edges },
    });
  });

  it('critical-path: timings for a DAG, 409 for a cyclic graph', async () => {
    const response = await post(`/api/graphs/${acyclicId}/critical-path`);
    expect(response.statusCode).toBe(200);
    const { data } = response.json();
    expect(data.projectDuration).toBe(23);
    expect(data.criticalPath).toEqual(['DB', 'AUTH', 'DASH']);
    expect(data.tasks).toHaveLength(5);

    const conflict = await post(`/api/graphs/${cyclicId}/critical-path`);
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json().error.code).toBe('CYCLE_DETECTED');
    expect(conflict.json().error.details).toEqual({ unprocessed: ['A', 'B', 'C'] });
  });

  it('every analysis endpoint returns 404 for an unknown graph and 400 for a malformed id', async () => {
    for (const path of ['validate', 'topological-sort', 'cycles', 'critical-path']) {
      expect((await post(`/api/graphs/${MISSING_ID}/${path}`)).statusCode).toBe(404);
      expect((await post(`/api/graphs/nope/${path}`)).statusCode).toBe(400);
    }
    const traverse = await post(`/api/graphs/${MISSING_ID}/traverse`, {
      algorithm: 'bfs',
      start: 'A',
    });
    expect(traverse.statusCode).toBe(404);
  });
});

describe('database integrity', () => {
  it('deleting a project removes its versions, nodes and edges', async () => {
    const { graphVersions, graphNodes, graphEdges } = await import('../db/schema');
    const { deleteProject } = await import('./projects/projects.repository');
    const { eq, count } = await import('drizzle-orm');
    const projectId = await createProject('To delete');
    const versionId = await createGraph(projectId, specGraph);

    expect(await deleteProject(database.db, projectId)).toBe(true);

    const [versions] = await database.db
      .select({ value: count() })
      .from(graphVersions)
      .where(eq(graphVersions.projectId, projectId));
    const [nodes] = await database.db
      .select({ value: count() })
      .from(graphNodes)
      .where(eq(graphNodes.graphVersionId, versionId));
    const [edges] = await database.db
      .select({ value: count() })
      .from(graphEdges)
      .where(eq(graphEdges.graphVersionId, versionId));
    expect([versions!.value, nodes!.value, edges!.value]).toEqual([0, 0, 0]);
  });

  it('the database itself rejects a duplicate node name within one version', async () => {
    const { graphNodes } = await import('../db/schema');
    const versionId = await createGraph(await createProject(), specGraph);
    await expect(
      database.db
        .insert(graphNodes)
        .values({ graphVersionId: versionId, name: 'DB', duration: 1, position: 99 }),
    ).rejects.toThrow();
  });
});
