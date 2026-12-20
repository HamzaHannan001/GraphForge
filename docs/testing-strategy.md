# Testing strategy

How GraphForge is tested, what each layer is for, and how to run it. All numbers on this page
were produced by running the commands shown; none are estimates.

## Layers

| Layer             | Tool            | Where                                  | Tests | What it proves                                                              |
| ----------------- | --------------- | -------------------------------------- | ----: | --------------------------------------------------------------------------- |
| Algorithms        | Vitest          | `packages/algorithms/src/**/*.test.ts` |   459 | Every algorithm returns the right answer, including on edge cases           |
| Shared schemas    | Vitest          | `packages/shared/src/**/*.test.ts`     |    40 | Request validation accepts and refuses exactly what the API documents       |
| Benchmarks        | Vitest          | `benchmarks/**/*.test.ts`              |    90 | Generators are reproducible; the runner, CSV and report are correct         |
| API (integration) | Vitest + PGlite | `apps/api/src/**/*.test.ts`            |   134 | Routes, SQL, transactions, error mapping and the worker pool, on PostgreSQL |
| Web (unit)        | Vitest          | `apps/web/tests/unit/*.test.ts`        |    32 | Formatting helpers, the graph-editing draft and the layered layout          |
| End to end        | Playwright      | `apps/web/tests/e2e/*.spec.ts`         |    30 | The built app in a real browser against the real API                        |
| Load              | k6              | `load-tests/api.k6.js`                 |     - | The API stays correct and responsive with 20 concurrent users               |

`pnpm check` runs formatting, lint, type-checking and the first five layers (755 tests).

## Commands

| Command                       | What it does                                                          |
| ----------------------------- | --------------------------------------------------------------------- |
| `pnpm test`                   | All Vitest suites                                                     |
| `pnpm test:coverage`          | The same with a coverage report per package                           |
| `pnpm test:e2e`               | Builds the web app, starts both servers, runs Playwright              |
| `k6 run load-tests/api.k6.js` | Load test; needs a running API (`-e API_BASE=...` to point elsewhere) |
| `pnpm check`                  | Format check, lint, type-check, tests                                 |

The end-to-end suite needs no database and no Docker: `apps/api/src/e2e-server.ts` runs the real
API on PGlite, PostgreSQL compiled to WebAssembly, in memory. On Windows it drives the installed
Microsoft Edge; elsewhere run `pnpm --filter @graphforge/web exec playwright install chromium`
once.

## Required cases (specification, Part 14)

`packages/algorithms/src/requirements.test.ts` has one section per required case, each run against
every algorithm it applies to:

| #   | Case                         | Expected behaviour                                                          |
| --- | ---------------------------- | --------------------------------------------------------------------------- |
| 1   | Empty graph                  | Valid; empty order; duration 0; empty schedule                              |
| 2   | Single node                  | Its own critical path; makespan equals its duration                         |
| 3   | Disconnected graph           | All components processed; critical path is the longest component chain      |
| 4   | Linear chain                 | One order; makespan equals total work whatever the worker count             |
| 5   | Independent tasks            | Makespan with enough workers is the longest task                            |
| 6   | Complex DAG                  | Critical path equals a hand-computed example (duration 12, path A, D, F, G) |
| 7   | Circular dependency          | Reported with the cycle path; ordering and scheduling refuse with a reason  |
| 8   | Multiple circular components | Each strongly connected component reported separately                       |
| 9   | Invalid node reference       | Validation issue naming the edge and the missing node                       |
| 10  | Duplicate node id            | Validation issue naming the node                                            |
| 11  | Duplicate edge               | Validation issue naming the edge                                            |
| 12  | Very large graph             | See "Large graphs" below                                                    |

### Scheduling rules

Every schedule produced in the tests is checked by `findScheduleViolations`
(`packages/algorithms/src/scheduling/verify.ts`), which is written independently of the schedulers
and has its own test file with one test per rule:

- no task starts before all of its dependencies have finished;
- no worker runs two tasks at once;
- every task is scheduled exactly once, with its own duration;
- the makespan equals the latest finish time;
- worker ids are within the requested count.

The requirements tests repeat these checks with separate, simpler code on seeded random graphs, and
also check Graham's bound for list scheduling: `makespan <= (2 - 1/m) x lower bound`.

## Large graphs

`packages/algorithms/src/stress.test.ts` runs in memory:

- 25,000 nodes and 75,000 edges through every algorithm, with results cross-checked
  (the topological order respects every edge; every schedule passes the verifier);
- a 200,000-node chain and a 200,000-node ring, to prove no algorithm recurses (a recursive DFS
  overflows the stack at this depth);
- a 100,000-leaf fan-out and 100,000 independent tasks.

### Through the running API

Measured once on the development machine (Intel i5-8250U, Node 22.14, PostgreSQL 16 in Docker), with
a random DAG of 25,000 nodes and 74,994 edges (3.1 MB of JSON). Times include HTTP, loading the
graph from the database and serialising the response.

| Request                          |   Time | Response |
| -------------------------------- | -----: | -------: |
| Import                           | 14.6 s |        - |
| Export (identical to the import) |  0.5 s |   3.1 MB |
| Validate                         |  0.7 s |        - |
| BFS                              |  0.6 s |   2.7 MB |
| Topological sort                 |  0.6 s |   0.2 MB |
| Cycles                           |  0.7 s |   0.3 MB |
| Critical path                    |  0.6 s |   3.5 MB |
| Simulate, 4 strategies           |  1.5 s |   8.5 MB |
| Scaling, 3 strategies x 16       |  6.5 s |        - |
| Incremental rebuild              |  0.8 s |   0.2 MB |
| What-if                          |  1.2 s |   4.3 MB |
| Benchmark, 1 run                 |  2.1 s |        - |

A 50,000-node graph gave the same results at roughly twice the time, and an 80,000-node graph
(10.0 MB, just under the body limit) was imported in 47 s. These are single measurements on a
laptop that was doing other work; treat them as orders of magnitude.

### Issues this found, and what was done

1. **Benchmarking a large graph froze the server.** With the default settings a 50,000-node graph
   kept the single-threaded API busy for 51 s; a health check sent meanwhile waited behind it.
   Fixed: a request may ask for at most `400,000 / (nodes + edges)` runs in total, otherwise
   `422 BENCHMARK_TOO_LARGE` with the allowed number. The page offers only allowed choices.
2. **The Optimization Lab recomputed the scaling chart on every change of the worker count** -
   48 extra schedules, 9.3 s instead of 1.6 s on the 25,000-node graph. Fixed: the chart has its own
   endpoint (`POST /api/graphs/:id/scaling`) and is requested once per page.
3. **A very long node id caused `500`.** Ids are in a unique database index, which cannot hold
   arbitrarily long values. Fixed: ids are limited to 200 characters (`400 VALIDATION_ERROR`).

### Limits found here, fixed later

- **Slow import** (about 15 s for 25,000 nodes + 75,000 edges). `EXPLAIN ANALYZE` showed 16 of
  the 20 s of the edge insert were foreign-key trigger calls, one per row. The per-row keys on
  nodes and edges were removed and their guarantees moved into the import and the delete (see
  `docs/architecture.md`, section 5). Measured against the Docker PostgreSQL: store 21.6 s ->
  3.4 s, full HTTP import 4.5 s, project delete 7.6 s -> 0.2 s.
- **Analyses blocked the server.** They now run on a worker-thread pool; during a 7.5 s scaling
  analysis 104 health checks were answered, the slowest in 0.48 s.
- **8.5 MB simulation responses.** Responses are compressed (about 90% smaller).

Still true: the graph view does not draw graphs above 1,500 nodes unless asked.

## End-to-end tests

Each test fails if the browser logs an error or warning, or a script throws. Test data is created
through the API; what is checked is what the user sees.

| File                          | Covers                                                                                                                                                                 |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `01-projects.spec.ts`         | Empty state, creating a project, refused imports with their messages, import, unknown addresses                                                                        |
| `02-graph-workspace.spec.ts`  | The graph is drawn (sized, on screen), each analysis and its highlight, editing into a new version with the old one unchanged, cyclic graphs, node ids containing HTML |
| `03-optimization-lab.spec.ts` | Strategy comparison by worker count, input validation, charts painted, scaling requested once, incremental rebuild, cyclic graphs                                      |
| `04-what-if.spec.ts`          | Duration and strategy scenarios with exact figures, critical-path change, stored graph unchanged                                                                       |
| `05-benchmarks.spec.ts`       | The page shows the published report figure for figure, CSV download, per-graph timing, the size limit                                                                  |
| `06-demonstration.spec.ts`    | The twenty steps of the demonstration on the 41-module graph, with the figures of the user guide; also takes the README screenshots                                    |

Charts are drawn on a canvas, so the tests count painted pixels to prove a chart is not blank and
read the accompanying tables for the values. The graph is checked through the Cytoscape instance
(node count, positions, highlight classes).

## Load test

`load-tests/api.k6.js` ramps to 20 virtual users for 30 s. Each iteration calls nine endpoints on a
5-node and a 1,000-node graph and checks the answers (critical path 23 and 50, and so on), including
one deliberate `404`. Thresholds: under 1% failed requests, over 99% of checks passing, 95th
percentile under 500 ms (small graph) and 2 s (1,000-node graph).

Result of one run with k6 0.57.0 against the API and PostgreSQL on the development machine:

| Metric                            | Result             |
| --------------------------------- | ------------------ |
| Requests                          | 4,521 (147 per s)  |
| Failed requests                   | 0                  |
| Checks passed                     | 4,518 of 4,518     |
| Duration, median / 95th / max     | 118 / 202 / 524 ms |
| 95th percentile, small graph      | 190 ms             |
| 95th percentile, 1,000-node graph | 216 ms             |

k6 ran on the same machine as the server, so they shared its four cores.

## Coverage

From `pnpm test:coverage` (statements / branches / functions / lines):

| Package      | Statements | Branches | Functions |  Lines |
| ------------ | ---------: | -------: | --------: | -----: |
| `algorithms` |     99.86% |   99.42% |      100% |   100% |
| `benchmarks` |     98.61% |   88.34% |      100% | 99.34% |
| `shared`     |     97.87% |     100% |     87.5% | 97.67% |
| `api`        |     95.69% |   93.28% |     92.3% | 95.95% |

These figures cover the source files the tests load. Process entry points that no test starts
(`server.ts`, `migrate.ts`, the database client set-up) are not counted.

The web app is not in this table: its pages are covered by the end-to-end tests, which do not
produce a coverage figure.

## Code review and regression tests

After the suites above were complete, the code was read again by two independent reviewers (one
for the algorithm packages, one for the API and the web app) looking only for inputs that give a
wrong result. Every defect they reported was first reproduced by a failing test and then fixed;
the tests are in `packages/algorithms/src/regressions.test.ts`,
`apps/api/src/modules/limits.integration.test.ts` and the browser suite.

| Defect                                                                                                                                                                           | Fix                                                                                      |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Critical path: at durations around 1e9, tasks with a slack of 1 were reported as critical                                                                                        | Whole-number durations are compared exactly                                              |
| Rounding (0.1 + 0.2 + 0.3 against 0.3 + 0.2 + 0.1) gave utilisation above 1, negative idle time, a lower bound above the makespan, a wrong "best" strategy and savings of -1e-16 | Limits that hold on paper are enforced; differences that are only rounding count as none |
| The schedule verifier accepted any schedule whose makespan was Infinity or NaN                                                                                                   | Non-finite numbers are violations                                                        |
| Text PostgreSQL cannot store (NUL, half of an emoji) and durations above 1e9 caused 500 or Infinity                                                                              | Refused with 400                                                                         |
| Losing an idle database connection ended the API process                                                                                                                         | The pool's error event is handled                                                        |
| A slow answer could replace a newer result on the graph, Optimization Lab and what-if pages                                                                                      | Only the latest request may show its result                                              |
| A cleared duration field was saved as 0                                                                                                                                          | Refused with a message                                                                   |
| Timeline labels showed the id "007" as 7 and, beside it, "build" as NaN                                                                                                          | Labels are read from the task, not from the chart's copy                                 |
| Leaving a graph with unsaved edits for another version of it gave no warning                                                                                                     | The prompt also covers moving between versions                                           |

Areas the reviewers checked and found sound include the traversals, Tarjan's algorithm, the
priority queue, zero-duration tasks, concurrent imports (the project row is locked), request
validation on every route, error responses (no internals leaked) and HTML escaping.

## Optimizations

Each change was kept only if a measurement showed a gain. The development machine's load varied by
half between runs, so old and new code were run alternately inside one process on a 25,000-node,
75,000-edge graph, which exposes both to the same conditions.

| Change                                                                                                              | Result                                                                                              | Decision |
| ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | -------- |
| Worker scaling: topological sort, priorities and prerequisite counts computed once instead of once per worker count | Median 6.7 s to 3.9 s (critical path first), 5.3 s to 3.3 s (FIFO) for 16 counts; identical results | Kept     |
| Import: one statement per table, rows passed as a single JSON parameter                                             | About 46 s to 33 s on a loaded machine, back to back                                                | Kept     |
| Dashboard: statistics cached per graph version (versions never change)                                              | A repeated request loads and analyses no graph                                                      | Kept     |
| Simulation metrics: critical path length from the schedule's own order                                              | One topological sort less per simulation                                                            | Kept     |
| Iterating neighbours without copying them into an array                                                             | 4% to 8% on a pure edge pass, within noise                                                          | Reverted |
| Larger INSERT batches                                                                                               | No difference                                                                                       | Reverted |

## What is not tested

- Browsers other than Chromium-based ones, and small screens.
- The production deployment: the app has not been deployed.
- The CI workflow itself has not run yet; it runs on the first push.
- Database migrations from an older schema: tests always start from an empty database.
- Long-running behaviour (memory over hours of use).
