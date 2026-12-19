# Benchmark results

> **Generated file.** Written by `pnpm benchmark:report` from
> `benchmarks/results/benchmark-results.json`. Do not edit it by hand: run `pnpm benchmark`
> and then `pnpm benchmark:report` instead. How the numbers are measured, and the limits that
> apply to them, are described in `benchmark-methodology.md`.

## Run

|  | Value |
| --- | ---: |
| Measured | 2026-12-19T09:02:34.666Z |
| Processor | Intel(R) Core(TM) i5-8250U CPU @ 1.60GHz (8 logical cores) |
| Memory | 15.9 GB |
| System | win32 10.0.26200 x64 |
| Node.js | v22.14.0 |
| Timed runs per measurement | 15 (after 5 warm-up runs) |
| Generator seed | 42 |
| Workers (scheduling cases) | 8 |
| Measurements | 432 |
| Duration of the run | 506.64 s |

## How to read the tables

- Cells are the **median** running time in milliseconds.
- **Growth** compares the largest graph with the 1,000-node graph: time per
  node-or-edge at the largest size divided by time per node-or-edge at the smaller one.
  `1.00x` means the time grew exactly in proportion to the graph. A larger value means it grew
  faster. An `O(V log V + E)` algorithm is expected to be somewhat above 1.
- Growth above 1 for an `O(V + E)` algorithm does not contradict the analysis, which counts
  operations. Wall-clock time per operation rises once the graph no longer fits in the
  processor's caches, and garbage collection runs more often. These measurements cannot
  separate those effects from the algorithm.
- A measurement is **noisy** when its standard deviation is more than 20% of its median.
  In this run 197 of 432 measurements are noisy; they are marked with `~`.
  Treat small differences between noisy cells as no difference.

## Shape: random

Edges: 300 at 100 nodes, 3,000 at 1,000 nodes, 15,000 at 5,000 nodes, 30,000 at 10,000 nodes, 75,000 at 25,000 nodes, 150,000 at 50,000 nodes.

| Algorithm | Claimed | 100 | 1,000 | 5,000 | 10,000 | 25,000 | 50,000 | Growth |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `build-graph` | O(V + E) | ~0.219 | ~1.373 | ~6.923 | 19.350 | ~57.111 | 152.256 | 2.22x |
| `bfs` | O(V + E) | ~0.089 | ~0.492 | 2.503 | 10.125 | 27.394 | 134.201 | 5.45x |
| `dfs` | O(V + E) | 0.096 | ~0.660 | 2.819 | 7.465 | 26.667 | ~98.907 | 3.00x |
| `topological-kahn` | O(V + E) | ~0.137 | ~1.128 | 4.089 | 12.688 | 33.855 | 111.826 | 1.98x |
| `topological-dfs` | O(V + E) | ~0.096 | 0.374 | 2.329 | 5.911 | 21.391 | ~94.316 | 5.04x |
| `cycle-detection` | O(V + E) | 0.090 | 0.658 | ~2.649 | 5.754 | 22.935 | 77.050 | 2.34x |
| `tarjan-scc` | O(V + E) | 0.168 | ~0.851 | ~7.894 | 15.127 | 49.458 | 150.965 | 3.55x |
| `critical-path` | O(V + E) | ~0.367 | ~1.790 | ~14.624 | 36.434 | 116.488 | 414.916 | 4.63x |
| `dependency-depth` | O(V + E) | ~0.309 | ~0.997 | 6.635 | 16.724 | 54.040 | 188.582 | 3.78x |
| `schedule-fifo` | O(V log V + E) | ~0.426 | ~2.288 | 16.657 | 32.775 | 115.487 | 434.123 | 3.79x |
| `schedule-critical-path-first` | O(V log V + E) | ~0.727 | ~2.560 | 16.686 | ~54.320 | 147.687 | 515.282 | 4.03x |
| `schedule-longest-processing-time` | O(V log V + E) | 0.611 | ~2.678 | ~22.276 | 33.163 | ~105.679 | 386.893 | 2.89x |
| `incremental-rebuild` | O(V log V + E) | ~0.623 | ~5.243 | ~33.677 | 73.111 | 234.122 | 681.244 | 2.60x |

## Shape: layered

Edges: 150 at 100 nodes, 2,850 at 1,000 nodes, 14,850 at 5,000 nodes, 29,850 at 10,000 nodes, 74,850 at 25,000 nodes, 149,850 at 50,000 nodes.

| Algorithm | Claimed | 100 | 1,000 | 5,000 | 10,000 | 25,000 | 50,000 | Growth |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `build-graph` | O(V + E) | ~0.077 | ~1.006 | 5.902 | 13.714 | ~51.717 | 117.186 | 2.24x |
| `bfs` | O(V + E) | ~0.142 | ~0.374 | 1.972 | 4.303 | 16.627 | 42.470 | 2.19x |
| `dfs` | O(V + E) | ~0.082 | 0.303 | 1.676 | 5.134 | 14.860 | 29.598 | 1.88x |
| `topological-kahn` | O(V + E) | 0.172 | ~0.825 | ~3.131 | 8.609 | 23.839 | 48.916 | 1.14x |
| `topological-dfs` | O(V + E) | 0.040 | 0.284 | 2.214 | 4.168 | 13.866 | 25.740 | 1.74x |
| `cycle-detection` | O(V + E) | 0.037 | 0.284 | 1.606 | ~4.498 | 12.924 | 28.483 | 1.93x |
| `tarjan-scc` | O(V + E) | ~0.062 | 0.688 | ~5.251 | 13.089 | ~40.334 | ~88.387 | 2.48x |
| `critical-path` | O(V + E) | 0.304 | 1.399 | 9.350 | 25.067 | 78.084 | 255.066 | 3.51x |
| `dependency-depth` | O(V + E) | ~0.057 | ~0.823 | 4.564 | 14.970 | 36.537 | 82.000 | 1.92x |
| `schedule-fifo` | O(V log V + E) | ~0.369 | ~3.396 | 10.500 | 30.773 | 75.018 | 177.449 | 1.01x |
| `schedule-critical-path-first` | O(V log V + E) | 0.261 | ~2.760 | 12.543 | 33.617 | 81.516 | 238.591 | 1.67x |
| `schedule-longest-processing-time` | O(V log V + E) | 0.488 | ~1.791 | 11.002 | 27.413 | ~66.050 | 168.274 | 1.81x |
| `incremental-rebuild` | O(V log V + E) | ~0.374 | 6.957 | 46.763 | 133.387 | 370.584 | 926.917 | 2.57x |

## Shape: chain

Edges: 99 at 100 nodes, 999 at 1,000 nodes, 4,999 at 5,000 nodes, 9,999 at 10,000 nodes, 24,999 at 25,000 nodes, 49,999 at 50,000 nodes.

| Algorithm | Claimed | 100 | 1,000 | 5,000 | 10,000 | 25,000 | 50,000 | Growth |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `build-graph` | O(V + E) | 0.102 | 0.772 | ~3.110 | ~7.893 | ~26.931 | 69.420 | 1.80x |
| `bfs` | O(V + E) | ~0.111 | ~0.500 | ~1.560 | ~3.514 | 14.040 | 37.519 | 1.50x |
| `dfs` | O(V + E) | 0.032 | 0.311 | ~1.584 | ~2.646 | 11.094 | ~28.843 | 1.85x |
| `topological-kahn` | O(V + E) | ~0.069 | ~0.792 | ~2.014 | 3.646 | 15.502 | 35.004 | 0.88x |
| `topological-dfs` | O(V + E) | 0.033 | 0.203 | ~1.336 | ~3.143 | 12.720 | 48.178 | 4.76x |
| `cycle-detection` | O(V + E) | 0.032 | 0.196 | ~1.277 | 2.771 | ~13.169 | 38.327 | 3.91x |
| `tarjan-scc` | O(V + E) | ~0.054 | ~0.542 | 4.306 | 8.995 | ~42.513 | ~132.669 | 4.89x |
| `critical-path` | O(V + E) | ~0.209 | ~1.422 | 7.516 | 19.699 | ~72.418 | 190.121 | 2.67x |
| `dependency-depth` | O(V + E) | 0.072 | ~0.981 | ~3.104 | ~7.505 | ~32.409 | ~75.695 | 1.54x |
| `schedule-fifo` | O(V log V + E) | ~0.487 | ~1.691 | ~6.698 | 13.660 | 50.437 | ~187.459 | 2.22x |
| `schedule-critical-path-first` | O(V log V + E) | ~0.285 | ~1.935 | 7.336 | ~18.413 | ~66.171 | ~263.569 | 2.72x |
| `schedule-longest-processing-time` | O(V log V + E) | 0.163 | ~1.944 | ~5.781 | 15.054 | 51.864 | ~255.875 | 2.63x |
| `incremental-rebuild` | O(V log V + E) | ~0.766 | ~4.086 | 28.742 | 64.014 | 209.826 | 1194.339 | 5.84x |

## Shape: fanout

Edges: 99 at 100 nodes, 999 at 1,000 nodes, 4,999 at 5,000 nodes, 9,999 at 10,000 nodes, 24,999 at 25,000 nodes, 49,999 at 50,000 nodes.

| Algorithm | Claimed | 100 | 1,000 | 5,000 | 10,000 | 25,000 | 50,000 | Growth |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `build-graph` | O(V + E) | ~0.140 | 1.015 | ~6.597 | ~16.008 | 47.089 | ~69.711 | 1.37x |
| `bfs` | O(V + E) | ~0.159 | ~0.786 | ~4.089 | ~8.026 | ~29.027 | 32.344 | 0.82x |
| `dfs` | O(V + E) | 0.036 | 0.362 | ~3.823 | ~5.199 | ~15.962 | 28.377 | 1.57x |
| `topological-kahn` | O(V + E) | ~0.279 | ~1.582 | 4.986 | ~6.889 | 31.163 | 39.928 | 0.50x |
| `topological-dfs` | O(V + E) | 0.038 | 0.361 | 3.556 | 7.787 | ~23.247 | 28.382 | 1.57x |
| `cycle-detection` | O(V + E) | ~0.037 | 0.346 | 2.877 | 8.118 | 19.701 | 26.374 | 1.52x |
| `tarjan-scc` | O(V + E) | ~0.106 | 1.046 | 7.115 | ~18.438 | 50.950 | ~69.969 | 1.34x |
| `critical-path` | O(V + E) | 0.175 | ~1.882 | 17.153 | 41.242 | ~79.093 | 295.934 | 3.14x |
| `dependency-depth` | O(V + E) | 0.227 | ~1.858 | 6.854 | ~11.159 | 26.314 | ~113.711 | 1.22x |
| `schedule-fifo` | O(V log V + E) | ~0.489 | ~5.134 | 17.155 | ~42.753 | ~78.974 | 270.492 | 1.05x |
| `schedule-critical-path-first` | O(V log V + E) | 0.571 | ~5.075 | ~26.066 | 59.456 | 130.036 | ~317.387 | 1.25x |
| `schedule-longest-processing-time` | O(V log V + E) | ~0.631 | ~5.882 | 16.507 | ~42.440 | ~116.010 | 199.611 | 0.68x |
| `incremental-rebuild` | O(V log V + E) | ~1.239 | 11.292 | 85.100 | 168.999 | 333.904 | 841.874 | 1.49x |

## Shape: tree

Edges: 99 at 100 nodes, 999 at 1,000 nodes, 4,999 at 5,000 nodes, 9,999 at 10,000 nodes, 24,999 at 25,000 nodes, 49,999 at 50,000 nodes.

| Algorithm | Claimed | 100 | 1,000 | 5,000 | 10,000 | 25,000 | 50,000 | Growth |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `build-graph` | O(V + E) | 0.107 | ~1.141 | ~12.799 | 18.484 | ~57.778 | ~139.515 | 2.44x |
| `bfs` | O(V + E) | ~0.133 | ~0.570 | ~7.753 | ~17.345 | ~24.630 | 58.168 | 2.04x |
| `dfs` | O(V + E) | 0.031 | ~0.360 | ~4.287 | 8.428 | ~16.663 | ~42.574 | 2.36x |
| `topological-kahn` | O(V + E) | ~0.205 | ~1.041 | ~6.715 | 8.358 | 26.601 | 65.145 | 1.25x |
| `topological-dfs` | O(V + E) | ~0.032 | 0.336 | 4.295 | 11.199 | 23.486 | ~46.677 | 2.78x |
| `cycle-detection` | O(V + E) | ~0.032 | ~0.263 | ~3.778 | 9.541 | 19.802 | 41.182 | 3.13x |
| `tarjan-scc` | O(V + E) | ~0.088 | 1.039 | ~10.057 | ~19.430 | ~49.176 | ~106.292 | 2.05x |
| `critical-path` | O(V + E) | 0.254 | ~1.997 | ~23.053 | 43.206 | ~100.734 | 265.226 | 2.65x |
| `dependency-depth` | O(V + E) | ~0.043 | ~1.274 | ~14.051 | ~14.530 | ~44.512 | 115.237 | 1.81x |
| `schedule-fifo` | O(V log V + E) | ~0.656 | ~3.770 | 27.618 | 40.982 | 103.447 | 246.115 | 1.30x |
| `schedule-critical-path-first` | O(V log V + E) | ~0.467 | ~2.966 | ~41.665 | 58.172 | 171.215 | 266.825 | 1.80x |
| `schedule-longest-processing-time` | O(V log V + E) | ~0.242 | ~6.195 | 23.313 | 45.629 | ~115.223 | 195.417 | 0.63x |
| `incremental-rebuild` | O(V log V + E) | ~1.682 | ~11.040 | ~106.377 | 201.421 | ~608.584 | 1159.971 | 2.10x |

## Shape: cyclic

Edges: 310 at 100 nodes, 3,012 at 1,000 nodes, 15,012 at 5,000 nodes, 30,012 at 10,000 nodes, 75,012 at 25,000 nodes, 150,012 at 50,000 nodes.

| Algorithm | Claimed | 100 | 1,000 | 5,000 | 10,000 | 25,000 | 50,000 | Growth |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `build-graph` | O(V + E) | ~0.145 | ~1.130 | ~7.395 | ~19.568 | 59.992 | 163.566 | 2.90x |
| `bfs` | O(V + E) | ~0.090 | ~0.750 | ~3.155 | 8.658 | 37.164 | 99.015 | 2.65x |
| `dfs` | O(V + E) | 0.057 | ~0.806 | ~3.832 | 9.961 | ~37.732 | 135.615 | 3.38x |
| `topological-kahn` | O(V + E) | 0.176 | ~1.166 | 5.126 | 10.952 | 42.048 | ~189.337 | 3.26x |
| `topological-dfs` | O(V + E) | 0.004 | 0.008 | 0.025 | ~0.045 | ~0.144 | 0.352 | 0.87x |
| `cycle-detection` | O(V + E) | 0.005 | ~0.009 | 0.028 | ~0.050 | ~0.189 | ~0.399 | 0.88x |
| `tarjan-scc` | O(V + E) | ~0.299 | 0.797 | 6.975 | 17.011 | 64.975 | 312.558 | 7.87x |

## Not measured

- `critical-path` on `cyclic`: the algorithm requires an acyclic graph.
- `dependency-depth` on `cyclic`: the algorithm requires an acyclic graph.
- `schedule-fifo` on `cyclic`: the algorithm requires an acyclic graph.
- `schedule-critical-path-first` on `cyclic`: the algorithm requires an acyclic graph.
- `schedule-longest-processing-time` on `cyclic`: the algorithm requires an acyclic graph.
- `incremental-rebuild` on `cyclic`: the algorithm requires an acyclic graph.

## Size of the results

Heap still held by each algorithm's result after the call, in kilobytes, on the `random`
shape. This is the size of the output, not the peak memory used during the call, which was
not measured. Values of a few kilobytes are below the precision of the method.

| Algorithm | 100 | 1,000 | 5,000 | 10,000 | 25,000 | 50,000 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `build-graph` | 17 | 425 | 1,309 | 2,622 | 6,105 | 12,210 |
| `bfs` | 9 | 68 | 484 | 976 | 2,091 | 4,046 |
| `dfs` | 6 | 50 | 335 | 620 | 1,460 | 2,665 |
| `topological-kahn` | 0 | 0 | 35 | 61 | 246 | 380 |
| `topological-dfs` | 1 | 10 | 52 | 78 | 265 | 397 |
| `cycle-detection` | 1 | 0 | 0 | 0 | 0 | 0 |
| `tarjan-scc` | 37 | 218 | 1,175 | 2,323 | 5,653 | 11,174 |
| `critical-path` | 14 | 107 | 689 | 1,369 | 3,294 | 6,469 |
| `dependency-depth` | 55 | 21 | 256 | 526 | 1,121 | 2,252 |
| `schedule-fifo` | 0 | 55 | 575 | 1,178 | 2,867 | 5,654 |
| `schedule-critical-path-first` | 7 | 84 | 575 | 1,178 | 2,867 | 5,654 |
| `schedule-longest-processing-time` | 48 | 59 | 577 | 1,178 | 2,867 | 5,654 |
| `incremental-rebuild` | 0 | 80 | 647 | 1,333 | 3,212 | 6,185 |

## Scheduling strategies

Schedule quality on the 50,000-node graph of each acyclic shape. These are exact
results of the scheduler, not timings: they are the same on every machine. "Above bound" is
how far the makespan is above `max(critical path, total work / workers)`, which no schedule
can beat; `0.00%` is provably optimal.

| Shape | Strategy | Workers | Makespan | Speed-up | Utilisation | Idle time | Above bound |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| random | sequential | 1 | 526,097 | 1.00x | 100.0% | 0 | 0.00% |
| random | fifo | 8 | 65,782 | 8.00x | 100.0% | 159 | 0.03% |
| random | critical-path-first | 8 | 65,763 | 8.00x | 100.0% | 7 | 0.00% |
| random | longest-processing-time | 8 | 65,775 | 8.00x | 100.0% | 103 | 0.02% |
| layered | sequential | 1 | 526,097 | 1.00x | 100.0% | 0 | 0.00% |
| layered | fifo | 8 | 65,771 | 8.00x | 100.0% | 71 | 0.01% |
| layered | critical-path-first | 8 | 65,763 | 8.00x | 100.0% | 7 | 0.00% |
| layered | longest-processing-time | 8 | 65,799 | 8.00x | 99.9% | 295 | 0.06% |
| chain | sequential | 1 | 526,097 | 1.00x | 100.0% | 0 | 0.00% |
| chain | fifo | 8 | 526,097 | 1.00x | 12.5% | 3,682,679 | 0.00% |
| chain | critical-path-first | 8 | 526,097 | 1.00x | 12.5% | 3,682,679 | 0.00% |
| chain | longest-processing-time | 8 | 526,097 | 1.00x | 12.5% | 3,682,679 | 0.00% |
| fanout | sequential | 1 | 526,097 | 1.00x | 100.0% | 0 | 0.00% |
| fanout | fifo | 8 | 65,779 | 8.00x | 100.0% | 135 | 0.03% |
| fanout | critical-path-first | 8 | 65,774 | 8.00x | 100.0% | 95 | 0.02% |
| fanout | longest-processing-time | 8 | 65,774 | 8.00x | 100.0% | 95 | 0.02% |
| tree | sequential | 1 | 526,097 | 1.00x | 100.0% | 0 | 0.00% |
| tree | fifo | 8 | 65,795 | 8.00x | 100.0% | 263 | 0.05% |
| tree | critical-path-first | 8 | 65,774 | 8.00x | 100.0% | 95 | 0.02% |
| tree | longest-processing-time | 8 | 65,782 | 8.00x | 100.0% | 159 | 0.03% |
