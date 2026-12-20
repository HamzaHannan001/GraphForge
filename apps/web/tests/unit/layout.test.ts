import type { GraphInput } from '@graphforge/shared';
import { describe, expect, it } from 'vitest';
import { countCrossings, layeredPositions, orderLevels } from '../../app/utils/layout';

const graphOf = (edges: [string, string][], extra: string[] = []): GraphInput => {
  const ids = new Set([...extra, ...edges.flat()]);
  return {
    nodes: [...ids].map((id) => ({ id, duration: 1 })),
    edges: edges.map(([from, to]) => ({ from, to })),
  };
};

const options = { boxWidth: () => 40, rowGap: 60, columnGap: 10 };

describe('crossing reduction', () => {
  it('untangles a twisted pair of chains', () => {
    // A->D and B->C drawn in the order [A, B] / [C, D] cross once.
    const graph = graphOf([
      ['A', 'D'],
      ['B', 'C'],
    ]);
    const levels = [
      ['A', 'B'],
      ['C', 'D'],
    ];
    expect(countCrossings(graph, levels)).toBe(1);
    expect(countCrossings(graph, orderLevels(graph, levels))).toBe(0);
  });

  it('never adds crossings on a bigger tangled graph, and here removes most', () => {
    // Three levels of 6; the middle level is listed in reverse order of its prerequisites.
    const top = ['a0', 'a1', 'a2', 'a3', 'a4', 'a5'];
    const middle = ['b5', 'b4', 'b3', 'b2', 'b1', 'b0'];
    const bottom = ['c0', 'c1', 'c2', 'c3', 'c4', 'c5'];
    const edges: [string, string][] = [];
    for (let i = 0; i < 6; i++) {
      edges.push([`a${i}`, `b${i}`], [`b${i}`, `c${i}`]);
      if (i + 1 < 6) edges.push([`a${i}`, `b${i + 1}`]);
    }
    const graph = graphOf(edges);
    const before = countCrossings(graph, [top, middle, bottom]);
    const after = countCrossings(graph, orderLevels(graph, [top, middle, bottom]));
    expect(before).toBeGreaterThan(20);
    expect(after).toBeLessThan(before);
    expect(after).toBe(0);
  });

  it('keeps every task exactly once, in its own level, and is deterministic', () => {
    const graph = graphOf([
      ['A', 'C'],
      ['B', 'C'],
      ['C', 'D'],
      ['B', 'E'],
    ]);
    const levels = [['A', 'B'], ['C', 'E'], ['D']];
    const ordered = orderLevels(graph, levels);
    expect(ordered.map((level) => [...level].sort())).toEqual(levels.map((l) => [...l].sort()));
    expect(orderLevels(graph, levels)).toEqual(ordered);
    // The input is not modified.
    expect(levels).toEqual([['A', 'B'], ['C', 'E'], ['D']]);
  });
});

describe('layered positions', () => {
  it('puts every prerequisite above its dependant', () => {
    const graph = graphOf([
      ['A', 'B'],
      ['B', 'C'],
      ['A', 'C'],
    ]);
    const positions = layeredPositions(graph, [['A'], ['B'], ['C']], options);
    for (const edge of graph.edges) {
      expect(positions.get(edge.from)!.y).toBeLessThan(positions.get(edge.to)!.y);
    }
  });

  it('wraps a level wider than the limit onto sub-rows, still above the next level', () => {
    const wide = Array.from({ length: 100 }, (_, i) => `w${i}`);
    const graph = graphOf(
      wide.map((id) => ['ROOT', id] as [string, string]).concat(wide.map((id) => [id, 'END'])),
    );
    const positions = layeredPositions(graph, [['ROOT'], wide, ['END']], {
      ...options,
      maxRowNodes: 40,
    });
    const rowsOfWide = new Set(wide.map((id) => positions.get(id)!.y));
    expect(rowsOfWide.size).toBe(3);
    const xs = wide.map((id) => positions.get(id)!.x);
    // At most 34 boxes per sub-row instead of 100 in one line.
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(34 * 50);
    expect(positions.get('END')!.y).toBeGreaterThan(Math.max(...rowsOfWide));
    expect(positions.get('ROOT')!.y).toBeLessThan(Math.min(...rowsOfWide));
    // No two tasks share a position.
    const keys = new Set([...positions.values()].map((p) => `${p.x},${p.y}`));
    expect(keys.size).toBe(positions.size);
  });
});
