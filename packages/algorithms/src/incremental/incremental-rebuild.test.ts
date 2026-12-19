import { describe, expect, it } from 'vitest';
import { Graph } from '../graph/graph';
import { isValidTopologicalOrder } from '../sorting/verify';
import { findScheduleViolations } from '../scheduling/verify';
import { bandGraph, chainGraph, graphOf, randomGraph } from '../test-utils';
import { isReachable } from '../traversal/bfs';
import { impactAnalysis, incrementalRebuild, inducedSubgraph } from './incremental-rebuild';

function weighted(
  nodes: readonly (readonly [string, number])[],
  edges: readonly (readonly [string, string])[],
): Graph {
  const graph = new Graph();
  for (const [id, duration] of nodes) graph.addVertex(id, duration);
  for (const [from, to] of edges) graph.addEdge(from, to);
  return graph;
}

/** DB(5) -> AUTH(8) -> DASH(10); DB -> ANALYTICS(12) -> REPORT(6). */
const specGraph = () =>
  weighted(
    [
      ['DB', 5],
      ['AUTH', 8],
      ['DASH', 10],
      ['ANALYTICS', 12],
      ['REPORT', 6],
    ],
    [
      ['DB', 'AUTH'],
      ['DB', 'ANALYTICS'],
      ['AUTH', 'DASH'],
      ['ANALYTICS', 'REPORT'],
    ],
  );

const cpf = (workers: number) => ({ strategy: 'critical-path-first' as const, workers });

describe('inducedSubgraph', () => {
  it('keeps the chosen vertices, their durations and the edges between them', () => {
    const subgraph = inducedSubgraph(specGraph(), new Set(['DB', 'AUTH', 'REPORT']));
    expect(subgraph.toData()).toEqual({
      nodes: [
        { id: 'DB', duration: 5 },
        { id: 'AUTH', duration: 8 },
        { id: 'REPORT', duration: 6 },
      ],
      edges: [{ from: 'DB', to: 'AUTH' }],
    });
  });

  it('handles an empty selection, the full selection and unknown ids', () => {
    const graph = specGraph();
    expect(inducedSubgraph(graph, new Set()).vertexCount).toBe(0);
    expect(inducedSubgraph(graph, new Set(graph.vertices())).toData()).toEqual(graph.toData());
    expect(inducedSubgraph(graph, new Set(['DB', 'nope'])).vertices()).toEqual(['DB']);
  });
});

describe('impactAnalysis', () => {
  it('a change in the middle affects the node and what depends on it', () => {
    const impact = impactAnalysis(specGraph(), ['AUTH']);
    expect(impact.changed).toEqual(['AUTH']);
    expect(impact.affected).toEqual(['AUTH', 'DASH']);
    expect(impact.unaffected).toEqual(['DB', 'ANALYTICS', 'REPORT']);
    expect(Object.fromEntries(impact.distanceOf)).toEqual({ AUTH: 0, DASH: 1 });
  });

  it('a change at the root affects everything', () => {
    const impact = impactAnalysis(specGraph(), ['DB']);
    expect(impact.affected).toEqual(['DB', 'AUTH', 'DASH', 'ANALYTICS', 'REPORT']);
    expect(impact.unaffected).toEqual([]);
    expect(impact.distanceOf.get('REPORT')).toBe(2);
  });

  it('a change at a leaf affects only the leaf', () => {
    const impact = impactAnalysis(specGraph(), ['REPORT']);
    expect(impact.affected).toEqual(['REPORT']);
    expect(impact.unaffected).toHaveLength(4);
  });

  it('several changes: union of what they reach, distance to the nearest', () => {
    // a -> b -> c -> d, and x -> c.
    const graph = graphOf(
      ['a', 'b', 'c', 'd', 'x', 'lonely'],
      [
        ['a', 'b'],
        ['b', 'c'],
        ['c', 'd'],
        ['x', 'c'],
      ],
    );
    const impact = impactAnalysis(graph, ['x', 'a']);
    expect(impact.changed).toEqual(['a', 'x']);
    expect(impact.affected).toEqual(['a', 'b', 'c', 'd', 'x']);
    expect(impact.unaffected).toEqual(['lonely']);
    // c is 2 steps from a but 1 step from x.
    expect(Object.fromEntries(impact.distanceOf)).toEqual({ a: 0, b: 1, c: 1, d: 2, x: 0 });
  });

  it('a changed node downstream of another changed node keeps distance 0', () => {
    const impact = impactAnalysis(chainGraph(4), ['N0', 'N2']);
    expect(Object.fromEntries(impact.distanceOf)).toEqual({ N0: 0, N1: 1, N2: 0, N3: 1 });
  });

  it('ignores duplicates and accepts an empty change list', () => {
    expect(impactAnalysis(specGraph(), ['AUTH', 'AUTH']).changed).toEqual(['AUTH']);
    const nothing = impactAnalysis(specGraph(), []);
    expect(nothing.affected).toEqual([]);
    expect(nothing.unaffected).toHaveLength(5);
  });

  it('rejects an unknown node', () => {
    expect(() => impactAnalysis(specGraph(), ['AUTH', 'GHOST'])).toThrow(
      expect.objectContaining({ code: 'VERTEX_NOT_FOUND' }),
    );
  });

  it('works on a cyclic graph: the whole cycle and what follows it are affected', () => {
    const graph = graphOf(
      ['pre', 'A', 'B', 'C', 'after', 'other'],
      [
        ['pre', 'A'],
        ['A', 'B'],
        ['B', 'C'],
        ['C', 'A'],
        ['C', 'after'],
      ],
    );
    const impact = impactAnalysis(graph, ['B']);
    expect(impact.affected).toEqual(['A', 'B', 'C', 'after']);
    expect(impact.unaffected).toEqual(['pre', 'other']);
  });

  it('matches reachability computed one pair at a time, and is closed under dependents', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const graph = randomGraph(40, 70, seed, { acyclic: seed % 3 !== 0 });
      const vertices = graph.vertices();
      const changed = [
        vertices[seed % 40]!,
        vertices[(seed * 7) % 40]!,
        vertices[(seed * 13) % 40]!,
      ];
      const impact = impactAnalysis(graph, changed);

      const expected = vertices.filter((vertex) =>
        changed.some((source) => isReachable(graph, source, vertex)),
      );
      expect(impact.affected).toEqual(expected);
      expect([...impact.affected, ...impact.unaffected].sort()).toEqual([...vertices].sort());

      const affected = new Set(impact.affected);
      for (const { from, to } of graph.edges()) {
        if (affected.has(from)) expect(affected.has(to)).toBe(true);
      }
    }
  });

  it('does not modify the graph', () => {
    const graph = specGraph();
    const before = JSON.stringify(graph.toData());
    impactAnalysis(graph, ['DB']);
    incrementalRebuild(graph, ['AUTH'], cpf(2));
    expect(JSON.stringify(graph.toData())).toBe(before);
  });
});

describe('incrementalRebuild', () => {
  it('specification example: AUTH changed, 2 workers', () => {
    // Full build: 23. Rebuild AUTH(8) then DASH(10): 18. DB, ANALYTICS, REPORT reused.
    const result = incrementalRebuild(specGraph(), ['AUTH'], cpf(2));
    expect(result.rebuildOrder).toEqual(['AUTH', 'DASH']);
    expect(result.full.metrics.makespan).toBe(23);
    expect(result.full.metrics.totalWork).toBe(41);
    expect(result.incremental.metrics.makespan).toBe(18);
    expect(result.incremental.metrics.totalWork).toBe(18);
    expect(result.incremental.schedule.tasks.map((t) => [t.id, t.start, t.finish])).toEqual([
      ['AUTH', 0, 8],
      ['DASH', 8, 18],
    ]);
    expect(result.savings).toEqual({
      tasksSkipped: 3,
      workSaved: 23,
      timeSaved: 5,
      timeSavedFraction: 5 / 23,
    });
  });

  it('two independent changed branches rebuild in parallel', () => {
    // AUTH -> DASH (18) and ANALYTICS -> REPORT (18) side by side on 2 workers.
    const result = incrementalRebuild(specGraph(), ['AUTH', 'ANALYTICS'], cpf(2));
    expect(result.impact.affected).toEqual(['AUTH', 'DASH', 'ANALYTICS', 'REPORT']);
    expect(result.incremental.metrics.makespan).toBe(18);
    expect(result.incremental.metrics.totalWork).toBe(36);
    // On one worker the same rebuild takes 36.
    expect(
      incrementalRebuild(specGraph(), ['AUTH', 'ANALYTICS'], cpf(1)).incremental.metrics.makespan,
    ).toBe(36);
  });

  it('a root change saves nothing', () => {
    const result = incrementalRebuild(specGraph(), ['DB'], cpf(2));
    expect(result.savings).toEqual({
      tasksSkipped: 0,
      workSaved: 0,
      timeSaved: 0,
      timeSavedFraction: 0,
    });
    expect(result.rebuildOrder).toEqual(['DB', 'AUTH', 'ANALYTICS', 'DASH', 'REPORT']);
  });

  it('no change means nothing to rebuild and the whole build is saved', () => {
    const result = incrementalRebuild(specGraph(), [], cpf(2));
    expect(result.rebuildOrder).toEqual([]);
    expect(result.incremental.metrics.makespan).toBe(0);
    expect(result.savings).toEqual({
      tasksSkipped: 5,
      workSaved: 41,
      timeSaved: 23,
      timeSavedFraction: 1,
    });
  });

  it('handles an empty graph and zero durations without dividing by zero', () => {
    expect(incrementalRebuild(new Graph(), [], cpf(2)).savings.timeSavedFraction).toBe(0);
    const zero = weighted(
      [
        ['a', 0],
        ['b', 0],
      ],
      [['a', 'b']],
    );
    expect(incrementalRebuild(zero, ['a'], cpf(2)).savings).toEqual({
      tasksSkipped: 0,
      workSaved: 0,
      timeSaved: 0,
      timeSavedFraction: 0,
    });
  });

  it('rejects a cyclic graph and an unknown node', () => {
    const cyclic = graphOf(
      ['A', 'B', 'C'],
      [
        ['A', 'B'],
        ['B', 'A'],
      ],
    );
    expect(() => incrementalRebuild(cyclic, ['C'], cpf(2))).toThrow(
      expect.objectContaining({ code: 'CYCLE_DETECTED' }),
    );
    expect(() => incrementalRebuild(specGraph(), ['GHOST'], cpf(2))).toThrow(
      expect.objectContaining({ code: 'VERTEX_NOT_FOUND' }),
    );
  });

  it('on random graphs: valid rebuild order and schedule, consistent savings', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const graph = randomGraph(50, 110, seed, { acyclic: true });
      graph
        .vertices()
        .forEach((vertex, index) => graph.setDuration(vertex, ((index + seed) % 6) + 1));
      const vertices = graph.vertices();
      const changed = [vertices[(seed * 3) % 50]!, vertices[(seed * 11) % 50]!];

      for (const workers of [1, 3]) {
        const result = incrementalRebuild(graph, changed, cpf(workers));
        const subgraph = inducedSubgraph(graph, new Set(result.impact.affected));

        expect(isValidTopologicalOrder(subgraph, result.rebuildOrder)).toBe(true);
        expect(findScheduleViolations(subgraph, result.incremental.schedule)).toEqual([]);
        expect(result.incremental.schedule.tasks).toHaveLength(result.impact.affected.length);

        // Every prerequisite that was dropped is unaffected, i.e. already built.
        const affected = new Set(result.impact.affected);
        for (const { from, to } of graph.edges()) {
          if (affected.has(to) && !affected.has(from)) {
            expect(result.impact.unaffected).toContain(from);
          }
        }

        const reusedWork = result.impact.unaffected.reduce(
          (sum, vertex) => sum + graph.getDuration(vertex),
          0,
        );
        expect(result.savings.workSaved).toBeCloseTo(reusedWork, 9);
        expect(result.savings.tasksSkipped).toBe(50 - result.impact.affected.length);
        if (workers === 1) {
          // One worker: time is work, so the time saved is exactly the work reused.
          expect(result.savings.timeSaved).toBeCloseTo(reusedWork, 9);
        }
      }
    }
  });

  it('handles 25,000 nodes: a change in the middle of the band rebuilds the second half', () => {
    const graph = bandGraph(25_000);
    const result = incrementalRebuild(graph, ['N12500'], cpf(8));
    expect(result.impact.affected).toHaveLength(12_500);
    expect(result.impact.unaffected).toHaveLength(12_500);
    expect(result.savings.timeSavedFraction).toBeCloseTo(0.5, 12);
  });
});
