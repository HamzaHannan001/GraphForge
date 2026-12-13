import { GraphError } from './errors';
import type { DirectedEdge, GraphData, VertexId, WeightedVertex } from './types';

/**
 * Directed graph stored as an adjacency list.
 *
 * Representation
 * --------------
 * `adjacency` maps every vertex to the collection of its out-neighbours:
 *
 *     DB        -> [AUTH, ANALYTICS]
 *     AUTH      -> [DASH]
 *     ANALYTICS -> [REPORT]
 *     DASH      -> []
 *     REPORT    -> []
 *
 * Each neighbour collection is an insertion-ordered hash set rather than a
 * plain array. It is still an adjacency list (one neighbour collection per
 * vertex, O(V + E) space), but membership can be tested in O(1) on average,
 * which lets `addEdge` reject duplicate edges without scanning the list.
 * Iteration order is insertion order, so every algorithm built on top of this
 * class is deterministic.
 *
 * Edge convention: `from -> to` means `from` must finish before `to` can begin.
 *
 * Self-loops (`A -> A`) are representable on purpose: a task that depends on
 * itself is a circular dependency, and reporting it is the job of cycle
 * detection, not of the data structure.
 *
 * Space: O(V + E).
 */
export class Graph {
  private readonly adjacency = new Map<VertexId, Set<VertexId>>();
  private readonly durations = new Map<VertexId, number>();
  private edgeTotal = 0;

  /** Number of vertices. O(1). */
  get vertexCount(): number {
    return this.adjacency.size;
  }

  /** Number of edges. O(1) - maintained incrementally instead of recounted. */
  get edgeCount(): number {
    return this.edgeTotal;
  }

  /** O(1) average. */
  hasVertex(id: VertexId): boolean {
    return this.adjacency.has(id);
  }

  /**
   * Adds a vertex with an execution duration.
   * Time: O(1) average.
   * @throws GraphError INVALID_VERTEX_ID | INVALID_DURATION | DUPLICATE_VERTEX
   */
  addVertex(id: VertexId, duration = 0): void {
    if (typeof id !== 'string' || id.length === 0) {
      throw new GraphError('INVALID_VERTEX_ID', 'Vertex id must be a non-empty string');
    }
    assertValidDuration(id, duration);
    if (this.adjacency.has(id)) {
      throw new GraphError('DUPLICATE_VERTEX', `Vertex "${id}" already exists`);
    }
    this.adjacency.set(id, new Set());
    this.durations.set(id, duration);
  }

  /**
   * Removes a vertex together with every edge that starts or ends at it.
   *
   * Outgoing edges are dropped with the vertex's own neighbour set. Incoming
   * edges can start at any other vertex, so every neighbour set is checked once.
   *
   * Time: O(V) average with hash-set neighbour collections, which is within the
   * O(V + E) bound of a classic array-based adjacency list.
   * @throws GraphError VERTEX_NOT_FOUND
   */
  removeVertex(id: VertexId): void {
    const outgoing = this.adjacency.get(id);
    if (outgoing === undefined) {
      throw new GraphError('VERTEX_NOT_FOUND', `Vertex "${id}" does not exist`);
    }
    this.edgeTotal -= outgoing.size;
    this.adjacency.delete(id);
    this.durations.delete(id);

    for (const neighbours of this.adjacency.values()) {
      if (neighbours.delete(id)) {
        this.edgeTotal -= 1;
      }
    }
  }

  /**
   * Adds the directed edge `from -> to`.
   * Time: O(1) average (hash lookup for both endpoints and for the duplicate check).
   * @throws GraphError VERTEX_NOT_FOUND | DUPLICATE_EDGE
   */
  addEdge(from: VertexId, to: VertexId): void {
    const neighbours = this.requireNeighbours(from);
    if (!this.adjacency.has(to)) {
      throw new GraphError('VERTEX_NOT_FOUND', `Vertex "${to}" does not exist`);
    }
    if (neighbours.has(to)) {
      throw new GraphError('DUPLICATE_EDGE', `Edge "${from}" -> "${to}" already exists`);
    }
    neighbours.add(to);
    this.edgeTotal += 1;
  }

  /**
   * Removes the directed edge `from -> to`.
   * Time: O(1) average.
   * @throws GraphError VERTEX_NOT_FOUND | EDGE_NOT_FOUND
   */
  removeEdge(from: VertexId, to: VertexId): void {
    const neighbours = this.requireNeighbours(from);
    if (!neighbours.delete(to)) {
      throw new GraphError('EDGE_NOT_FOUND', `Edge "${from}" -> "${to}" does not exist`);
    }
    this.edgeTotal -= 1;
  }

  /**
   * Whether the edge `from -> to` exists. Unknown vertices simply yield `false`.
   * Time: O(1) average (within the O(degree) bound of a list scan).
   */
  hasEdge(from: VertexId, to: VertexId): boolean {
    return this.adjacency.get(from)?.has(to) ?? false;
  }

  /**
   * Out-neighbours of `id`: the tasks that directly depend on it.
   * Returns a fresh array, so callers cannot corrupt the graph by mutating it.
   * Time: O(degree).
   * @throws GraphError VERTEX_NOT_FOUND
   */
  getNeighbours(id: VertexId): VertexId[] {
    return [...this.requireNeighbours(id)];
  }

  /**
   * Out-degree of `id`. O(1).
   * @throws GraphError VERTEX_NOT_FOUND
   */
  outDegree(id: VertexId): number {
    return this.requireNeighbours(id).size;
  }

  /**
   * Execution duration of `id`. O(1) average.
   * @throws GraphError VERTEX_NOT_FOUND
   */
  getDuration(id: VertexId): number {
    const duration = this.durations.get(id);
    if (duration === undefined) {
      throw new GraphError('VERTEX_NOT_FOUND', `Vertex "${id}" does not exist`);
    }
    return duration;
  }

  /**
   * Changes the execution duration of an existing vertex. O(1) average.
   * @throws GraphError VERTEX_NOT_FOUND | INVALID_DURATION
   */
  setDuration(id: VertexId, duration: number): void {
    if (!this.adjacency.has(id)) {
      throw new GraphError('VERTEX_NOT_FOUND', `Vertex "${id}" does not exist`);
    }
    assertValidDuration(id, duration);
    this.durations.set(id, duration);
  }

  /** All vertex ids in insertion order. O(V). */
  vertices(): VertexId[] {
    return [...this.adjacency.keys()];
  }

  /** All edges, grouped by source vertex in insertion order. O(V + E). */
  edges(): DirectedEdge[] {
    const result: DirectedEdge[] = [];
    for (const [from, neighbours] of this.adjacency) {
      for (const to of neighbours) {
        result.push({ from, to });
      }
    }
    return result;
  }

  /**
   * Returns a new graph with every edge reversed (`A -> B` becomes `B -> A`).
   * In the reversed graph the neighbours of a task are its prerequisites.
   * Vertices keep their order and durations. The original is not modified.
   * Time: O(V + E). Space: O(V + E) for the new graph.
   */
  reverse(): Graph {
    const reversed = new Graph();
    for (const [id, duration] of this.durations) {
      reversed.addVertex(id, duration);
    }
    for (const [from, neighbours] of this.adjacency) {
      for (const to of neighbours) {
        reversed.addEdge(to, from);
      }
    }
    return reversed;
  }

  /** Plain-data snapshot (the JSON import/export format). O(V + E). */
  toData(): GraphData {
    const nodes: WeightedVertex[] = [];
    for (const [id, duration] of this.durations) {
      nodes.push({ id, duration });
    }
    return { nodes, edges: this.edges() };
  }

  private requireNeighbours(id: VertexId): Set<VertexId> {
    const neighbours = this.adjacency.get(id);
    if (neighbours === undefined) {
      throw new GraphError('VERTEX_NOT_FOUND', `Vertex "${id}" does not exist`);
    }
    return neighbours;
  }
}

function assertValidDuration(id: VertexId, duration: number): void {
  if (typeof duration !== 'number' || !Number.isFinite(duration) || duration < 0) {
    throw new GraphError(
      'INVALID_DURATION',
      `Duration of vertex "${id}" must be a finite number >= 0`,
    );
  }
}
