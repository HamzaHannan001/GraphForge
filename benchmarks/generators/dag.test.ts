import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  bfsAll,
  buildGraph,
  detectCycle,
  dfsAll,
  isValidTopologicalOrder,
  tarjanScc,
  topologicalSortDfs,
  topologicalSortKahn,
  validateGraphData,
  type GraphData,
} from '@graphforge/algorithms';
import { describe, expect, it } from 'vitest';
import { generateCyclicGraph, generateDag, nodeId } from './dag';
import { DATASET_SPECS, serializeGraphData } from './datasets';
import { createRandom } from './random';

/** True when every edge goes from an earlier node to a later node (=> acyclic). */
function allEdgesForward(data: GraphData): boolean {
  const index = new Map(data.nodes.map((node, i) => [node.id, i]));
  return data.edges.every((edge) => index.get(edge.from)! < index.get(edge.to)!);
}

describe('createRandom', () => {
  it('produces the same sequence for the same seed', () => {
    const a = createRandom(42);
    const b = createRandom(42);
    expect(Array.from({ length: 20 }, () => a.next())).toEqual(
      Array.from({ length: 20 }, () => b.next()),
    );
  });

  it('produces different sequences for different seeds', () => {
    expect(createRandom(1).next()).not.toBe(createRandom(2).next());
  });

  it('keeps values inside the requested ranges', () => {
    const random = createRandom(7);
    for (let i = 0; i < 5_000; i++) {
      const float = random.next();
      expect(float).toBeGreaterThanOrEqual(0);
      expect(float).toBeLessThan(1);
      const int = random.int(3, 9);
      expect(Number.isInteger(int)).toBe(true);
      expect(int).toBeGreaterThanOrEqual(3);
      expect(int).toBeLessThanOrEqual(9);
    }
  });
});

describe('generateDag', () => {
  it('is reproducible: the same options give an identical graph', () => {
    const options = { nodeCount: 200, edgeCount: 600, seed: 99 };
    expect(generateDag(options)).toEqual(generateDag(options));
  });

  it('gives a different graph for a different seed', () => {
    const a = generateDag({ nodeCount: 200, edgeCount: 600, seed: 1 });
    const b = generateDag({ nodeCount: 200, edgeCount: 600, seed: 2 });
    expect(a.edges).not.toEqual(b.edges);
  });

  it('produces exactly the requested number of nodes and edges', () => {
    const data = generateDag({ nodeCount: 100, edgeCount: 250, seed: 5 });
    expect(data.nodes).toHaveLength(100);
    expect(data.edges).toHaveLength(250);
  });

  it('produces a structurally valid graph (unique ids, unique edges, valid references)', () => {
    const data = generateDag({ nodeCount: 300, edgeCount: 900, seed: 11 });
    expect(validateGraphData(data)).toEqual({ valid: true, issues: [] });
  });

  it('is acyclic by construction: every edge points forward', () => {
    expect(allEdgesForward(generateDag({ nodeCount: 300, edgeCount: 900, seed: 11 }))).toBe(true);
  });

  it('keeps durations inside the requested range', () => {
    const data = generateDag({
      nodeCount: 500,
      edgeCount: 0,
      seed: 3,
      minDuration: 2,
      maxDuration: 6,
    });
    expect(data.nodes.every((n) => Number.isInteger(n.duration))).toBe(true);
    expect(Math.min(...data.nodes.map((n) => n.duration))).toBeGreaterThanOrEqual(2);
    expect(Math.max(...data.nodes.map((n) => n.duration))).toBeLessThanOrEqual(6);
  });

  it('can generate the complete DAG (maximum number of edges)', () => {
    const data = generateDag({ nodeCount: 6, edgeCount: 15, seed: 8 });
    expect(data.edges).toHaveLength(15);
    expect(validateGraphData(data).valid).toBe(true);
  });

  it('handles empty and edgeless graphs', () => {
    expect(generateDag({ nodeCount: 0, edgeCount: 0, seed: 1 })).toEqual({ nodes: [], edges: [] });
    expect(generateDag({ nodeCount: 1, edgeCount: 0, seed: 1 }).nodes).toHaveLength(1);
  });

  it('rejects impossible requests', () => {
    expect(() => generateDag({ nodeCount: 3, edgeCount: 4, seed: 1 })).toThrow(RangeError);
    expect(() => generateDag({ nodeCount: -1, edgeCount: 0, seed: 1 })).toThrow(RangeError);
    expect(() => generateDag({ nodeCount: 3, edgeCount: 1.5, seed: 1 })).toThrow(RangeError);
    expect(() =>
      generateDag({ nodeCount: 3, edgeCount: 1, seed: 1, minDuration: 5, maxDuration: 2 }),
    ).toThrow(RangeError);
  });
});

describe('generateCyclicGraph', () => {
  const options = { nodeCount: 60, edgeCount: 120, seed: 21, cycleLengths: [3, 4] };

  it('is reproducible and structurally valid', () => {
    const data = generateCyclicGraph(options);
    expect(data).toEqual(generateCyclicGraph(options));
    expect(validateGraphData(data).valid).toBe(true);
  });

  it('contains every edge of each planted cycle', () => {
    const graph = buildGraph(generateCyclicGraph(options));
    const id = (i: number) => nodeId(i, 60);
    // Cycle 1 on indices 0,1,2. Cycle 2 on indices 30,31,32,33 (slice size 30).
    expect(graph.hasEdge(id(0), id(1))).toBe(true);
    expect(graph.hasEdge(id(1), id(2))).toBe(true);
    expect(graph.hasEdge(id(2), id(0))).toBe(true);
    expect(graph.hasEdge(id(30), id(31))).toBe(true);
    expect(graph.hasEdge(id(31), id(32))).toBe(true);
    expect(graph.hasEdge(id(32), id(33))).toBe(true);
    expect(graph.hasEdge(id(33), id(30))).toBe(true);
  });

  it('has exactly one backward edge per planted cycle', () => {
    const data = generateCyclicGraph(options);
    const index = new Map(data.nodes.map((node, i) => [node.id, i]));
    const backward = data.edges.filter((e) => index.get(e.from)! > index.get(e.to)!);
    expect(backward).toHaveLength(2);
  });

  it('rejects invalid cycle requests', () => {
    expect(() => generateCyclicGraph({ ...options, cycleLengths: [] })).toThrow(RangeError);
    expect(() => generateCyclicGraph({ ...options, cycleLengths: [1] })).toThrow(RangeError);
    expect(() => generateCyclicGraph({ ...options, cycleLengths: [40, 40] })).toThrow(RangeError);
  });
});

describe('committed datasets', () => {
  const datasetsDir = resolve(import.meta.dirname, '../../datasets');

  it.each(DATASET_SPECS.map((spec) => [spec.file, spec] as const))(
    '%s matches its generator exactly and loads into a Graph',
    (_file, spec) => {
      const onDisk = readFileSync(resolve(datasetsDir, spec.file), 'utf8');
      expect(onDisk).toBe(serializeGraphData(spec.generate()));

      const parsed = JSON.parse(onDisk) as GraphData;
      const graph = buildGraph(parsed);
      expect(graph.vertexCount).toBe(parsed.nodes.length);
      expect(graph.edgeCount).toBe(parsed.edges.length);
    },
  );

  it.each(DATASET_SPECS.map((spec) => [spec.file, spec] as const))(
    '%s: BFS and DFS each visit every node exactly once',
    (_file, spec) => {
      const graph = buildGraph(spec.generate());
      const all = graph.vertices().sort();
      expect([...bfsAll(graph).order].sort()).toEqual(all);
      expect([...dfsAll(graph).order].sort()).toEqual(all);
      expect([...dfsAll(graph).postOrder].sort()).toEqual(all);
    },
  );

  it.each(DATASET_SPECS.map((spec) => [spec.file, spec] as const))(
    '%s: topological sorting and cycle detection give the expected verdict',
    (file, spec) => {
      const graph = buildGraph(spec.generate());
      const kahn = topologicalSortKahn(graph);
      const depthFirst = topologicalSortDfs(graph);
      const cycles = detectCycle(graph);

      if (file === 'cyclic.json') {
        expect(kahn.hasCycle).toBe(true);
        expect(depthFirst.hasCycle).toBe(true);
        expect(cycles.hasCycle).toBe(true);
        // The reported cycle is a real closed path in the graph.
        const path = cycles.cycle!;
        expect(path[0]).toBe(path[path.length - 1]);
        for (let i = 0; i + 1 < path.length; i++) {
          expect(graph.hasEdge(path[i]!, path[i + 1]!)).toBe(true);
        }
        // All 12 nodes of the three planted cycles are blocked.
        for (const index of [0, 1, 2, 33, 34, 35, 36, 66, 67, 68, 69, 70]) {
          expect(kahn.unprocessed).toContain(nodeId(index, 100));
        }
      } else {
        expect(cycles).toEqual({ hasCycle: false, cycle: null });
        expect(kahn.hasCycle).toBe(false);
        expect(depthFirst.hasCycle).toBe(false);
        expect(isValidTopologicalOrder(graph, kahn.order)).toBe(true);
        expect(isValidTopologicalOrder(graph, depthFirst.order)).toBe(true);
      }
    },
  );

  it.each(DATASET_SPECS.map((spec) => [spec.file, spec] as const))(
    '%s: strongly connected components match how the dataset was built',
    (file, spec) => {
      const graph = buildGraph(spec.generate());
      const result = tarjanScc(graph);
      expect(result.components.flat()).toHaveLength(graph.vertexCount);

      if (file === 'cyclic.json') {
        // Exactly the three planted cycles: indices 0-2, 33-36 and 66-70.
        const range = (start: number, length: number) =>
          Array.from({ length }, (_, i) => nodeId(start + i, 100)).join(',');
        const found = result.cyclicComponents.map((c) => [...c].sort().join(',')).sort();
        expect(found).toEqual([range(0, 3), range(33, 4), range(66, 5)].sort());
        expect(result.components).toHaveLength(100 - 12 + 3);
      } else {
        expect(result.cyclicComponents).toEqual([]);
        expect(result.components).toHaveLength(graph.vertexCount);
      }
    },
  );

  it('has the sizes promised by the specification', () => {
    const sizes = Object.fromEntries(
      DATASET_SPECS.map((spec) => {
        const data = spec.generate();
        return [spec.file, [data.nodes.length, data.edges.length]];
      }),
    );
    expect(sizes['small.json']).toEqual([100, 250]);
    expect(sizes['medium.json']).toEqual([1_000, 3_000]);
    expect(sizes['large.json']).toEqual([5_000, 15_000]);
    expect(sizes['cyclic.json']?.[0]).toBe(100);
  });

  it('acyclic datasets only have forward edges; the cyclic one has three back edges', () => {
    for (const spec of DATASET_SPECS) {
      const data = spec.generate();
      if (spec.file === 'cyclic.json') {
        const index = new Map(data.nodes.map((node, i) => [node.id, i]));
        const backward = data.edges.filter((e) => index.get(e.from)! > index.get(e.to)!);
        expect(backward).toHaveLength(3);
      } else {
        expect(allEdgesForward(data)).toBe(true);
      }
    }
  });
});
