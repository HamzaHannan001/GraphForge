import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WorkerPool } from '../../analysis/runner';
import { buildApp } from '../../app';
import type { DatabaseConnection } from '../../db/client';
import { createTestDatabase } from '../../db/test-database';

// Version comparison and saved what-if scenarios, through the real app on an
// in-process PostgreSQL. The comparison runs on a real worker thread.

const v1 = {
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

// AUTH slower (8 -> 20), REPORT removed, EXPORT added after DASH.
const v2 = {
  nodes: [
    { id: 'DB', duration: 5 },
    { id: 'AUTH', duration: 20 },
    { id: 'DASH', duration: 10 },
    { id: 'ANALYTICS', duration: 12 },
    { id: 'EXPORT', duration: 3 },
  ],
  edges: [
    { from: 'DB', to: 'AUTH' },
    { from: 'DB', to: 'ANALYTICS' },
    { from: 'AUTH', to: 'DASH' },
    { from: 'DASH', to: 'EXPORT' },
  ],
};

const cyclic = {
  nodes: [
    { id: 'A', duration: 1 },
    { id: 'B', duration: 1 },
  ],
  edges: [
    { from: 'A', to: 'B' },
    { from: 'B', to: 'A' },
  ],
};

const MISSING = '00000000-0000-4000-8000-000000000000';

let database: DatabaseConnection;
let pool: WorkerPool;
let app: FastifyInstance;
let projectId: string;
let first: string;
let second: string;

async function post(url: string, payload: unknown) {
  return app.inject({ method: 'POST', url, payload: payload as object });
}

beforeAll(async () => {
  database = await createTestDatabase();
  pool = new WorkerPool(1);
  app = await buildApp({ corsOrigin: 'http://localhost:3000', db: database.db, analysis: pool });
  projectId = (await post('/api/projects', { name: 'Versions' })).json().data.id;
  first = (await post(`/api/projects/${projectId}/graphs`, v1)).json().data.id;
  second = (await post(`/api/projects/${projectId}/graphs`, v2)).json().data.id;
});

afterAll(async () => {
  await app.close();
  await pool.close();
  await database.close();
});

describe('comparing two graph versions', () => {
  it('lists added, removed and changed nodes and edges', async () => {
    const response = await post(`/api/graphs/${first}/compare`, { other: second, workers: 2 });
    expect(response.statusCode).toBe(200);
    const data = response.json().data;
    expect(data.before).toMatchObject({ id: first, version: 1, projectName: 'Versions' });
    expect(data.after).toMatchObject({ id: second, version: 2 });
    expect(data.before.graph).toBeUndefined();
    expect(data.nodes).toEqual({
      added: ['EXPORT'],
      addedCount: 1,
      removed: ['REPORT'],
      removedCount: 1,
      durationChanged: [{ id: 'AUTH', before: 8, after: 20 }],
      durationChangedCount: 1,
      unchangedCount: 3,
    });
    expect(data.edges).toEqual({
      added: [{ from: 'DASH', to: 'EXPORT' }],
      addedCount: 1,
      removed: [{ from: 'ANALYTICS', to: 'REPORT' }],
      removedCount: 1,
    });
  });

  it('reports how the critical path, total work and makespan moved', async () => {
    const data = (await post(`/api/graphs/${first}/compare`, { other: second, workers: 2 })).json()
      .data;
    // v1: two chains of 23. v2: DB 5 + AUTH 20 + DASH 10 + EXPORT 3 = 38.
    expect(data.figures.before).toMatchObject({
      nodeCount: 5,
      edgeCount: 4,
      totalWork: 41,
      isAcyclic: true,
      criticalPathLength: 23,
    });
    expect(data.figures.after).toMatchObject({
      totalWork: 50,
      criticalPathLength: 38,
      criticalPath: ['DB', 'AUTH', 'DASH', 'EXPORT'],
    });
    // Two workers can reach the critical path in both versions.
    expect(data.figures.before.makespan).toBe(23);
    expect(data.figures.after.makespan).toBe(38);
    expect(data.workers).toBe(2);
  });

  it('compares with a cyclic version without a critical path or makespan for it', async () => {
    const cyclicId = (await post(`/api/projects/${projectId}/graphs`, cyclic)).json().data.id;
    const data = (await post(`/api/graphs/${first}/compare`, { other: cyclicId })).json().data;
    expect(data.figures.after).toMatchObject({
      isAcyclic: false,
      criticalPathLength: null,
      makespan: null,
      bestStrategy: null,
    });
    expect(data.workers).toBe(4);
    expect(data.nodes.removedCount).toBe(5);
  });

  it('a version compared with itself has no differences', async () => {
    const data = (await post(`/api/graphs/${first}/compare`, { other: first })).json().data;
    expect(data.nodes.addedCount + data.nodes.removedCount + data.nodes.durationChangedCount).toBe(
      0,
    );
    expect(data.edges.addedCount + data.edges.removedCount).toBe(0);
    expect(data.figures.before).toEqual(data.figures.after);
  });

  it('400 for a bad body, 404 for an unknown version on either side', async () => {
    expect((await post(`/api/graphs/${first}/compare`, {})).statusCode).toBe(400);
    expect((await post(`/api/graphs/${first}/compare`, { other: 'x' })).statusCode).toBe(400);
    expect(
      (await post(`/api/graphs/${first}/compare`, { other: second, workers: 0 })).statusCode,
    ).toBe(400);
    const missingOther = await post(`/api/graphs/${first}/compare`, { other: MISSING });
    expect(missingOther.statusCode).toBe(404);
    expect(missingOther.json().error.message).toBe('Graph to compare with not found');
    expect((await post(`/api/graphs/${MISSING}/compare`, { other: first })).statusCode).toBe(404);
  });
});

describe('saved what-if scenarios', () => {
  const request = {
    baseline: { workers: 2, strategy: 'fifo' },
    scenario: {
      workers: 4,
      strategy: 'critical-path-first',
      durations: [{ id: 'AUTH', duration: 3 }],
    },
  };

  it('saves, lists (newest first) and deletes scenarios of one version', async () => {
    const saved = await post(`/api/graphs/${first}/scenarios`, { name: ' Faster auth ', request });
    expect(saved.statusCode).toBe(201);
    expect(saved.json().data).toMatchObject({
      name: 'Faster auth',
      graphVersionId: first,
      request,
    });
    // Durations may be left out; they default to none.
    const other = await post(`/api/graphs/${first}/scenarios`, {
      name: 'Workers only',
      request: { baseline: request.baseline, scenario: { workers: 8, strategy: 'fifo' } },
    });
    expect(other.json().data.request.scenario).toEqual({
      workers: 8,
      strategy: 'fifo',
      durations: [],
    });

    const list = await app.inject({ method: 'GET', url: `/api/graphs/${first}/scenarios` });
    expect(list.json().data.map((s: { name: string }) => s.name)).toEqual([
      'Workers only',
      'Faster auth',
    ]);
    // Scenarios belong to one version.
    const elsewhere = await app.inject({ method: 'GET', url: `/api/graphs/${second}/scenarios` });
    expect(elsewhere.json().data).toEqual([]);

    const id = saved.json().data.id;
    const wrongVersion = await app.inject({
      method: 'DELETE',
      url: `/api/graphs/${second}/scenarios/${id}`,
    });
    expect(wrongVersion.statusCode).toBe(404);
    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/graphs/${first}/scenarios/${id}`,
    });
    expect(deleted.statusCode).toBe(204);
    const again = await app.inject({
      method: 'DELETE',
      url: `/api/graphs/${first}/scenarios/${id}`,
    });
    expect(again.statusCode).toBe(404);
  });

  it('a saved scenario gives the same answer when it is run', async () => {
    const saved = (await post(`/api/graphs/${first}/scenarios`, { name: 'Run me', request })).json()
      .data;
    const direct = await post(`/api/graphs/${first}/what-if`, request);
    const replayed = await post(`/api/graphs/${first}/what-if`, saved.request);
    expect(replayed.json()).toEqual(direct.json());
  });

  it('refuses an empty name, a bad request and tasks that are not in the graph', async () => {
    expect((await post(`/api/graphs/${first}/scenarios`, { name: '', request })).statusCode).toBe(
      400,
    );
    expect(
      (
        await post(`/api/graphs/${first}/scenarios`, {
          name: 'X',
          request: { baseline: { workers: 0 }, scenario: {} },
        })
      ).statusCode,
    ).toBe(400);
    const ghost = await post(`/api/graphs/${first}/scenarios`, {
      name: 'Ghost',
      request: {
        baseline: request.baseline,
        scenario: { ...request.scenario, durations: [{ id: 'GHOST', duration: 1 }] },
      },
    });
    expect(ghost.statusCode).toBe(404);
    expect(ghost.json().error.code).toBe('VERTEX_NOT_FOUND');
    expect(
      (await post(`/api/graphs/${MISSING}/scenarios`, { name: 'X', request })).statusCode,
    ).toBe(404);
  });

  it('scenarios are removed with their project', async () => {
    const project = (await post('/api/projects', { name: 'Scenario cascade' })).json().data.id;
    const version = (await post(`/api/projects/${project}/graphs`, v1)).json().data.id;
    await post(`/api/graphs/${version}/scenarios`, { name: 'Kept?', request });
    await app.inject({ method: 'DELETE', url: `/api/projects/${project}` });
    const list = await app.inject({ method: 'GET', url: `/api/graphs/${version}/scenarios` });
    expect(list.statusCode).toBe(404);
  });
});
