# Testing strategy

How GraphForge is tested, what each layer is for, and how to run it. All numbers on this page
were produced by running the commands shown; none are estimates.

## Layers

| Layer             | Tool            | Where                                  | Tests | What it proves                                                           |
| ----------------- | --------------- | -------------------------------------- | ----: | ------------------------------------------------------------------------ |
| Algorithms        | Vitest          | `packages/algorithms/src/**/*.test.ts` |   432 | Every algorithm returns the right answer, including on edge cases        |
| Shared schemas    | Vitest          | `packages/shared/src/**/*.test.ts`     |    33 | Request validation accepts and refuses exactly what the API documents    |
| Benchmarks        | Vitest          | `benchmarks/**/*.test.ts`              |    90 | Generators are reproducible; the runner, CSV and report are correct      |
| API (integration) | Vitest + PGlite | `apps/api/src/**/*.test.ts`            |   101 | Routes, SQL, transactions and error mapping, on a real PostgreSQL engine |
| Web (unit)        | Vitest          | `apps/web/tests/unit/*.test.ts`        |    27 | Formatting helpers and the graph-editing draft                           |
| End to end        | Playwright      | `apps/web/tests/e2e/*.spec.ts`         |    21 | The built app in a real browser against the real API                     |
| Load              | k6              | `load-tests/api.k6.js`                 |     - | The API stays correct and responsive with 20 concurrent users            |

`pnpm check` runs formatting, lint, type-checking and the first five layers (683 tests).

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

### Known limits, not fixed

- Import takes about 0.6 ms per node or edge (one transaction, 1,000 rows per statement). Larger
  statements were tried and made no difference.
- Analyses run on the server's only thread. A 6 s scaling request delays other requests for 6 s.
  Worker threads would remove this; it is out of scope for the project.
- Simulation responses contain every task of every schedule (8.5 MB at 25,000 nodes).
- The graph view does not draw graphs above 1,500 nodes unless asked.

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
| `algorithms` |     99.86% |   99.35% |      100% |   100% |
| `benchmarks` |     98.61% |   88.05% |      100% | 99.34% |
| `shared`     |     96.29% |     100% |       80% | 96.15% |
| `api`        |     96.12% |   94.06% |    92.79% | 96.41% |

These figures cover the source files the tests load. Process entry points that no test starts
(`server.ts`, `migrate.ts`, the database client set-up) are not counted.

The web app is not in this table: its pages are covered by the end-to-end tests, which do not
produce a coverage figure.

## What is not tested

- Browsers other than Chromium-based ones, and small screens.
- The production deployment (added with CI/CD).
- Database migrations from an older schema: tests always start from an empty database.
- Long-running behaviour (memory over hours of use).
