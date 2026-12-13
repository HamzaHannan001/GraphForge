# GraphForge Algorithms

All algorithms live in `packages/algorithms`, are written by hand in TypeScript and use no
third-party graph library. This document grows with the implementation; it describes only what
exists in the code today.

| #   | Algorithm                              | Status      | Source                    |
| --- | -------------------------------------- | ----------- | ------------------------- |
| 1   | Graph representation (adjacency list)  | Implemented | `src/graph/graph.ts`      |
| -   | Graph validation                       | Implemented | `src/graph/validation.ts` |
| 2   | Breadth-first search                   | Planned     | `src/traversal/`          |
| 3   | Depth-first search                     | Planned     | `src/traversal/`          |
| 4   | Topological sorting (Kahn)             | Planned     | `src/sorting/`            |
| 5   | Cycle detection (DFS)                  | Planned     | `src/cycle-detection/`    |
| 6   | Strongly connected components (Tarjan) | Planned     | `src/scc/`                |
| 7   | Critical path analysis                 | Planned     | `src/optimization/`       |
| 8   | Parallel scheduling (FIFO, CPF, LPT)   | Planned     | `src/scheduling/`         |
| 9   | Incremental rebuild                    | Planned     | `src/optimization/`       |

## Edge convention

An edge `A -> B` means **A must finish before B can begin**. The out-neighbours of a vertex are
therefore the tasks that directly depend on it (its _dependents_). The prerequisites of a vertex
are its out-neighbours in the reversed graph.

## 1. Graph representation

### Idea

A directed graph is stored as an **adjacency list**: for every vertex, the collection of vertices
its outgoing edges point to.

```
DB        -> [AUTH, ANALYTICS]
AUTH      -> [DASH]
ANALYTICS -> [REPORT]
DASH      -> []
REPORT    -> []
```

An adjacency list uses O(V + E) memory. The alternative, an adjacency matrix, uses O(V^2)
regardless of how many edges exist. Dependency graphs are sparse (the benchmark datasets have
about 3 edges per vertex), so for 25,000 vertices a matrix would need 625 million cells to store
75,000 edges. Every algorithm in this project also works by "visit each neighbour of a vertex",
which an adjacency list answers in O(degree) and a matrix in O(V).

### Data structures

```ts
adjacency: Map<VertexId, Set<VertexId>>; // vertex -> its out-neighbours
durations: Map<VertexId, number>; // vertex -> execution time
edgeTotal: number; // maintained on every add/remove
```

Each neighbour collection is an **insertion-ordered hash set** instead of a plain array. It is
still one neighbour collection per vertex, but:

- `addEdge` can reject a duplicate edge with an O(1) average lookup instead of scanning the list;
- `removeEdge` and `hasEdge` are O(1) average instead of O(degree);
- iteration follows insertion order, so traversals and orderings are deterministic.

The edge count is kept in a counter that is updated by every mutation, so reading it is O(1)
rather than O(V).

### Operations

| Operation                     | What it does                                                              |
| ----------------------------- | ------------------------------------------------------------------------- |
| `addVertex(id, d)`            | Adds a vertex with duration `d`. Rejects duplicates and invalid durations |
| `removeVertex(id)`            | Removes the vertex and every edge that starts or ends at it               |
| `addEdge(a, b)`               | Adds `a -> b`. Both vertices must exist; duplicates are rejected          |
| `removeEdge(a, b)`            | Removes `a -> b`                                                          |
| `hasVertex` / `hasEdge`       | Existence checks; never throw                                             |
| `getNeighbours(id)`           | Copy of the out-neighbours of `id`                                        |
| `outDegree(id)`               | Number of out-neighbours                                                  |
| `getDuration` / `setDuration` | Read / change a vertex's duration                                         |
| `vertices()` / `edges()`      | All vertices / all edges, in insertion order                              |
| `vertexCount` / `edgeCount`   | Sizes                                                                     |
| `reverse()`                   | New graph with every edge flipped; the original is untouched              |
| `toData()`                    | Plain `{ nodes, edges }` snapshot (the JSON format)                       |

`removeVertex` is the only operation that must look beyond one vertex. Outgoing edges disappear
with the vertex's own neighbour set. Incoming edges may start anywhere, so each other vertex's
neighbour set is asked to delete the removed id.

`reverse()` copies all vertices, then inserts `b -> a` for every edge `a -> b`.

### Error handling

Invalid mutations throw a `GraphError` with a stable `code` (`DUPLICATE_VERTEX`,
`VERTEX_NOT_FOUND`, `DUPLICATE_EDGE`, `EDGE_NOT_FOUND`, `INVALID_DURATION`, `INVALID_VERTEX_ID`)
and leave the graph unchanged. Getters return copies, so callers cannot corrupt internal state.

### Self-loops and cycles

The structure can represent a self-loop `A -> A` and any cycle. A circular dependency is a
property of the graph that the user needs to be _told about_, so it is reported by cycle
detection rather than made unrepresentable.

## Graph validation

`validateGraphData(data)` checks a plain `{ nodes, edges }` description (for example an imported
JSON file) and returns **all** problems, each with a code, a message and its position
(`nodes[3]`, `edges[7]`):

| Code                     | Rule                                         |
| ------------------------ | -------------------------------------------- |
| `EMPTY_NODE_ID`          | Node ids are non-empty strings               |
| `INVALID_DURATION`       | Durations are finite numbers >= 0            |
| `DUPLICATE_NODE_ID`      | Node ids are unique                          |
| `INVALID_EDGE_REFERENCE` | Both endpoints of an edge are existing nodes |
| `DUPLICATE_EDGE`         | An edge appears at most once                 |

It makes one pass over the nodes (collecting ids in a hash set) and one pass over the edges
(recording, per source vertex, the set of targets already seen). Cycles are not validation errors.

`buildGraph(data)` validates and then constructs a `Graph`, throwing `GraphError('INVALID_GRAPH')`
with the full issue list when the data is invalid.

There are two layers of validation, each with one job:

1. `packages/shared` (Zod) checks the **shape** of incoming JSON: fields present, correct types.
2. `packages/algorithms` checks the **structure**: uniqueness and references.
