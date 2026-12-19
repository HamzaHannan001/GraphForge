import { buildGraph, GraphError, type GraphData } from '@graphforge/algorithms';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AppError, toErrorResponse } from '../../errors';
import {
  analyseCriticalPath,
  analyseCycles,
  analyseStatistics,
  analyseTopologicalSort,
  analyseTraversal,
  analyseValidation,
} from './analysis.service';

const specData: GraphData = {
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

//  IN -> A -> B -> C -> OUT with C -> A, plus a self-loop on LOOP.
const cyclicData: GraphData = {
  nodes: ['IN', 'A', 'B', 'C', 'OUT', 'LOOP'].map((id) => ({ id, duration: 1 })),
  edges: [
    { from: 'IN', to: 'A' },
    { from: 'A', to: 'B' },
    { from: 'B', to: 'C' },
    { from: 'C', to: 'A' },
    { from: 'C', to: 'OUT' },
    { from: 'LOOP', to: 'LOOP' },
  ],
};

/** Results must survive JSON serialisation unchanged (no Maps, Sets or undefined). */
function expectJsonSafe(value: unknown): void {
  expect(JSON.parse(JSON.stringify(value))).toEqual(value);
}

describe('analyseValidation', () => {
  it('reports a valid graph', () => {
    expect(analyseValidation(specData)).toEqual({ valid: true, issues: [] });
  });

  it('reports every issue of an invalid graph', () => {
    const result = analyseValidation({
      nodes: [
        { id: 'A', duration: 1 },
        { id: 'A', duration: 1 },
      ],
      edges: [{ from: 'A', to: 'MISSING' }],
    });
    expect(result.valid).toBe(false);
    expect(result.issues.map((issue) => issue.code)).toEqual([
      'DUPLICATE_NODE_ID',
      'INVALID_EDGE_REFERENCE',
    ]);
    expectJsonSafe(result);
  });
});

describe('analyseTraversal', () => {
  it('returns BFS order, levels, parents and the tree edges to highlight', () => {
    const result = analyseTraversal(buildGraph(specData), 'bfs', 'DB');
    expect(result.algorithm).toBe('bfs');
    expect(result.order).toEqual(['DB', 'AUTH', 'ANALYTICS', 'DASH', 'REPORT']);
    expect(result.postOrder).toBeNull();
    expect(result.nodes).toEqual([
      { id: 'DB', step: 0, parent: null, level: 0 },
      { id: 'AUTH', step: 1, parent: 'DB', level: 1 },
      { id: 'ANALYTICS', step: 2, parent: 'DB', level: 1 },
      { id: 'DASH', step: 3, parent: 'AUTH', level: 2 },
      { id: 'REPORT', step: 4, parent: 'ANALYTICS', level: 2 },
    ]);
    expect(result.highlight).toEqual({
      nodes: ['DB', 'AUTH', 'ANALYTICS', 'DASH', 'REPORT'],
      edges: [
        { from: 'DB', to: 'AUTH' },
        { from: 'DB', to: 'ANALYTICS' },
        { from: 'AUTH', to: 'DASH' },
        { from: 'ANALYTICS', to: 'REPORT' },
      ],
    });
    expectJsonSafe(result);
  });

  it('returns DFS order and post-order, with no levels', () => {
    const result = analyseTraversal(buildGraph(specData), 'dfs', 'DB');
    expect(result.order).toEqual(['DB', 'AUTH', 'DASH', 'ANALYTICS', 'REPORT']);
    expect(result.postOrder).toEqual(['DASH', 'AUTH', 'REPORT', 'ANALYTICS', 'DB']);
    expect(result.nodes.every((node) => node.level === null)).toBe(true);
    expectJsonSafe(result);
  });

  it('only covers what is downstream of the start node', () => {
    const result = analyseTraversal(buildGraph(specData), 'bfs', 'AUTH');
    expect(result.order).toEqual(['AUTH', 'DASH']);
    expect(result.highlight.edges).toEqual([{ from: 'AUTH', to: 'DASH' }]);
  });

  it('throws VERTEX_NOT_FOUND for an unknown start node', () => {
    expect(() => analyseTraversal(buildGraph(specData), 'bfs', 'NOPE')).toThrow(GraphError);
  });
});

describe('analyseTopologicalSort', () => {
  it('returns an execution order for an acyclic graph', () => {
    expect(analyseTopologicalSort(buildGraph(specData))).toEqual({
      hasCycle: false,
      order: ['DB', 'AUTH', 'ANALYTICS', 'DASH', 'REPORT'],
      unprocessed: [],
    });
  });

  it('returns the runnable part and the blocked nodes for a cyclic graph', () => {
    expect(analyseTopologicalSort(buildGraph(cyclicData))).toEqual({
      hasCycle: true,
      order: ['IN'],
      unprocessed: ['A', 'B', 'C', 'OUT', 'LOOP'],
    });
  });
});

describe('analyseCycles', () => {
  it('reports no cycle and nothing to highlight for an acyclic graph', () => {
    const result = analyseCycles(buildGraph(specData));
    expect(result.hasCycle).toBe(false);
    expect(result.cycle).toBeNull();
    expect(result.cyclicComponents).toEqual([]);
    expect(result.components).toHaveLength(5);
    expect(result.highlight).toEqual({ nodes: [], edges: [] });
    expectJsonSafe(result);
  });

  it('reports an example cycle, all cyclic components and the edges inside them', () => {
    const result = analyseCycles(buildGraph(cyclicData));
    expect(result.hasCycle).toBe(true);
    expect(result.cycle).toEqual(['A', 'B', 'C', 'A']);
    expect(result.cyclicComponents).toEqual([['A', 'B', 'C'], ['LOOP']]);
    expect(result.highlight.nodes).toEqual(['A', 'B', 'C', 'LOOP']);
    // IN -> A and C -> OUT cross a component boundary and are not highlighted.
    expect(result.highlight.edges).toEqual([
      { from: 'A', to: 'B' },
      { from: 'B', to: 'C' },
      { from: 'C', to: 'A' },
      { from: 'LOOP', to: 'LOOP' },
    ]);
    expectJsonSafe(result);
  });

  it('does not highlight edges between two different cyclic components', () => {
    const graph = buildGraph({
      nodes: ['A', 'B', 'C', 'D'].map((id) => ({ id, duration: 1 })),
      edges: [
        { from: 'A', to: 'B' },
        { from: 'B', to: 'A' },
        { from: 'B', to: 'C' },
        { from: 'C', to: 'D' },
        { from: 'D', to: 'C' },
      ],
    });
    const edges = analyseCycles(graph).highlight.edges;
    expect(edges).toHaveLength(4);
    expect(edges).not.toContainEqual({ from: 'B', to: 'C' });
  });
});

describe('analyseCriticalPath', () => {
  it('returns timings and highlights the critical path', () => {
    const result = analyseCriticalPath(buildGraph(specData));
    expect(result.projectDuration).toBe(23);
    expect(result.criticalPath).toEqual(['DB', 'AUTH', 'DASH']);
    expect(result.highlight).toEqual({
      nodes: ['DB', 'AUTH', 'DASH'],
      edges: [
        { from: 'DB', to: 'AUTH' },
        { from: 'AUTH', to: 'DASH' },
      ],
    });
    expect(result.tasks.find((task) => task.id === 'ANALYTICS')).toEqual({
      id: 'ANALYTICS',
      duration: 12,
      earliestStart: 5,
      earliestFinish: 17,
      latestStart: 5,
      latestFinish: 17,
      slack: 0,
      isCritical: true,
    });
    expectJsonSafe(result);
  });

  it('handles an empty graph', () => {
    const result = analyseCriticalPath(buildGraph({ nodes: [], edges: [] }));
    expect(result).toEqual({
      projectDuration: 0,
      tasks: [],
      criticalTasks: [],
      criticalPath: [],
      highlight: { nodes: [], edges: [] },
    });
  });

  it('throws CYCLE_DETECTED for a cyclic graph', () => {
    expect(() => analyseCriticalPath(buildGraph(cyclicData))).toThrow(GraphError);
  });
});

describe('analyseStatistics', () => {
  it('summarises an acyclic graph', () => {
    expect(analyseStatistics(buildGraph(specData))).toEqual({
      nodeCount: 5,
      edgeCount: 4,
      totalDuration: 41,
      isAcyclic: true,
      cyclicComponentCount: 0,
      maxDepth: 2,
      averageDepth: 1.2,
      sourceCount: 1,
      sinkCount: 2,
    });
  });

  it('summarises a cyclic graph without depth figures', () => {
    const result = analyseStatistics(buildGraph(cyclicData));
    expect(result.isAcyclic).toBe(false);
    expect(result.cyclicComponentCount).toBe(2);
    expect(result.maxDepth).toBeNull();
    expect(result.averageDepth).toBeNull();
    // IN has no prerequisites; OUT has no dependents (LOOP depends on itself).
    expect(result.sourceCount).toBe(1);
    expect(result.sinkCount).toBe(1);
    expectJsonSafe(result);
  });

  it('summarises an empty graph', () => {
    expect(analyseStatistics(buildGraph({ nodes: [], edges: [] }))).toEqual({
      nodeCount: 0,
      edgeCount: 0,
      totalDuration: 0,
      isAcyclic: true,
      cyclicComponentCount: 0,
      maxDepth: 0,
      averageDepth: 0,
      sourceCount: 0,
      sinkCount: 0,
    });
  });
});

describe('toErrorResponse', () => {
  it('maps algorithm errors to meaningful HTTP statuses', () => {
    const cases: [GraphError, number][] = [
      [new GraphError('VERTEX_NOT_FOUND', 'x'), 404],
      [new GraphError('CYCLE_DETECTED', 'x'), 409],
      [new GraphError('INVALID_GRAPH', 'x', [{ code: 'DUPLICATE_EDGE' }]), 422],
      [new GraphError('DUPLICATE_VERTEX', 'x'), 422],
    ];
    for (const [error, status] of cases) {
      const response = toErrorResponse(error);
      expect(response.statusCode).toBe(status);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe(error.code);
    }
    expect(toErrorResponse(cases[2]![0]).body.error.details).toEqual([{ code: 'DUPLICATE_EDGE' }]);
  });

  it('passes AppError through and formats validation errors', () => {
    expect(toErrorResponse(AppError.notFound('Project'))).toEqual({
      statusCode: 404,
      body: { success: false, error: { code: 'NOT_FOUND', message: 'Project not found' } },
    });
    const parsed = z.object({ name: z.string() }).safeParse({ name: 5 });
    const response = toErrorResponse(AppError.validation(parsed.error!));
    expect(response.statusCode).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details).toEqual([{ path: 'name', message: expect.any(String) }]);
  });

  it('hides unknown errors behind a generic 500', () => {
    for (const thrown of [new Error('db password is hunter2'), 'a string', null, undefined]) {
      expect(toErrorResponse(thrown)).toEqual({
        statusCode: 500,
        body: {
          success: false,
          error: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
        },
      });
    }
  });
});
