import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../app';
import type { DatabaseConnection } from '../../db/client';
import { createTestDatabase } from '../../db/test-database';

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

async function post(url: string, payload: unknown) {
  const response = await app.inject({ method: 'POST', url, payload: payload as object });
  expect(response.statusCode).toBe(201);
  return response.json().data;
}

const dashboard = async () =>
  (await app.inject({ method: 'GET', url: '/api/dashboard' })).json().data;

const chain = (ids: string[]) => ({
  nodes: ids.map((id) => ({ id, duration: 1 })),
  edges: ids.slice(1).map((to, i) => ({ from: ids[i]!, to })),
});

describe('GET /api/dashboard', () => {
  it('returns zeros for an empty database', async () => {
    expect(await dashboard()).toEqual({
      projectCount: 0,
      graphVersionCount: 0,
      totalNodes: 0,
      totalEdges: 0,
      projectsWithCycles: 0,
      cyclicComponentCount: 0,
      averageGraphDepth: null,
      recentVersions: [],
    });
  });

  it('aggregates the current graph of every project', async () => {
    // Project A: v1 is a 2-chain, v2 (current) is a 4-chain -> depth 3.
    const a = await post('/api/projects', { name: 'A' });
    await post(`/api/projects/${a.id}/graphs`, chain(['a1', 'a2']));
    await post(`/api/projects/${a.id}/graphs`, chain(['a1', 'a2', 'a3', 'a4']));
    // Project B: a 2-chain -> depth 1.
    const b = await post('/api/projects', { name: 'B' });
    await post(`/api/projects/${b.id}/graphs`, chain(['b1', 'b2']));
    // Project C: cyclic (two separate cycles).
    const c = await post('/api/projects', { name: 'C' });
    await post(`/api/projects/${c.id}/graphs`, {
      nodes: ['p', 'q', 'r'].map((id) => ({ id, duration: 1 })),
      edges: [
        { from: 'p', to: 'q' },
        { from: 'q', to: 'p' },
        { from: 'r', to: 'r' },
      ],
    });
    // Project D has no graph; project E has an empty graph. Neither affects depth.
    await post('/api/projects', { name: 'D' });
    const e = await post('/api/projects', { name: 'E' });
    await post(`/api/projects/${e.id}/graphs`, { nodes: [], edges: [] });

    const data = await dashboard();
    expect(data.projectCount).toBe(5);
    expect(data.graphVersionCount).toBe(5);
    // Only current versions count: 4 (A v2) + 2 (B) + 3 (C) + 0 (E).
    expect(data.totalNodes).toBe(9);
    expect(data.totalEdges).toBe(3 + 1 + 3);
    expect(data.projectsWithCycles).toBe(1);
    expect(data.cyclicComponentCount).toBe(2);
    // Mean of max depth over acyclic, non-empty current graphs: (3 + 1) / 2.
    expect(data.averageGraphDepth).toBe(2);

    expect(data.recentVersions).toHaveLength(5);
    const names = data.recentVersions.map((v: { projectName: string }) => v.projectName).sort();
    expect(names).toEqual(['A', 'A', 'B', 'C', 'E']);
    const created = data.recentVersions.map((v: { createdAt: string }) => v.createdAt);
    expect(created).toEqual([...created].sort().reverse());
  });
});
