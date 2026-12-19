# GraphForge Algorithms

All algorithms live in `packages/algorithms`, are written by hand in TypeScript and use no
third-party graph library. This document grows with the implementation; it describes only what
exists in the code today.

| #   | Algorithm                                | Status      | Source                                |
| --- | ---------------------------------------- | ----------- | ------------------------------------- |
| 1   | Graph representation (adjacency list)    | Implemented | `src/graph/graph.ts`                  |
| -   | Graph validation                         | Implemented | `src/graph/validation.ts`             |
| 2   | Breadth-first search                     | Implemented | `src/traversal/bfs.ts`                |
| 3   | Depth-first search                       | Implemented | `src/traversal/dfs.ts`                |
| 4   | Topological sorting (Kahn, DFS)          | Implemented | `src/sorting/`                        |
| 5   | Cycle detection (DFS)                    | Implemented | `src/cycle-detection/detect-cycle.ts` |
| 6   | Strongly connected components (Tarjan)   | Implemented | `src/scc/tarjan.ts`                   |
| 7   | Critical path analysis, dependency depth | Implemented | `src/optimization/`                   |
| 8   | Parallel scheduling (FIFO, CPF, LPT)     | Planned     | `src/scheduling/`                     |
| 9   | Incremental rebuild                      | Planned     | `src/optimization/`                   |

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

## 2. Breadth-first search (BFS)

Source: `src/traversal/bfs.ts`, queue in `src/traversal/queue.ts`.

### Purpose

Visit everything reachable from a start vertex, **nearest first**. With the GraphForge edge
convention, a BFS from task `T` visits `T` and every task downstream of it: all tasks that
directly or transitively depend on `T`. This is the basis of dependency exploration and of the
incremental rebuild analysis.

### How it works

1. Mark the start vertex as seen with level 0 and put it in a queue.
2. Take the oldest vertex out of the queue and record it as visited.
3. For each of its neighbours that has not been seen: mark it, record its level (current + 1) and
   its parent, and put it in the queue.
4. Repeat from step 2 until the queue is empty.

Because a queue is first-in-first-out, every vertex at distance `d` leaves the queue before any
vertex at distance `d + 1`. The first time a vertex is reached is therefore along a path with the
fewest possible edges, so `levels` holds true shortest distances (in edges) and following
`parents` back to the start reconstructs a shortest path.

A vertex is marked when it is **queued**, not when it is dequeued. This guarantees each vertex
enters the queue at most once and is what makes BFS terminate on graphs with cycles.

### Example

```
DB -> AUTH -> DASH
DB -> ANALYTICS -> REPORT
```

`bfs(graph, 'DB')` visits `DB, AUTH, ANALYTICS, DASH, REPORT` with levels `0, 1, 1, 2, 2`.

### The queue

JavaScript arrays have no efficient "remove from the front": `Array.shift()` moves every
remaining element and costs O(n), which would make BFS O(V^2). `Queue` keeps a head index into a
backing array and advances it on dequeue; when half the array is consumed, the dead prefix is
dropped in one step. Enqueue and dequeue are O(1) amortised.

### Functions

| Function                   | Result                                                                |
| -------------------------- | --------------------------------------------------------------------- |
| `bfs(graph, start)`        | `order`, `levels`, `parents` for everything reachable from `start`    |
| `bfsAll(graph)`            | The same for the whole graph, plus `roots` (where each sweep started) |
| `isReachable(graph, a, b)` | Whether `b` is downstream of `a`; stops as soon as `b` is found       |

`bfsAll` tries vertices as roots in insertion order and starts a new sweep at each vertex that no
earlier sweep reached, so disconnected parts of the graph are covered.

## 3. Depth-first search (DFS)

Source: `src/traversal/dfs.ts`.

### Purpose

Visit everything reachable from a start vertex by following one path **as deep as possible**
before backing up. DFS provides the vertex _finishing order_ that cycle detection, DFS-based
topological sorting and Tarjan's algorithm are built on.

### How it works

1. Discover the start vertex: record it in `order` and push a frame for it onto a stack.
2. Look at the frame on top of the stack. If it has an unexplored edge, take the next one; if
   that neighbour has not been discovered, discover it (record it, push a frame for it).
3. If the top frame has no unexplored edges left, the vertex is **finished**: append it to
   `postOrder` and pop the frame.
4. Repeat from step 2 until the stack is empty.

### Why iterative

The textbook DFS is recursive and uses one call-stack frame per vertex on the current path. A
dependency chain of tens of thousands of tasks would exceed the JavaScript call-stack limit and
crash. This implementation keeps its own stack on the heap. Each frame stores the vertex and the
index of its next unexplored neighbour, so the visiting order is identical to the recursive
algorithm; a test checks this against a recursive reference implementation.

### Example

On the same graph, `dfs(graph, 'DB')` gives

- `order` (discovery): `DB, AUTH, DASH, ANALYTICS, REPORT`
- `postOrder` (finishing): `DASH, AUTH, REPORT, ANALYTICS, DB`

Compare BFS, which visits `ANALYTICS` before `DASH`.

### Post-order

A vertex is finished only after everything reachable from it is finished. On an acyclic graph
this means every task finishes after all of its dependents, so the **reverse** of `postOrder` is
a valid execution order.

### Functions

| Function            | Result                                                                |
| ------------------- | --------------------------------------------------------------------- |
| `dfs(graph, start)` | `order`, `postOrder`, `parents` for everything reachable from `start` |
| `dfsAll(graph)`     | The same for the whole graph, plus `roots`                            |

## BFS and DFS compared

|                        | BFS                             | DFS                                        |
| ---------------------- | ------------------------------- | ------------------------------------------ |
| Data structure         | Queue (FIFO)                    | Stack (LIFO)                               |
| Visiting order         | Level by level, nearest first   | One path to its end, then back up          |
| Extra information      | Shortest distance in edges      | Finishing order                            |
| Used in GraphForge for | Reachability, downstream impact | Cycle detection, SCC, topological ordering |
| Time                   | O(V + E)                        | O(V + E)                                   |

Both visit exactly the same set of vertices from a given start; only the order differs.

## 4. Topological sorting

A topological order lists every vertex so that for every edge `A -> B`, `A` comes before `B`. For
GraphForge it is a valid execution sequence: every task appears after all of its prerequisites.

A topological order exists **if and only if** the graph has no cycle. Most graphs have many valid
orders (independent tasks can go in any relative order), so two correct algorithms may return
different results. `isValidTopologicalOrder(graph, order)` checks an order against the definition
and is used to verify both algorithms.

### 4a. Kahn's algorithm

Source: `src/sorting/kahn.ts`. This is the algorithm GraphForge uses for execution ordering.

Idea: a task with no unfinished prerequisites can run now. Running it may free the tasks that
were waiting for it.

1. Compute the in-degree (number of prerequisites) of every vertex.
2. Put every vertex with in-degree 0 into a queue.
3. Remove a vertex from the queue and append it to the order.
4. For each of its dependents, reduce the in-degree by one. A dependent whose in-degree reaches 0
   has all prerequisites done, so it is queued.
5. Repeat from step 3 until the queue is empty.
6. If not all vertices were processed, the graph contains a cycle.

Why step 6 works: the vertices on a cycle each wait for another vertex on the same cycle, so none
of their in-degrees can ever reach 0. Anything downstream of a cycle is stuck for the same reason.

Example (`DB -> AUTH -> DASH`, `DB -> ANALYTICS -> REPORT`):

| Step | Queue           | Removed   | Order so far                      |
| ---- | --------------- | --------- | --------------------------------- |
| 0    | DB              |           |                                   |
| 1    | AUTH, ANALYTICS | DB        | DB                                |
| 2    | ANALYTICS, DASH | AUTH      | DB, AUTH                          |
| 3    | DASH, REPORT    | ANALYTICS | DB, AUTH, ANALYTICS               |
| 4    | REPORT          | DASH      | DB, AUTH, ANALYTICS, DASH         |
| 5    |                 | REPORT    | DB, AUTH, ANALYTICS, DASH, REPORT |

Result on a cyclic graph: `hasCycle` is `true`, `order` holds the tasks that could still be
processed, and `unprocessed` lists the blocked tasks (those on a cycle or downstream of one).
This lets the UI show exactly which part of a project cannot be built.

Ties are broken by insertion order, so the result is deterministic.

### 4b. DFS-based topological sort

Source: `src/sorting/dfs-topological.ts`. Implemented as an independent second method so the two
can be compared in the benchmarks.

Idea: DFS finishes a vertex only after everything that depends on it has been finished. In
finishing order every task therefore comes _after_ its dependents; reversing the list puts every
task _before_ its dependents.

The search marks a vertex IN_PROGRESS while it is on the current path. Meeting an IN_PROGRESS
vertex again means the graph has a cycle; the function then returns `hasCycle: true` with an
empty order.

On the example it returns `DB, ANALYTICS, REPORT, AUTH, DASH`: different from Kahn's result and
equally valid.

### Kahn and DFS compared

|                    | Kahn                                     | DFS-based                                |
| ------------------ | ---------------------------------------- | ---------------------------------------- |
| Works from         | Tasks with no prerequisites, forwards    | Finishing order, reversed                |
| Data structure     | In-degree map + queue                    | State map + stack                        |
| On a cyclic graph  | Returns the orderable part + blocked set | Reports the cycle, no order              |
| Shape of the order | Breadth-like: "everything ready now"     | Depth-like: follows one chain to its end |
| Time               | O(V + E)                                 | O(V + E)                                 |

Kahn's order corresponds to how a build actually proceeds (ready tasks first), which is why the
scheduler will build on it.

## 5. Cycle detection

Source: `src/cycle-detection/detect-cycle.ts`.

### Purpose

Decide whether the graph contains a circular dependency and, if so, return **one example cycle
as a path** such as `A -> B -> C -> A`, so the user can see what to fix.

### How it works

Run a depth-first search and track which vertices are on the path currently being explored.
Every vertex is in one of three states:

| State       | Textbook colour | Meaning                                             |
| ----------- | --------------- | --------------------------------------------------- |
| unvisited   | white           | Not reached yet                                     |
| IN_PROGRESS | grey            | On the current path: discovered but not finished    |
| DONE        | black           | Finished: everything reachable from it was explored |

When the search follows an edge `u -> v`:

- `v` unvisited: explore `v`.
- `v` IN_PROGRESS: `v` is an ancestor of `u` on the current path, so the path `v -> ... -> u`
  plus the edge `u -> v` is a cycle. Stop and report it.
- `v` DONE: `v` was fully explored without finding a way back to the current path, so this edge
  cannot close a cycle. Skip it.

### Why three states and not two

With only visited / not visited, a diamond would be reported as a cycle:

```
A -> B -> D
A -> C -> D
```

`D` is reached twice, but nothing leads back from `D` to `A`. The DONE state separates "I have
seen this vertex before" from "this vertex is on my current path"; only the second means a cycle.

### Reporting the path

The DFS uses an explicit stack, and that stack is exactly the current path. When the edge
`u -> v` reaches an IN_PROGRESS vertex `v`, the cycle is the portion of the stack from `v` to the
top, followed by `v` again. Vertices that merely lead into the cycle are below `v` on the stack
and are not included:

```
S -> A -> B -> C -> B        reported cycle: B -> C -> B   (S and A are not part of it)
```

A self-loop `A -> A` is reported as `['A', 'A']`.

The search is started from every unvisited vertex, so a cycle anywhere in the graph is found, not
only one reachable from the first vertex.

### One cycle, not all cycles

The function returns a single example. A graph can contain exponentially many distinct cycles,
so listing them all is not practical. The complete picture of which vertices are involved in
circular dependencies comes from strongly connected components (section 6).

## 6. Strongly connected components (Tarjan)

Source: `src/scc/tarjan.ts`.

### Purpose

A **strongly connected component** (SCC) is a maximal set of vertices in which every vertex can
reach every other one. In a dependency graph, an SCC with more than one task is a knot of tasks
that all depend on each other, directly or indirectly: none of them can be built first.

Cycle detection (section 5) answers "is there a circular dependency?" and shows one example.
SCCs answer "**which tasks** are involved in circular dependencies, and how do they group?"
A graph is acyclic exactly when every SCC is a single vertex without a self-loop.

### What the algorithm maintains

One depth-first search, with four pieces of bookkeeping:

| Item          | Meaning                                                                                         |
| ------------- | ----------------------------------------------------------------------------------------------- |
| `index[v]`    | Discovery number of `v` (0, 1, 2, ...)                                                          |
| `lowLink[v]`  | Smallest index reachable from `v` via tree edges plus at most one edge to a vertex on the stack |
| stack         | Vertices discovered but not yet assigned to a component                                         |
| on-stack flag | O(1) test for "is this vertex on the stack?"                                                    |

### How it works

When a vertex `v` is discovered: `index[v] = lowLink[v] = next number`, and `v` is pushed onto
the stack.

For each edge `v -> w`:

- `w` not discovered: explore `w` first. Afterwards `lowLink[v] = min(lowLink[v], lowLink[w])`.
- `w` on the stack: `w` belongs to the component being built, so
  `lowLink[v] = min(lowLink[v], index[w])`.
- `w` discovered but not on the stack: `w` already belongs to a finished component. The edge
  leaves the current component and is ignored.

When all edges of `v` are done: if `lowLink[v] === index[v]`, nothing reachable from `v` leads
back to an earlier vertex, so `v` is the **root** of a component. Pop the stack down to and
including `v`; the popped vertices are one SCC.

### Why the on-stack check matters

Without it, an edge into an already finished component would lower `lowLink[v]` and wrongly merge
two components. In `X <-> Y`, `Z -> X`, the component `{X, Y}` is finished and popped first; when
`Z` later follows `Z -> X`, `X` is not on the stack, so `Z` correctly stays in its own component.

### Example

```
IN -> A -> B -> C -> OUT        and  C -> A
```

| Event                    | index / lowLink             | Stack            | Output      |
| ------------------------ | --------------------------- | ---------------- | ----------- |
| discover IN, A, B, C     | IN 0/0, A 1/1, B 2/2, C 3/3 | IN, A, B, C      |             |
| edge C -> A (on stack)   | C 3/1                       | IN, A, B, C      |             |
| discover OUT             | OUT 4/4                     | IN, A, B, C, OUT |             |
| finish OUT (4 = 4: root) |                             | IN, A, B, C      | `{OUT}`     |
| finish C (1 != 3)        | B 2/1                       | IN, A, B, C      |             |
| finish B (1 != 2)        | A 1/1                       | IN, A, B, C      |             |
| finish A (1 = 1: root)   |                             | IN               | `{A, B, C}` |
| finish IN (0 = 0: root)  |                             |                  | `{IN}`      |

### Result

| Field              | Content                                                                                 |
| ------------------ | --------------------------------------------------------------------------------------- |
| `components`       | Every SCC; each vertex appears in exactly one                                           |
| `componentOf`      | Component index of every vertex                                                         |
| `cyclicComponents` | Components with more than one vertex or with a self-loop: everything involved in cycles |

Components are produced in **reverse topological order** of the component graph: if an edge
leads from component X to component Y, Y is listed first. A component is completed only after
everything it can reach, so this comes for free.

### Implementation notes

- Iterative, like the other DFS-based algorithms, so a 25,000-task chain cannot overflow the call
  stack. The explicit DFS stack is separate from Tarjan's component stack. The "after the
  recursive call returns" step is done when a frame is popped: the finished vertex's low-link is
  passed up to the frame below it.
- A single-vertex component is cyclic only if the vertex has an edge to itself, which is checked
  with one O(1) `hasEdge` call per component.

## 7. Critical path analysis

Source: `src/optimization/critical-path.ts`.

### Purpose

Answer "how long does the whole project take at best, and which tasks decide that?" under the
model: a task may start as soon as all its prerequisites have finished, and any number of tasks
can run at once (unlimited workers).

### Quantities

| Symbol | Name            | Meaning                                                      |
| ------ | --------------- | ------------------------------------------------------------ |
| ES     | Earliest start  | Earliest time the task can begin                             |
| EF     | Earliest finish | ES + duration                                                |
| LF     | Latest finish   | Latest time it can finish without delaying the project       |
| LS     | Latest start    | LF - duration                                                |
| Slack  |                 | LS - ES: how far the task can slip without delaying anything |

A task with zero slack is **critical**. The **critical path** is a longest chain of dependent
tasks; its durations add up to the project duration.

### How it works

1. Topologically sort the graph (Kahn). A cyclic graph has no schedule and is rejected with
   `CYCLE_DETECTED`.
2. **Forward pass**, in topological order:
   `ES(v) = max EF(u)` over prerequisites `u` (0 if none), `EF(v) = ES(v) + duration(v)`.
   The project duration is the largest EF.
3. **Backward pass**, in reverse topological order:
   `LF(v) = min LS(w)` over dependents `w` (project duration if none), `LS(v) = LF(v) - duration(v)`.
4. `Slack(v) = LS(v) - ES(v)`.
5. Trace one critical path: start at a critical task with no prerequisites and repeatedly move to
   a critical dependent that starts exactly when the current task finishes.

### Why it is dynamic programming

`ES(v)` is the length of the longest path that ends just before `v`. That path must arrive
through one of `v`'s prerequisites and must itself be a longest path to that prerequisite
(optimal substructure). Topological order guarantees every prerequisite's value is final before
it is used, so each sub-problem is solved exactly once. Finding a longest path is NP-hard in
general graphs; it is linear here only because the graph has no cycles.

### Worked example

```
A(3) -> C(4) -> E(3)
B(2) -> C
A    -> D(2) -> E
```

| Task | Duration | ES  | EF  | LS  | LF  | Slack | Critical |
| ---- | -------- | --- | --- | --- | --- | ----- | -------- |
| A    | 3        | 0   | 3   | 0   | 3   | 0     | yes      |
| B    | 2        | 0   | 2   | 1   | 3   | 1     |          |
| C    | 4        | 3   | 7   | 3   | 7   | 0     | yes      |
| D    | 2        | 3   | 5   | 5   | 7   | 2     |          |
| E    | 3        | 7   | 10  | 7   | 10  | 0     | yes      |

Project duration 10, critical path `A -> C -> E`. `B` can start up to 1 unit late and `D` up to
2 units late without affecting the finish time. This table is one of the hand-calculated
examples in the test suite.

### Details

- **Ties.** Several paths can be equally long (the specification's example graph has two paths
  of length 23). Then every task on any of them is critical, and one path is returned
  (first in topological / insertion order).
- **Why the trace in step 5 never gets stuck.** If a critical task `v` finishes before the
  project end, then `LF(v) = EF(v)` equals `LS(w)` for some dependent `w`. Since
  `ES(w) >= EF(v)` and `LS(w) >= ES(w)`, it follows that `ES(w) = LS(w) = EF(v)`: `w` is
  critical and starts exactly when `v` finishes.
- **Floating point.** Fractional durations accumulate rounding error (`0.1 + 0.2 + 0.3` is not
  exactly `0.6`), so "zero slack" is decided with a relative tolerance of 1e-9.
- **Meaning with limited workers.** The project duration computed here is a _lower bound_ for
  any schedule: no number of workers can beat the critical path.

## Dependency depth analysis

Source: `src/optimization/dependency-depth.ts`.

`depth(v)` is the number of edges on the longest chain of prerequisites leading to `v` (0 for a
task with none): `depth(v) = 1 + max depth(u)` over prerequisites `u`. It is computed exactly
like the forward pass above with every edge counted as 1 instead of a duration.

The result also groups tasks into `levels`: all tasks in one level are independent of each other
and all their prerequisites are in earlier levels, so level `d` is the `d`-th wave of tasks that
could run together. `maxDepth` and `averageDepth` summarise how deep a project's dependency
structure is.

Depth is not the same as a BFS level: BFS gives the _shortest_ distance from a start vertex,
depth the _longest_ chain of prerequisites. For `A -> B -> C` plus `A -> C`, the BFS level of
`C` is 1 but its depth is 2, because `C` still has to wait for `B`.

## 8. Task scheduling on a limited number of workers

Source: `packages/algorithms/src/scheduling/`.

Critical path analysis assumes any number of tasks can run at once. A real build has `m`
workers. The scheduler decides which worker runs which task and when.

### Model

- A task can start once all of its prerequisites have finished.
- A worker runs one task at a time and never interrupts it.
- All workers are identical.
- The goal is a small **makespan**: the time at which the last task finishes.

Finding the smallest possible makespan is NP-hard for two or more workers, so the scheduler
uses heuristics. All four strategies share one procedure and differ only in how they rank the
tasks that are ready.

### Event-driven list scheduling (`scheduleTasks`)

1. Count the unfinished prerequisites of every task. Tasks with none are ready at time 0.
2. While a worker is idle and a task is ready, give the highest-priority ready task to the
   lowest-numbered idle worker.
3. Jump to the next time a running task finishes. Free its worker, and lower the count of each
   of its dependents; a dependent that reaches zero becomes ready. Go to step 2.

Three priority queues (binary heaps, `priority-queue.ts`) hold the ready tasks (by priority),
the running tasks (by finish time) and the idle worker numbers. The simulation jumps from one
completion to the next, so its cost does not depend on how long the tasks are.

The scheduler is **work-conserving**: it never leaves a worker idle while a task is ready.

### Strategies

| Strategy                  | Ready task chosen first                                      |
| ------------------------- | ------------------------------------------------------------ |
| `sequential`              | Arrival order, on one worker. The baseline.                  |
| `fifo`                    | The one that became ready first                              |
| `critical-path-first`     | The one with the longest chain of work still depending on it |
| `longest-processing-time` | The one with the largest duration                            |

Ties are always broken by arrival order, so a schedule is fully deterministic.

`sequential` produces exactly Kahn's topological order, and its makespan is the sum of all
durations.

For `critical-path-first` the priority of a task is its _remaining path length_:

```
remaining(v) = duration(v) + max over dependents w of remaining(w)
```

computed once by dynamic programming in reverse topological order (`remainingPathLengths`). Its
maximum over all tasks is the critical path length.

### Worked example: why the strategy matters

Four tasks on two workers. `X` is short, but it unlocks the long task `Y`.

```
S1 (2)     S2 (2)     X (1) -> Y (10)
```

| Strategy                  | Worker 0              | Worker 1       | Makespan |
| ------------------------- | --------------------- | -------------- | -------- |
| `fifo`                    | S1 0-2, X 2-3, Y 3-13 | S2 0-2         | 13       |
| `longest-processing-time` | S1 0-2, X 2-3, Y 3-13 | S2 0-2         | 13       |
| `critical-path-first`     | X 0-1, Y 1-11         | S1 0-2, S2 2-4 | 11       |

FIFO takes tasks in arrival order. Longest-processing-time looks only at each task's own
duration, so it also starts `S1` and `S2` first. Critical-path-first sees that 11 units of work
hang on `X` and starts it immediately. 11 is optimal here: the chain `X -> Y` alone takes 11.

Longest-processing-time helps in the opposite situation, independent tasks of different sizes:
for durations 1, 1, 2 on two workers FIFO gives makespan 3 and longest-first gives 2.

### Quality guarantee

Let `W` be the total work and `C` the critical path length. No schedule can beat
`max(C, W / m)`. Because the scheduler is work-conserving, Graham's bound holds for every
strategy:

```
makespan <= W / m + (1 - 1/m) * C  <=  (2 - 1/m) * optimum
```

Reason: at any moment either all `m` workers are busy, or some worker is idle. Whenever a worker
is idle, every ready task is running, so the longest remaining chain is being worked on; the
total length of such moments is at most `C`. The busy-everywhere moments total at most
`(W - C) / m`. The tests check both bounds for every strategy on random graphs.

### Edge cases

- Empty graph: no tasks, makespan 0.
- Zero-duration tasks finish at the moment they start and release their dependents at that
  same moment.
- More workers than tasks: allowed; the extra workers stay idle.
- Cyclic graph: `CYCLE_DETECTED`, with the blocked tasks listed.
- Worker count that is not an integer of at least 1: `INVALID_ARGUMENT`.

### Checking a schedule (`findScheduleViolations`)

A separate function checks any schedule against the rules of the model without knowing how it
was produced: every task exactly once, valid worker numbers, consistent times, no task before
its prerequisites finish, no overlap on a worker, correct makespan. The tests run it on every
schedule they generate.

### Measuring a schedule (`simulateSchedule`)

`simulateSchedule` runs the scheduler and reports how good the result is.

| Metric                           | Definition                                                           |
| -------------------------------- | -------------------------------------------------------------------- |
| `makespan`                       | Latest finish time                                                   |
| `totalWork` (W)                  | Sum of all durations: the makespan on one worker                     |
| `criticalPathLength` (C)         | Longest chain of dependent work: the makespan with unlimited workers |
| `lowerBound`                     | `max(C, W / m)`                                                      |
| `gapToLowerBound`                | `(makespan - lowerBound) / lowerBound`                               |
| `speedup`                        | `W / makespan`                                                       |
| `utilization`                    | `W / (m * makespan)`: share of worker time spent working             |
| `totalIdleTime`                  | `m * makespan - W`                                                   |
| `averageWaitTime`, `maxWaitTime` | Time tasks spent ready but not started                               |
| `peakParallelism`                | Most tasks running at one moment                                     |

Why the lower bound holds: the tasks on the critical path must run one after another, so no
schedule finishes before `C`; and `m` workers can complete at most `m` units of work per unit of
time, so no schedule finishes before `W / m`.

A gap of 0 proves the schedule is optimal. A positive gap proves nothing by itself: the bound
is not always reachable.

Peak parallelism uses a sweep line over start (+1) and finish (-1) events sorted by time. A
finish is counted before a start at the same instant, because a worker can begin its next task
at the moment the previous one ends.

`compareStrategies` runs several strategies with the same worker count and names the one with
the smallest makespan. `workerScaling` runs one strategy for 1, 2, ..., k workers. The makespan
can never fall below `C`, so the curve flattens; that point is the number of workers worth
paying for. The curve is not guaranteed to fall steadily: list scheduling has known anomalies
in which an extra worker makes the schedule slightly longer.

## 9. Incremental rebuild analysis

Source: `packages/algorithms/src/incremental/incremental-rebuild.ts`.

When a few modules change, rebuilding everything wastes time. The question is: exactly which
tasks must run again?

### What a change invalidates (`impactAnalysis`)

An edge `A -> B` means B depends on A. If A changes, B's result is out of date, and so is
everything that depends on B. So the affected set is the changed nodes plus everything
reachable from them.

Method: **multi-source breadth-first search**. All changed nodes are put in the queue at
distance 0, and the search then runs as an ordinary BFS. Each node is visited once, however
many changed nodes can reach it, and the recorded distance is to the nearest changed node.
This is one O(V + E) pass, instead of one search per changed node.

Why everything else can be reused: a node that is not reached has no path from any changed
node. None of its prerequisites, direct or indirect, changed, so its previous result is still
correct.

Example (specification graph), `AUTH` changed:

```
DB -> AUTH -> DASH          affected:   AUTH (changed), DASH (downstream)
DB -> ANALYTICS -> REPORT   unaffected: DB, ANALYTICS, REPORT
```

### Scheduling the rebuild (`incrementalRebuild`)

The rebuild is scheduled on the **induced subgraph**: the affected nodes and the edges between
them. Leaving out the other nodes is correct because of how the affected set is built. Take
any affected node and one of its prerequisites:

- if the prerequisite is affected, it is in the subgraph and so is the edge, so the order is
  respected;
- if the prerequisite is unaffected, it is already built and available from time 0, so it
  constrains nothing.

The function then simulates both the full build and the rebuild with the same workers and
strategy, and reports the tasks skipped, the work saved and the time saved.

For the example on 2 workers: the full build takes 23; rebuilding `AUTH` (8) then `DASH` (10)
takes 18. Three tasks and 23 units of work are skipped, and the build finishes 5 units sooner.

Work saved is exact. Time saved is measured, not guaranteed: on one worker it equals the work
saved, but with several workers a heuristic scheduler can in rare cases produce a longer
schedule for fewer tasks (Graham's anomalies), so the figure is reported as it comes out.

### Edge cases

- No changed nodes: nothing to rebuild; the whole build is saved.
- A changed root: everything downstream is affected, possibly the whole graph.
- A changed leaf: only that node.
- Unknown node id: `VERTEX_NOT_FOUND`.
- Cyclic graph: `impactAnalysis` still works (a cycle containing a changed node is affected as
  a whole). `incrementalRebuild` raises `CYCLE_DETECTED`, because a cyclic graph cannot be built
  and so has no previous results to reuse.

## 10. What-if analysis

Source: `packages/algorithms/src/scenario/what-if.ts`

**Question:** if the build ran with a different number of workers, a different strategy, or
different task durations, what exactly would change?

### Method (`whatIf`)

1. If the scenario changes durations, make a copy of the graph with those durations replaced
   (`withDurations`). The copy keeps the vertex and edge order of the original, so the scheduler
   breaks ties the same way in both graphs. The original graph is never modified.
2. Schedule the original graph with the baseline settings and the copy with the scenario
   settings, using the same scheduler as everywhere else (section 8).
3. Run critical path analysis on both graphs.
4. Compare: the difference of each headline metric, whether the critical path goes through
   different tasks, and, for every task, whether its duration, start, finish or worker differs.

Nothing is estimated or interpolated. Both sides are real schedules, so every reported difference
is exact for the model.

### An improvement can make things worse

List scheduling is greedy. Adding a worker or shortening a task changes which tasks are
competing for a worker at each moment, and a different greedy choice early on can lead to a
longer schedule overall. These are Graham's scheduling anomalies (1966). The analysis therefore
reports what does happen, and the interface says so when a change that reduces work lengthens
the makespan. The guarantee from section 8 still holds on both sides: each makespan is at most
`W/m + (1 - 1/m) * C` for its own graph and worker count.

### Edge cases

| Case                                    | Result                                                  |
| --------------------------------------- | ------------------------------------------------------- |
| Scenario identical to the baseline      | All differences zero, no task listed                    |
| A new duration equal to the current one | Not counted as a change                                 |
| Duration changed to 0                   | Allowed; the task still occupies its place in the order |
| Unknown task id                         | `VERTEX_NOT_FOUND`                                      |
| Negative or non-finite duration         | `INVALID_DURATION`                                      |
| Cyclic graph                            | `CYCLE_DETECTED`                                        |
| Empty graph                             | All zeros                                               |

## Result types for visualisation

`packages/shared/src/types/analysis.ts` defines the JSON shapes in which analysis results will
be sent to the frontend (`TraversalAnalysis`, `TopologicalSortAnalysis`, `CycleAnalysis`) and a
common `GraphHighlight { nodes, edges }` that tells the graph view what to emphasise. These are
types only; the API code that fills them is part of the API integration milestone.
