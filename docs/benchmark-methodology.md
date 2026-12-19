# Benchmark methodology

This document describes **how** GraphForge measures its algorithms. It contains no results.
Results are produced only by running the benchmark and are stored in
`benchmarks/results/`; nothing in that folder is written by hand.

Source: `benchmarks/` (`generators/`, `runners/`, `scripts/run-benchmarks.ts`).

## Running

```bash
pnpm benchmark                  # full run, writes benchmarks/results/benchmark-results.json
pnpm benchmark --quick          # small sizes, few runs, prints only: a smoke test
pnpm benchmark --help           # all options
pnpm benchmark:report           # rewrites docs/benchmark-results.md from the result file
```

| Option         | Default                                     | Meaning                       |
| -------------- | ------------------------------------------- | ----------------------------- |
| `--sizes`      | 100, 1000, 5000, 10000, 25000, 50000        | Node counts                   |
| `--shapes`     | all six                                     | Graph shapes (below)          |
| `--algorithms` | all                                         | Which measurements to take    |
| `--runs`       | 15                                          | Timed runs per measurement    |
| `--warmup`     | 5                                           | Untimed runs before measuring |
| `--seed`       | 42                                          | Seed for the graph generators |
| `--out`        | `benchmarks/results/benchmark-results.json` | Output file                   |

A full run takes several minutes. It also writes the same measurements as two CSV files next to
the JSON file (`-timings.csv` and `-scheduling.csv`).

The sizes 100 to 25,000 with about three edges per node are the dataset sizes of the project
specification (small, medium, large, very large, stress); 50,000 is added to extend the range.

## Input graphs

All graphs are generated from a seed with a small deterministic generator (mulberry32), so the
same command always measures the same graphs. Durations are integers from 1 to 20.

| Shape     | Structure                                                   | Edges            | What it stresses                                |
| --------- | ----------------------------------------------------------- | ---------------- | ----------------------------------------------- |
| `random`  | Edges from any earlier node to any later node               | 3 per node       | General case                                    |
| `layered` | Tiers of 50; each node depends on 3 nodes of the tier below | about 3 per node | The typical shape of a real build               |
| `chain`   | One line                                                    | n - 1            | Maximum depth, no parallelism                   |
| `fanout`  | One root that every other node depends on                   | n - 1            | Depth 1, maximum width, one huge adjacency list |
| `tree`    | Each node depends on one random earlier node                | n - 1            | Sparse, logarithmic depth                       |
| `cyclic`  | `random` plus three planted cycles (3, 4 and 5 nodes)       | about 3 per node | Behaviour when cycles exist                     |

Acyclic shapes are acyclic by construction (edges only go from a lower to a higher index), and
the tests confirm it with the topological sort.

## What is measured

| Id                                    | Call                                             | Claimed complexity |
| ------------------------------------- | ------------------------------------------------ | ------------------ |
| `build-graph`                         | Validate a document and build the adjacency list | O(V + E)           |
| `bfs`, `dfs`                          | Full sweep of the graph                          | O(V + E)           |
| `topological-kahn`, `topological-dfs` | Topological sort                                 | O(V + E)           |
| `cycle-detection`                     | Three-state DFS                                  | O(V + E)           |
| `tarjan-scc`                          | Strongly connected components                    | O(V + E)           |
| `critical-path`                       | Forward and backward pass                        | O(V + E)           |
| `dependency-depth`                    | Depth of every task                              | O(V + E)           |
| `schedule-*` (three strategies)       | Schedule on 8 workers                            | O(V log V + E)     |
| `incremental-rebuild`                 | First node changed, 8 workers                    | O(V log V + E)     |

The claimed complexity is copied into every result row, so a result file can be read without
this document.

Algorithms that require an acyclic graph are not run on the `cyclic` shape. Each such
combination is listed under `skipped` in the result file, with the reason.

## How a measurement is taken

For each shape and size, the graph is generated and built **once, outside the timed region**
(the `build-graph` measurement times exactly that step instead). Then, for each algorithm:

1. **Warm-up**: the call is made several times without timing, so the JavaScript engine has
   compiled it before measurement starts.
2. **Timed runs**: each run is timed individually with `performance.now()`.
3. **Verification**: the result of the last timed run is checked (for example: every node was
   visited, the schedule contains every task, a cycle was reported exactly when the graph has
   one). If the check fails, the whole run stops with an error and no file is written. A wrong
   answer must not become a published number.

Reported per measurement: number of runs, **median**, minimum, mean, maximum and sample standard
deviation, all in milliseconds, and the median divided by nodes + edges in nanoseconds.

The median is the headline figure because it is not moved by an occasional slow run. Minimum,
maximum and deviation are kept so that noisy measurements are visible rather than hidden.

## Memory

JavaScript gives no reliable way to read the peak memory of one function call, so it is not
reported. What is measured is the **size of each algorithm's result**: force a garbage
collection, read the heap size, run the algorithm and keep its result, collect again, and read
the heap size again. Temporary allocations have been collected by then, so the difference is the
memory the result occupies. This needs Node's `--expose-gc` flag, which `pnpm benchmark` sets;
without it the column is empty. Values of a few kilobytes are below the precision of the method.

## Scheduling comparison

For every acyclic graph the four scheduling strategies are also compared on 8 workers:
makespan, speed-up, utilisation, idle time and distance from the lower bound. These are exact
outputs of the scheduler, not timings, so they do not vary between runs or machines.

## What a result file contains

- `environment`: Node.js version, operating system, CPU model, logical cores, memory. The host
  name and user name are deliberately not recorded.
- `settings`: shapes, sizes, run counts, seed, worker count.
- `rows`: one timing per (algorithm, shape, size).
- `scheduling`: one entry per (strategy, shape, size) for the acyclic shapes.
- `skipped`: combinations that were not run, and why.
- `generatedAt`, `totalSeconds`.

## Limits of these measurements

These points must accompany any figure quoted from a result file.

- **One machine.** Absolute times depend on the hardware and on what else it was doing. Only
  compare numbers from the same run.
- **Garbage collection is not controlled.** A collection during a timed run makes that run
  slower. This is the main source of the gap between minimum and maximum.
- **Wall-clock time, not operation counts.** The measurements can support or contradict a
  claimed growth rate; they cannot prove it. The proofs are in `complexity-analysis.md`.
- **Peak memory is not measured**, only the size of each result (see Memory above).
- **Early exit on cyclic graphs.** `topological-dfs` and `cycle-detection` stop as soon as they
  find a cycle, and the planted cycles start at the first node. On the `cyclic` shape these two
  therefore do only their per-node set-up and take a small fraction of the time of the other
  algorithms. Those rows show the best case and must not be used to argue about complexity.
  `topological-kahn`, `bfs`, `dfs` and `tarjan-scc` always process the whole graph.
- **Memory hierarchy.** The complexity analysis counts operations. The time of one operation is
  not constant in practice: once a graph no longer fits in the processor's caches, each access
  is slower, so wall-clock time can grow faster than the operation count. This is the expected
  reason when time per node-or-edge rises with size; it is an explanation, not something these
  benchmarks measure.
- **`incremental-rebuild` uses one fixed change** (the first node, which is a root). It is one
  scenario, not an average over possible changes.
- **Small sizes are noisy.** Below roughly a millisecond, timer resolution and engine effects
  are a large share of the figure.
