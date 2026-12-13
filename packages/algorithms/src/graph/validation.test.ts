import { describe, expect, it } from 'vitest';
import { GraphError } from './errors';
import type { GraphData } from './types';
import { buildGraph, validateGraphData, type GraphIssue } from './validation';

const specExample: GraphData = {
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

const codes = (issues: readonly GraphIssue[]) => issues.map((issue) => issue.code);

describe('validateGraphData - valid graphs', () => {
  it('accepts the specification example', () => {
    expect(validateGraphData(specExample)).toEqual({ valid: true, issues: [] });
  });

  it('accepts an empty graph', () => {
    expect(validateGraphData({ nodes: [], edges: [] }).valid).toBe(true);
  });

  it('accepts a single node', () => {
    expect(validateGraphData({ nodes: [{ id: 'A', duration: 0 }], edges: [] }).valid).toBe(true);
  });

  it('accepts a disconnected graph and independent tasks', () => {
    const result = validateGraphData({
      nodes: ['A', 'B', 'X', 'Y', 'ALONE'].map((id) => ({ id, duration: 1 })),
      edges: [
        { from: 'A', to: 'B' },
        { from: 'X', to: 'Y' },
      ],
    });
    expect(result.valid).toBe(true);
  });

  it('accepts cyclic graphs: cycles are found by cycle detection, not validation', () => {
    const nodes = ['A', 'B', 'C'].map((id) => ({ id, duration: 1 }));
    const cycle = validateGraphData({
      nodes,
      edges: [
        { from: 'A', to: 'B' },
        { from: 'B', to: 'C' },
        { from: 'C', to: 'A' },
      ],
    });
    expect(cycle.valid).toBe(true);
    const selfLoop = validateGraphData({ nodes, edges: [{ from: 'A', to: 'A' }] });
    expect(selfLoop.valid).toBe(true);
  });

  it('treats A -> B and B -> A as two different edges', () => {
    const result = validateGraphData({
      nodes: ['A', 'B'].map((id) => ({ id, duration: 1 })),
      edges: [
        { from: 'A', to: 'B' },
        { from: 'B', to: 'A' },
      ],
    });
    expect(result.valid).toBe(true);
  });
});

describe('validateGraphData - invalid graphs', () => {
  it('reports a duplicate node id with its position', () => {
    const result = validateGraphData({
      nodes: [
        { id: 'A', duration: 1 },
        { id: 'B', duration: 1 },
        { id: 'A', duration: 2 },
      ],
      edges: [],
    });
    expect(result.valid).toBe(false);
    expect(result.issues).toEqual([
      {
        code: 'DUPLICATE_NODE_ID',
        message: 'Node id "A" is used more than once',
        path: 'nodes[2]',
      },
    ]);
  });

  it('reports a duplicate edge with its position', () => {
    const result = validateGraphData({
      nodes: specExample.nodes,
      edges: [...specExample.edges, { from: 'DB', to: 'AUTH' }],
    });
    expect(result.valid).toBe(false);
    expect(result.issues).toEqual([
      {
        code: 'DUPLICATE_EDGE',
        message: 'Edge "DB" -> "AUTH" is defined more than once',
        path: 'edges[4]',
      },
    ]);
  });

  it('reports an unknown edge source and an unknown edge target', () => {
    const result = validateGraphData({
      nodes: [{ id: 'A', duration: 1 }],
      edges: [
        { from: 'GHOST', to: 'A' },
        { from: 'A', to: 'PHANTOM' },
      ],
    });
    expect(codes(result.issues)).toEqual(['INVALID_EDGE_REFERENCE', 'INVALID_EDGE_REFERENCE']);
    expect(result.issues[0]?.message).toContain('source "GHOST"');
    expect(result.issues[0]?.path).toBe('edges[0]');
    expect(result.issues[1]?.message).toContain('target "PHANTOM"');
    expect(result.issues[1]?.path).toBe('edges[1]');
  });

  it('reports both endpoints when neither exists', () => {
    const result = validateGraphData({ nodes: [], edges: [{ from: 'X', to: 'Y' }] });
    expect(codes(result.issues)).toEqual(['INVALID_EDGE_REFERENCE', 'INVALID_EDGE_REFERENCE']);
  });

  it('does not report repeated invalid edges as duplicates', () => {
    const result = validateGraphData({
      nodes: [{ id: 'A', duration: 1 }],
      edges: [
        { from: 'A', to: 'GHOST' },
        { from: 'A', to: 'GHOST' },
      ],
    });
    expect(codes(result.issues)).toEqual(['INVALID_EDGE_REFERENCE', 'INVALID_EDGE_REFERENCE']);
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY])('reports the invalid duration %s', (bad) => {
    const result = validateGraphData({ nodes: [{ id: 'A', duration: bad }], edges: [] });
    expect(codes(result.issues)).toEqual(['INVALID_DURATION']);
  });

  it('reports a non-numeric duration and an empty id from untyped input', () => {
    const untyped = {
      nodes: [
        { id: 'A', duration: '5' },
        { id: '', duration: 1 },
      ],
      edges: [],
    } as unknown as GraphData;
    expect(codes(validateGraphData(untyped).issues)).toEqual(['INVALID_DURATION', 'EMPTY_NODE_ID']);
  });

  it('reports every problem in one pass', () => {
    const result = validateGraphData({
      nodes: [
        { id: 'A', duration: 1 },
        { id: 'A', duration: 1 },
        { id: 'B', duration: -5 },
      ],
      edges: [
        { from: 'A', to: 'B' },
        { from: 'A', to: 'B' },
        { from: 'A', to: 'NOPE' },
      ],
    });
    expect(result.valid).toBe(false);
    expect(codes(result.issues)).toEqual([
      'DUPLICATE_NODE_ID',
      'INVALID_DURATION',
      'DUPLICATE_EDGE',
      'INVALID_EDGE_REFERENCE',
    ]);
  });

  it('does not confuse ids that would collide as concatenated strings', () => {
    // "a" -> "b>c" and "a>b" -> "c" are different edges.
    const result = validateGraphData({
      nodes: ['a', 'b>c', 'a>b', 'c'].map((id) => ({ id, duration: 1 })),
      edges: [
        { from: 'a', to: 'b>c' },
        { from: 'a>b', to: 'c' },
      ],
    });
    expect(result.valid).toBe(true);
  });
});

describe('buildGraph', () => {
  it('builds the specification example', () => {
    const graph = buildGraph(specExample);
    expect(graph.vertexCount).toBe(5);
    expect(graph.edgeCount).toBe(4);
    expect(graph.getNeighbours('DB')).toEqual(['AUTH', 'ANALYTICS']);
    expect(graph.getDuration('DASH')).toBe(10);
  });

  it('round-trips: buildGraph(data).toData() equals data', () => {
    expect(buildGraph(specExample).toData()).toEqual(specExample);
  });

  it('builds an empty graph', () => {
    expect(buildGraph({ nodes: [], edges: [] }).vertexCount).toBe(0);
  });

  it('builds a cyclic graph', () => {
    const graph = buildGraph({
      nodes: ['A', 'B'].map((id) => ({ id, duration: 1 })),
      edges: [
        { from: 'A', to: 'B' },
        { from: 'B', to: 'A' },
      ],
    });
    expect(graph.edgeCount).toBe(2);
  });

  it('throws INVALID_GRAPH carrying all issues for invalid data', () => {
    let caught: unknown;
    try {
      buildGraph({
        nodes: [
          { id: 'A', duration: 1 },
          { id: 'A', duration: 1 },
        ],
        edges: [{ from: 'A', to: 'MISSING' }],
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(GraphError);
    const error = caught as GraphError;
    expect(error.code).toBe('INVALID_GRAPH');
    expect(error.message).toBe('Graph is invalid (2 problems)');
    expect(codes(error.details as GraphIssue[])).toEqual([
      'DUPLICATE_NODE_ID',
      'INVALID_EDGE_REFERENCE',
    ]);
  });
});
