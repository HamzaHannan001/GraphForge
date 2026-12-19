import {
  buildGraph,
  dependencyDepth,
  tarjanScc,
  topologicalSortKahn,
  validateGraphData,
} from '@graphforge/algorithms';
import { describe, expect, it } from 'vitest';
import {
  CYCLIC_SHAPES,
  GRAPH_SHAPES,
  generateChain,
  generateFanOut,
  generateLayered,
  generateShape,
  generateTree,
} from './shapes';

const inDegrees = (data: ReturnType<typeof generateChain>) => {
  const counts = new Map(data.nodes.map((node) => [node.id, 0]));
  for (const edge of data.edges) counts.set(edge.to, counts.get(edge.to)! + 1);
  return counts;
};

describe('generateChain', () => {
  it('is one line of n - 1 edges with depth n - 1', () => {
    const data = generateChain({ nodeCount: 50, seed: 1 });
    expect(data.nodes).toHaveLength(50);
    expect(data.edges).toHaveLength(49);
    expect(data.edges[0]).toEqual({ from: 'M0000', to: 'M0001' });
    expect(dependencyDepth(buildGraph(data)).maxDepth).toBe(49);
  });

  it('handles 0 and 1 nodes', () => {
    expect(generateChain({ nodeCount: 0, seed: 1 })).toEqual({ nodes: [], edges: [] });
    expect(generateChain({ nodeCount: 1, seed: 1 }).edges).toEqual([]);
  });
});

describe('generateFanOut', () => {
  it('has one root that every other node depends on', () => {
    const data = generateFanOut({ nodeCount: 40, seed: 1 });
    expect(data.edges).toHaveLength(39);
    expect(data.edges.every((edge) => edge.from === 'M0000')).toBe(true);
    expect(new Set(data.edges.map((edge) => edge.to)).size).toBe(39);
    expect(dependencyDepth(buildGraph(data)).maxDepth).toBe(1);
  });
});

describe('generateTree', () => {
  it('gives every node except the root exactly one prerequisite', () => {
    const data = generateTree({ nodeCount: 200, seed: 3 });
    expect(data.edges).toHaveLength(199);
    const counts = inDegrees(data);
    expect(counts.get('M0000')).toBe(0);
    expect([...counts.values()].filter((count) => count === 1)).toHaveLength(199);
  });

  it('is neither a chain nor a fan-out for a typical seed', () => {
    const depth = dependencyDepth(buildGraph(generateTree({ nodeCount: 500, seed: 3 }))).maxDepth;
    expect(depth).toBeGreaterThan(1);
    expect(depth).toBeLessThan(100);
  });
});

describe('generateLayered', () => {
  it('connects each node to `fanIn` distinct nodes of the layer below', () => {
    const data = generateLayered({ nodeCount: 95, layerWidth: 10, fanIn: 3, seed: 5 });
    expect(data.nodes).toHaveLength(95);
    // 85 nodes are outside the first layer.
    expect(data.edges).toHaveLength(85 * 3);
    const index = new Map(data.nodes.map((node, i) => [node.id, i]));
    for (const edge of data.edges) {
      const from = index.get(edge.from)!;
      const to = index.get(edge.to)!;
      expect(Math.floor(from / 10)).toBe(Math.floor(to / 10) - 1);
    }
    expect(new Set(data.edges.map((edge) => `${edge.from}>${edge.to}`)).size).toBe(255);
    const counts = inDegrees(data);
    expect(data.nodes.slice(0, 10).every((node) => counts.get(node.id) === 0)).toBe(true);
    expect(data.nodes.slice(10).every((node) => counts.get(node.id) === 3)).toBe(true);
    // 10 layers (the last one partial): depth 9.
    expect(dependencyDepth(buildGraph(data)).maxDepth).toBe(9);
  });

  it('caps fan-in at the layer width', () => {
    const data = generateLayered({ nodeCount: 6, layerWidth: 2, fanIn: 5, seed: 1 });
    expect(data.edges).toHaveLength(4 * 2);
  });

  it('has no edges when everything fits in one layer', () => {
    expect(generateLayered({ nodeCount: 8, layerWidth: 10, fanIn: 3, seed: 1 }).edges).toEqual([]);
  });

  it('rejects invalid parameters', () => {
    expect(() => generateLayered({ nodeCount: 10, layerWidth: 0, fanIn: 1, seed: 1 })).toThrow(
      RangeError,
    );
    expect(() => generateLayered({ nodeCount: 10, layerWidth: 5, fanIn: 0, seed: 1 })).toThrow(
      RangeError,
    );
    expect(() => generateLayered({ nodeCount: -1, layerWidth: 5, fanIn: 1, seed: 1 })).toThrow(
      RangeError,
    );
    expect(() => generateChain({ nodeCount: 2.5, seed: 1 })).toThrow(RangeError);
  });
});

describe('generateShape', () => {
  it.each(GRAPH_SHAPES)('%s: valid, right size, and cyclic only when it should be', (shape) => {
    const data = generateShape(shape, 300, 42);
    expect(data.nodes).toHaveLength(300);
    expect(validateGraphData(data).issues).toEqual([]);
    expect(data.nodes.every((node) => node.duration >= 1 && node.duration <= 20)).toBe(true);

    const graph = buildGraph(data);
    expect(topologicalSortKahn(graph).hasCycle).toBe(CYCLIC_SHAPES.has(shape));
    if (shape === 'cyclic') {
      expect(tarjanScc(graph).cyclicComponents.map((component) => component.length)).toEqual(
        expect.arrayContaining([3, 4, 5]),
      );
    }
  });

  it.each(GRAPH_SHAPES)(
    '%s: the same seed gives the same graph, another seed a different one',
    (shape) => {
      const first = JSON.stringify(generateShape(shape, 200, 7));
      expect(JSON.stringify(generateShape(shape, 200, 7))).toBe(first);
      expect(JSON.stringify(generateShape(shape, 200, 8))).not.toBe(first);
    },
  );

  it('gives the expected edge counts', () => {
    const edges = (shape: (typeof GRAPH_SHAPES)[number]) =>
      generateShape(shape, 1000, 1).edges.length;
    expect(edges('random')).toBe(3000);
    expect(edges('chain')).toBe(999);
    expect(edges('fanout')).toBe(999);
    expect(edges('tree')).toBe(999);
    expect(edges('layered')).toBe(950 * 3);
    // 3000 random edges plus up to 12 planted (3 + 4 + 5), minus any that already existed.
    expect(edges('cyclic')).toBeGreaterThan(3000);
    expect(edges('cyclic')).toBeLessThanOrEqual(3012);
  });

  it('caps the random shape at the number of edges a small graph can have', () => {
    expect(generateShape('random', 5, 1).edges).toHaveLength(10);
  });
});
