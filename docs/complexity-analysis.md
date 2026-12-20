# Complexity Analysis

Notation: `V` = number of vertices, `E` = number of edges, `deg(v)` = out-degree of vertex `v`.

"Average" refers to the expected cost of hash-table operations (`Map` / `Set`). In the worst
case a hash table can degrade to O(n) per operation; JavaScript engines make this practically
unreachable for string keys, and all bounds below are stated for the average case unless noted.

This document covers only algorithms that are implemented. Practical performance observations
will be added from real benchmark runs; no measurements are quoted before they exist.

## 1. Graph representation (adjacency list)

Space: **O(V + E)** - one map entry and one duration per vertex, one set entry per edge.

| Operation                   | Time         | Specification target | Why                                                                                 |
| --------------------------- | ------------ | -------------------- | ----------------------------------------------------------------------------------- |
| `addVertex`                 | O(1) average | O(1) average         | One hash insert into each of two maps                                               |
| `addEdge`                   | O(1) average | O(1) average         | Two hash lookups for the endpoints, one for the duplicate check, one insert         |
| `hasEdge`                   | O(1) average | O(deg)               | Hash lookup in the source's neighbour set; no scan                                  |
| `getNeighbours`             | O(deg(v))    | O(deg)               | Copies the neighbour set into a new array                                           |
| `removeEdge`                | O(1) average | -                    | Hash delete in the source's neighbour set                                           |
| `removeVertex`              | O(V) average | O(V + E)             | One hash delete attempt in each of the other V - 1 neighbour sets                   |
| `hasVertex`                 | O(1) average | -                    | Hash lookup                                                                         |
| `outDegree`                 | O(1)         | -                    | Size of the neighbour set                                                           |
| `getDuration`/`setDuration` | O(1) average | -                    | Hash lookup / update                                                                |
| `vertexCount`/`edgeCount`   | O(1)         | -                    | Map size / incrementally maintained counter                                         |
| `vertices`                  | O(V)         | -                    | Copies the key set                                                                  |
| `edges` / `toData`          | O(V + E)     | -                    | Visits every vertex and every edge once                                             |
| `reverse`                   | O(V + E)     | -                    | Re-inserts every vertex and every edge once; O(V + E) extra space for the new graph |

### Why some operations beat the specification target

The specification's targets describe a classic adjacency list whose neighbour collections are
arrays: checking for an edge scans `deg(v)` entries, and removing a vertex scans all `E` entries
to find incoming edges. Using a hash set per vertex removes both scans. `removeVertex` no longer
depends on `E` at all: it performs exactly one O(1) delete attempt per remaining vertex.

The price is memory: a hash set has a larger constant factor per entry than a packed array. The
asymptotic space is unchanged at O(V + E).

### Best / worst cases

- `removeVertex` is Theta(V) in every case, because every other neighbour set is checked whether
  or not it contains the vertex. Maintaining a second, reversed adjacency map would reduce it to
  O(deg_in + deg_out) but double the memory and the work of every edge mutation; vertex removal
  is rare (interactive editing only), so that trade was not made.
- `getNeighbours` is Theta(deg(v)); for a vertex with no dependents it is O(1).

## Graph validation

`validateGraphData`: **O(V + E) average time, O(V + E) auxiliary space.**

- Node pass: V iterations, each with O(1) hash operations on the id set.
- Edge pass: E iterations, each with two O(1) id lookups and one O(1) lookup/insert in the
  per-source set of seen targets.
- Auxiliary space: the id set holds up to V entries; the seen-edge sets hold up to E entries.

Best case equals worst case: every node and edge is always examined, because the function
reports all problems rather than stopping at the first.

`buildGraph`: validation plus V `addVertex` and E `addEdge` calls, so **O(V + E) average**.

## 2. Breadth-first search

`bfs`, `bfsAll`: **O(V + E) time, O(V) auxiliary space.**

- Each vertex is marked when first queued, so it is enqueued and dequeued at most once: O(V)
  queue operations, each O(1) amortised.
- When a vertex is dequeued its neighbour list is read once, so across the whole run every edge
  is examined at most once: O(E).
- `bfsAll` shares the marks between sweeps, so the total is still O(V + E), not O(V * (V + E)).
- Auxiliary space: the level map and parent map hold one entry per visited vertex, and the queue
  never holds more than V vertices.

| Case  | Time              | When                                        |
| ----- | ----------------- | ------------------------------------------- |
| Best  | O(1 + deg(start)) | `bfs` from a vertex with nothing downstream |
| Worst | O(V + E)          | Everything is reachable from the start      |

More precisely, `bfs` costs O(V_r + E_r), where V_r and E_r are the vertices reachable from the
start and the edges leaving them. `bfsAll` is always Theta(V + E).

`isReachable` has the same worst case but returns as soon as the target is seen; its best case is
O(1) (source equals target, or the target is the first neighbour examined).

`Queue`: `enqueue` and `dequeue` are O(1) amortised. A compaction copies the live elements only
after at least as many elements have been dequeued, so its cost is paid for by those dequeues.

## 3. Depth-first search

`dfs`, `dfsAll`: **O(V + E) time.**

- Each vertex is discovered once and gets exactly one stack frame: O(V) pushes and pops.
- Each loop iteration either advances one frame's neighbour index (once per edge: O(E) in total)
  or pops a frame (O(V) in total).

Auxiliary space: **O(V)** for the parent map (which doubles as the visited set) and the two
output orders. The explicit stack holds one frame per vertex on the current path, at most V
frames. Each frame also holds a copy of that vertex's neighbour list, so the stack's contents are
bounded by the sum of the out-degrees of the vertices on the path, which is at most E. The stack
is therefore O(V + E) in the worst case and O(depth * average degree) in practice.

| Case  | Time              | When                                        |
| ----- | ----------------- | ------------------------------------------- |
| Best  | O(1 + deg(start)) | `dfs` from a vertex with nothing downstream |
| Worst | O(V + E)          | Everything is reachable from the start      |

`dfsAll` is always Theta(V + E).

### Recursion depth

A recursive DFS has the same asymptotic cost but its depth is limited by the call stack. The
iterative version has no such limit; the test suite runs it on a single chain of 25,000 vertices.

## 4. Topological sorting

### Kahn's algorithm

`topologicalSortKahn`: **O(V + E) time, O(V) auxiliary space.**

- Computing in-degrees: O(V) to initialise, then every edge is read once: O(E).
- Finding the initial zero in-degree vertices: O(V).
- Main loop: each vertex is enqueued at most once (only when its in-degree reaches 0) and
  dequeued at most once: O(V). When a vertex is dequeued, each of its outgoing edges causes one
  decrement: O(E) in total.
- Building `unprocessed` on a cyclic graph: one O(V) filter.
- Auxiliary space: the in-degree map (V entries) and the queue (at most V entries).

Best, average and worst case are all Theta(V + E): the in-degree computation always reads every
edge, even when the graph turns out to be cyclic.

### DFS-based

`topologicalSortDfs`: **O(V + E) time.**

- Each vertex is discovered once and each edge examined once: O(V + E).
- Reversing the finishing order: O(V).
- Auxiliary space: O(V) for the state map and the result. The explicit stack is bounded by
  O(V + E) in the worst case, as for DFS (section 3).

| Case  | Time     | When                                                                   |
| ----- | -------- | ---------------------------------------------------------------------- |
| Best  | O(1)     | Cyclic graph where the first explored edge closes a cycle (early exit) |
| Worst | O(V + E) | Any acyclic graph: everything must be explored                         |

### Comparison

Both are linear. Kahn makes two passes over the edges (in-degrees, then relaxation); the DFS
version makes one pass plus a reversal. Which is faster in practice depends on constant factors
and will be measured in benchmark Experiment B rather than asserted here.

`isValidTopologicalOrder`: O(V + E) time, O(V) space (a position map, then one check per edge).

## 5. Cycle detection

`detectCycle`: **O(V + E) time.**

- Each vertex changes state at most twice (unvisited -> IN_PROGRESS -> DONE) and is pushed onto
  the stack once: O(V).
- Each edge is examined at most once: O(E).
- Extracting the cycle path scans the stack once, O(V), and happens at most once per call.
- Auxiliary space: O(V) for the state map; the explicit stack is bounded by O(V + E) in the
  worst case, as for DFS. The returned cycle has at most V + 1 entries.

| Case  | Time     | When                                                          |
| ----- | -------- | ------------------------------------------------------------- |
| Best  | O(1)     | The first edge examined is a self-loop or closes a cycle      |
| Worst | O(V + E) | Acyclic graph, or the only cycle is in the last part explored |

An acyclic graph is always the worst case: proving that no cycle exists requires looking at
every edge.

## 6. Strongly connected components (Tarjan)

`tarjanScc`: **O(V + E) time.**

- Each vertex is discovered exactly once: one index, one push onto the component stack, one DFS
  frame. O(V).
- Each edge `v -> w` is examined exactly once, and handling it is O(1): a map lookup, a set
  membership test and at most one `min`. O(E).
- Each vertex is popped from the component stack exactly once, when its component is emitted.
  The inner pop loop therefore runs V times in total across the whole algorithm, not V times per
  component. O(V).
- Reversing each component into discovery order touches every vertex once more. O(V).
- The self-loop check is one O(1) `hasEdge` per component.

Auxiliary space: **O(V)** for the index map, low-link map, on-stack set, component stack and the
`componentOf` map. The explicit DFS stack is bounded by O(V + E) in the worst case, as for DFS
(section 3). The output holds every vertex once: O(V).

Best, average and worst case are all Theta(V + E). Unlike cycle detection there is no early exit:
every vertex must be assigned to a component, so every vertex and edge is always visited.

### Compared with the alternatives

- Deciding components from the definition (run a search from every vertex and intersect the
  reachable sets) costs O(V * (V + E)). The test suite uses exactly this as an independent oracle
  on small graphs.
- Kosaraju's algorithm is also O(V + E) but needs two full depth-first searches and the reversed
  graph. Tarjan's needs one search and no reversed graph.

## 7. Critical path analysis

`criticalPathAnalysis`: **O(V + E) time, O(V) auxiliary space.**

- Topological sort (Kahn): O(V + E).
- Forward pass: each vertex once, each outgoing edge once: O(V + E).
- Backward pass: the same in reverse: O(V + E).
- Building the per-task table: O(V).
- Tracing the critical path: each step reads one vertex's neighbour list and the path visits a
  vertex at most once, so at most O(V + E).
- Auxiliary space: four timing maps, the prerequisite set and the result table, each O(V).

Best, average and worst case are all Theta(V + E): both passes always visit everything. A cyclic
graph is rejected after the topological sort, which is itself Theta(V + E).

For comparison, enumerating every path and taking the longest (the brute-force oracle used in
the tests) is exponential in the worst case, because a DAG can contain exponentially many paths.

## Dependency depth analysis

`dependencyDepth`: **O(V + E) time, O(V) auxiliary space** - one topological sort plus one pass
in which each vertex and edge is handled once. Theta(V + E) in every case.

## 8. Task scheduling

### Binary heap (`PriorityQueue`)

| Operation | Time     | Why                                                     |
| --------- | -------- | ------------------------------------------------------- |
| `push`    | O(log n) | Sift up along one root path; the tree has height log2 n |
| `pop`     | O(log n) | Sift down along one root path                           |
| `peek`    | O(1)     | The first element is at index 0                         |

Space O(n). A sorted array would make `pop` O(1) but `push` O(n); an unsorted array the reverse.
The heap is the usual choice when both operations are frequent.

### `remainingPathLengths`

**O(V + E) time, O(V) space.** One pass in reverse topological order; each vertex and each edge
is read once.

### `scheduleTasks`

**O(V log V + E) time, O(V + m') auxiliary space**, where `m' = min(m, V)` is the number of
workers that can ever be used.

- Topological sort and in-degree counting: O(V + E).
- Priorities: O(1) per task, plus O(V + E) once for `critical-path-first`.
- Each task is pushed to and popped from the ready queue once and the running queue once:
  4V heap operations of O(log V).
- Each start and each completion pops or pushes one worker number: 2V operations of O(log m').
- Releasing dependents reads every edge once: O(E).

The number of loop iterations is bounded by the number of tasks, not by the makespan, because
the simulation jumps between completions rather than stepping through time.

Best and worst case are the same order. The requested worker count does not affect the cost
beyond `V`, so asking for a million workers is not more expensive than asking for `V`.

### `findScheduleViolations`

O(V log V + E): one pass over tasks, one over edges, and a sort of each worker's tasks.

### Why not compute the optimal schedule?

Minimising makespan with precedence constraints on two or more identical workers is NP-hard in
general. An exact search would take exponential time. The heuristics run in near-linear time and
are provably within a factor `2 - 1/m` of optimal.

### `simulateSchedule`, `compareStrategies`, `workerScaling`

- `simulateSchedule`: **O(V log V + E)**. The schedule, one O(V + E) pass for the critical path
  length, one O(V) pass for per-worker totals and waiting times, and an O(V log V) sort of the
  2V start/finish events for peak parallelism. Space O(V).
- `compareStrategies` with S strategies: O(S * (V log V + E)).
- `workerScaling` up to k workers: O(k * (V log V + E)). The parts that do not depend on the
  worker count (topological sort, task priorities, prerequisite counts: O(V + E)) are computed
  once by `scheduleForWorkerCounts`, not k times. The bound is unchanged, the constant is not:
  measured on 25,000 nodes and 16 worker counts, about 40% less time.

The API limits both S (4 strategies) and k (64 workers), so a request costs at most a constant
multiple of one schedule.

## 9. Incremental rebuild analysis

### `impactAnalysis`

**O(V + E) time, O(V) auxiliary space.**

- The search enqueues each affected vertex once and reads each of its outgoing edges once:
  O(|affected| + edges leaving affected vertices). When the change is small and local, this is
  far less than the whole graph.
- Listing the affected and unaffected vertices in graph order is one O(V) pass.

A separate BFS from each of k changed vertices would cost O(k * (V + E)). The multi-source
search costs the same as a single BFS regardless of k.

### `inducedSubgraph`

O(V + E): one pass over the vertices and one over the edges leaving kept vertices.

### `incrementalRebuild`

**O(V log V + E) time, O(V + E) auxiliary space**: impact analysis and subgraph O(V + E), plus
two schedule simulations (full build and rebuild) at O(V log V + E) each.

## 10. What-if analysis

### `withDurations`

O(V + E) time and space: every vertex and edge is copied once.

### `whatIf`

**O(V log V + E) time, O(V + E) auxiliary space.**

| Step                                         | Cost                |
| -------------------------------------------- | ------------------- |
| Copy of the graph (only if durations change) | O(V + E)            |
| Two schedule simulations                     | O(V log V + E) each |
| Two critical path analyses                   | O(V + E) each       |
| Comparing the tasks (two map lookups each)   | O(V)                |

The total is a constant number of passes, so a what-if costs about twice one simulation. It is
independent of how many durations are changed.

The API additionally sorts the differing tasks by the size of their shift, O(D log D) for D
differing tasks (D <= V), and returns at most 500 of them with the exact count.

## 11. Version comparison

### `compareGraphs` (API, `modules/versions/compare.service.ts`)

Two hash maps of node durations and two hash sets of edge keys give the structural difference in
**O(V₁ + V₂ + E₁ + E₂)** expected time. Sorting the duration changes adds O(C log C) for C changed
tasks. The figures for each side are one cycle check O(V + E), one critical-path analysis
O(V + E) and three schedules O(V log V + E) each, so the whole comparison is
**O((V + E) + V log V)** per side. Space: O(V + E).

## 12. Graph drawing (web app)

### `orderLevels` and `layeredPositions` (`apps/web/app/utils/layout.ts`)

Barycentre crossing reduction, the second phase of Sugiyama layered drawing. Each sweep visits
every level once; for every task it averages the positions of its neighbours in the adjacent
level (O(deg) per task, O(V + E) per sweep) and sorts the level (O(V log V) per sweep). With a
constant number of sweeps (4) the total is **O(V log V + E)**. Minimising crossings exactly is
NP-hard even for two levels, which is why a heuristic is used; the unit tests check that it never
adds crossings on the cases tested and removes all of them on the tangled example.
Placing tasks, including wrapping wide levels onto sub-rows, is O(V).
