# User guide

How to use GraphForge to understand a dependency graph and plan a faster build. For installation
see the [README](../README.md#setup).

## The idea in one minute

You describe your project as **tasks** (modules, build steps) with a **duration** each, and
**dependencies** between them. GraphForge then tells you the order to run them in, whether the
dependencies are circular, which chain of tasks decides the total time, and how the build behaves
on several workers.

An edge `A -> B` means **A must finish before B can begin**. Durations are plain numbers; use any
unit (seconds, minutes) as long as you use the same one everywhere.

## The graph document

Graphs are imported and exported as JSON:

```json
{
  "nodes": [
    { "id": "DB", "duration": 5 },
    { "id": "AUTH", "duration": 8 }
  ],
  "edges": [{ "from": "DB", "to": "AUTH" }]
}
```

Rules, checked on import (nothing is stored if any fails, and each problem is listed with its
location):

- every node id is unique, not empty and at most 200 characters;
- every duration is a number from 0 to 1,000,000,000;
- ids, names and metadata contain no NUL character or incomplete Unicode characters;
- every edge names two existing nodes, and no edge appears twice;
- the document is at most 10 MB.

A graph **may** contain a cycle: GraphForge stores it so that it can show you the cycle. Analyses
that need an order (critical path, scheduling) refuse a cyclic graph and say why.

To produce this file from a real project, export your build tool's dependency list and convert it;
for example each package of a monorepo is a node, each "depends on" is an edge from the dependency
to the dependent, and the duration is the package's measured build time.

## Projects and versions

1. **Projects** > enter a name > **Create project**.
2. On the project page, paste a document, use **Choose file…**, or **Use example graph**, then
   **Import as new version**.

Every import or saved edit creates a new **version**. Versions are never changed afterwards, so a
result always belongs to a known graph and you can go back to any earlier version from the
project page. **Export JSON** on the graph page downloads a version exactly as it was imported.

With two or more versions, **Compare two versions** on the project page shows what changed
between them: tasks and dependencies added or removed, new durations (largest change first), and
how total work, the critical path and the build time on a chosen number of workers moved.

**Edit** on the project page changes its name and description. **Delete** removes the project
with all of its versions after you confirm; this cannot be undone.

## The graph page

The graph is drawn in rows: every task is below all of its prerequisites. Scroll to zoom, drag to
pan, click a node or edge to select it. **Fit** shows the whole graph; **Re-arrange** restores the
layout. Within each row the order is chosen to reduce edge crossings, and a row with more than
40 tasks is spread over several lines. Graphs above 1,500 nodes are not drawn until you ask,
because the picture stops being useful; every analysis still works.

The four tiles show the number of nodes and edges, the total duration (the time one worker
needs) and the maximum depth (the longest chain of dependencies, in edges).

### Analyse

| Button               | What you get                                                                                              |
| -------------------- | --------------------------------------------------------------------------------------------------------- |
| **BFS** / **DFS**    | Select a start node first. Everything that depends on it, directly or not, in visiting order              |
| **Topological sort** | A valid execution order, or the tasks blocked by a circular dependency                                    |
| **Find cycles**      | Each group of tasks that depend on each other in a circle, with one example cycle, highlighted in red     |
| **Critical path**    | The minimum completion time, the chain of tasks that causes it, and start, finish and slack of every task |

After **BFS** or **DFS**, the result panel can replay the traversal: **Play**, **Pause**, the
step buttons and **Restart** show the nodes being reached one at a time, the current one with a
halo, and the step line says from which node it was reached (and its level, for BFS).

**Slack** is how long a task can be delayed without delaying the whole build. Tasks on the critical
path have none: to finish sooner you must shorten one of them or remove a dependency between them.

### Edit

Add a node (id and duration), add an edge (from, to), or select a node or edge on the canvas to
change its duration or remove it. The badge **unsaved changes** appears, and analysis is paused
until you **Save as new version**, because results always describe a stored graph.

## Optimization Lab

Open it from the graph page. It answers: _how long does this build take on N workers?_

- **Workers**: 1 to 64. Every figure on the page is for this count.
- **Makespan by scheduling strategy**: the time until the last task finishes, for each strategy.

  | Strategy            | Rule for choosing the next task when a worker is free   |
  | ------------------- | ------------------------------------------------------- |
  | Sequential          | One worker, tasks in dependency order. The baseline     |
  | FIFO                | The task that became ready first                        |
  | Critical path first | The task with the longest chain of work depending on it |
  | Longest task first  | The task with the largest duration                      |

- **Speed-up** is sequential time divided by makespan; **utilisation** is the share of worker time
  spent working; **above bound** compares the makespan with the fastest finish that is
  theoretically possible (the larger of the critical path and total work divided by workers).
  "Optimal" is proven. A positive figure does not prove that a faster schedule exists.
- **Schedule timeline**: a Gantt chart, one row per worker. Hover a bar for the task and its
  times; scroll to zoom. Critical tasks (no slack) are outlined and underlined. **Find task**
  fades every other bar and lists where the matching tasks run.
- **Makespan by number of workers**: where adding workers stops helping. The line can never go
  below the critical path. **Up to** widens the chart from 8 up to 64 workers.
- **Incremental rebuild**: name the tasks that changed. GraphForge lists everything that must run
  again (the changed tasks and everything depending on them), what is reused, and the time saved
  against a full build.

## What-if

Compares a **baseline** with a **scenario** on the same graph without changing it. In the scenario
you can change the worker count, the strategy, and the duration of individual tasks. The result
states whether the scenario finishes sooner or later and by how much, whether the critical path
moved, and which tasks are scheduled differently.

Typical questions: _is it worth paying for 8 workers instead of 4? What if we make the slowest
test suite twice as fast? Does it matter which strategy the build tool uses?_

**Save current setup** keeps the baseline, the scenario and its duration changes under a name;
**Load and compare** puts them back and runs the comparison. Saved scenarios belong to one graph
version.

More workers do not always help: a list scheduler can finish _later_ with an extra worker or a
shorter task (Graham's anomalies). What-if shows this when it happens.

## Benchmarks

**Benchmarks** in the side bar shows the measured running time of every algorithm on generated
graphs of six shapes and six sizes, read from a result file that the benchmark program wrote.
Choose a group of algorithms and a shape; the second chart divides time by graph size, so an
algorithm that is linear in `V + E` appears as a roughly flat line. CSV files of all figures can be
downloaded. `docs/benchmark-methodology.md` explains how the numbers were taken and what they do
not show.

**Benchmark** on a graph page times the algorithms on that one graph, inside the API. Large graphs
are allowed fewer runs, because the server is busy while it measures.

## Demonstration walkthrough

Uses `datasets/demo.json`: the build of a shop platform, 41 modules, 89 dependencies, durations in
minutes. The figures below are checked by `apps/web/tests/e2e/06-demonstration.spec.ts`.

| #     | Do this                                                                             | You should see                                                                           |
| ----- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 1     | Open the app                                                                        | The dashboard                                                                            |
| 2     | **Projects** > name "Shop platform build" > **Create project**                      | The empty project                                                                        |
| 3     | **Choose file…** > `datasets/demo.json` > **Import as new version**                 | Graph version 1, badge **acyclic**                                                       |
| 4     | Look at the graph                                                                   | 41 nodes in 13 rows, `config` at the top, `release` at the bottom; total duration 309    |
| 5     | **Edit** > edge from `release` to `config` > **Add edge** > **Save as new version** | Version 2, badge **contains cycles**, drawn as a circle                                  |
| 6-7   | **Analyse** > **Find cycles**                                                       | One circular group, an example cycle from `config` back to `config`, its nodes in red    |
| 8     | **Edit** > click the edge `release → config` > **Remove** > **Save as new version** | Version 3, **acyclic** again                                                             |
| 9     | **Topological sort**                                                                | "A valid execution order exists." and the order                                          |
| 10    | **Critical path**                                                                   | Minimum completion time **88**; 12 tasks from `config` to `release` highlighted          |
| 11-12 | **Optimization Lab**, workers **1**                                                 | Every strategy takes 309                                                                 |
| 13-14 | Workers **4**                                                                       | Sequential 309, FIFO 101, critical path first 92 (shortest), longest task first 96       |
| 13    | Workers **64**                                                                      | All parallel strategies reach 88: the critical path, which no number of workers can beat |
| 15-16 | Scroll to **Schedule timeline**                                                     | The Gantt chart and the busy share of each worker                                        |
| 17-18 | **Incremental rebuild** > `ui-components` > **Add** > **Analyse rebuild**           | 9 of 41 tasks run again, 32 reused                                                       |
| 19-20 | **Benchmarks**                                                                      | Running time against graph size for every algorithm                                      |

What to point out: 309 minutes of work finish in 92 on four workers, a speed-up of 3.36, and the
choice of strategy alone is worth 9 minutes (101 against 92). No number of workers gets below 88;
to go faster, the chain `config … release` itself has to change.

## Limits

- No user accounts: everyone who can reach the app sees every project.
- Scheduling assumes identical workers and tasks that cannot be interrupted.
- Importing 25,000 nodes and 75,000 edges takes a few seconds (about 4.5 s measured).
