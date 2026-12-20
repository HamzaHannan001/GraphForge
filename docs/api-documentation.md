# GraphForge REST API

Base URL in development: `http://localhost:4000`. All request and response bodies are JSON.
This document lists only endpoints that are implemented.

## Conventions

### Response envelope

```jsonc
// success
{ "success": true, "data": { /* ... */ } }

// failure
{ "success": false, "error": { "code": "NOT_FOUND", "message": "Project not found", "details": [] } }
```

`error.details` is present only when there is structured detail (validation issues, blocked
nodes).

### Status codes

| Status | `error.code`                     | Meaning                                                         |
| ------ | -------------------------------- | --------------------------------------------------------------- |
| 200    |                                  | Success                                                         |
| 201    |                                  | Resource created                                                |
| 400    | `VALIDATION_ERROR`               | Malformed request: wrong fields, wrong types, id is not a UUID  |
| 404    | `NOT_FOUND`, `VERTEX_NOT_FOUND`  | Project / graph / start node does not exist                     |
| 409    | `CYCLE_DETECTED`                 | The graph is cyclic and the operation needs an acyclic graph    |
| 413    | `FST_ERR_CTP_BODY_TOO_LARGE`     | The request body is larger than 10 MB                           |
| 415    | `FST_ERR_CTP_INVALID_MEDIA_TYPE` | A body was sent with a content type other than JSON             |
| 422    | `INVALID_GRAPH`                  | The graph document is well-formed but structurally invalid      |
| 422    | `BENCHMARK_TOO_LARGE`            | Too many benchmark runs were requested for a graph of this size |
| 500    | `INTERNAL_ERROR`                 | Unexpected server error (details are logged, never returned)    |

Send `Content-Type: application/json` with every request that has a body. `POST` endpoints that
take no input may be called with no body or with `{}`.

### Identifiers

Projects and graph versions are identified by UUIDs. Nodes are identified by the `id` string
given in the graph document.

### Graph document

The import/export format. An edge `from -> to` means `from` must finish before `to` can begin.

```json
{
  "nodes": [
    { "id": "DB", "duration": 5 },
    { "id": "AUTH", "duration": 8, "metadata": { "owner": "platform" } }
  ],
  "edges": [{ "from": "DB", "to": "AUTH" }]
}
```

| Field              | Rules                                                                   |
| ------------------ | ----------------------------------------------------------------------- |
| `nodes[].id`       | Non-empty string (trimmed), at most 200 characters, unique in the graph |
| `nodes[].duration` | Number from 0 to 1,000,000,000                                          |
| `nodes[].metadata` | Optional object, stored and returned unchanged                          |
| `edges[].from/to`  | Ids of nodes in this document; each edge once                           |

Strings (ids, project names, metadata keys and values) must not contain the NUL character or an
unpaired surrogate (half of an emoji): PostgreSQL cannot store them. Such input is refused with
`400 VALIDATION_ERROR`.

Cycles and self-loops are **accepted**: detecting them is the job of the analysis endpoints.

## Health

### `GET /api/health`

```json
{
  "success": true,
  "data": { "service": "GraphForge", "status": "ok", "uptimeSeconds": 12, "timestamp": "..." }
}
```

## Projects

### `POST /api/projects` - create a project

| Body field    | Type   | Rules                               |
| ------------- | ------ | ----------------------------------- |
| `name`        | string | Required, 1-120 characters, trimmed |
| `description` | string | Optional, up to 2000 characters     |

Returns `201` with a `ProjectSummary`:

```json
{
  "id": "5b0c...",
  "name": "Payments",
  "description": "",
  "createdAt": "2026-12-19T10:00:00.000Z",
  "versionCount": 0,
  "latestVersion": null
}
```

### `GET /api/projects` - list projects

Query: `limit` (1-200, default 50) and `offset` (default 0). The `X-Total-Count` response header
holds the number of projects. Projects are ordered newest first (ties broken by id, so pages never
overlap).

Returns `ProjectSummary[]`, newest first. `latestVersion` is a `GraphVersionSummary` or `null`:

```json
{
  "id": "9f1e...",
  "projectId": "5b0c...",
  "version": 3,
  "nodeCount": 40,
  "edgeCount": 96,
  "createdAt": "..."
}
```

### `GET /api/projects/:id` - get a project

Returns the `ProjectSummary` fields plus `versions`: every `GraphVersionSummary`, newest first.
`404` if the project does not exist.

### `PATCH /api/projects/:id` - rename a project

Body: `{ "name"?: string, "description"?: string }`, at least one of them, with the same rules as
creation (name 1-120 characters after trimming, description up to 2,000). Returns the updated
project in the same shape as `GET /api/projects/:id`. Graph versions are not touched. `400` for
an empty body or an invalid value, `404` if the project does not exist.

### `DELETE /api/projects/:id` - delete a project

Deletes the project with every graph version, node and edge stored under it. There is no undo.
`204` with an empty body; `404` if the project does not exist (also on a second delete).

### `POST /api/projects/:id/graphs` - create a graph version (import)

Body: a graph document. Creates version `n + 1` of the project and returns `201` with its
`GraphVersionSummary`.

Graph versions are **immutable**. To change a graph, post the modified document; a new version is
created and earlier versions remain available.

Validation happens in two steps:

1. **Shape** - missing fields or wrong types give `400 VALIDATION_ERROR`.
2. **Structure** - duplicate node ids, duplicate edges or edges that reference unknown nodes give
   `422 INVALID_GRAPH`. `error.details` lists every problem:

   ```json
   [
     {
       "code": "DUPLICATE_NODE_ID",
       "message": "Node id \"A\" is used more than once",
       "path": "nodes[1]"
     },
     {
       "code": "INVALID_EDGE_REFERENCE",
       "message": "Edge target \"GHOST\" is not a node in this graph",
       "path": "edges[2]"
     }
   ]
   ```

Nothing is stored when validation fails. The version, its nodes and its edges are written in one
database transaction. Maximum body size is 10 MB (`413` above it). A node id may be at most 200
characters (`400 VALIDATION_ERROR`): ids are stored in a unique database index.

## Graphs

All endpoints below return `404` if the graph version does not exist and `400` if `:id` is not a
UUID.

### `GET /api/graphs/:id` - retrieve a graph version (export)

Returns the `GraphVersionSummary` fields plus `projectName` (the owning project's current name)
and `graph`, the graph document exactly as imported (same node order, edge order and metadata).

### `POST /api/graphs/:id/validate`

```json
{
  "valid": true,
  "issues": [],
  "statistics": {
    "nodeCount": 5,
    "edgeCount": 4,
    "totalDuration": 41,
    "isAcyclic": true,
    "cyclicComponentCount": 0,
    "maxDepth": 2,
    "averageDepth": 1.2,
    "sourceCount": 1,
    "sinkCount": 2
  },
  "levels": [["DB"], ["AUTH", "ANALYTICS"], ["DASH", "REPORT"]]
}
```

`maxDepth` and `averageDepth` are `null` for a cyclic graph. `sourceCount` is the number of
tasks without prerequisites, `sinkCount` the number of tasks nothing depends on. `levels[d]` lists
the tasks whose longest chain of prerequisites has `d` edges (the graph view draws one row per
level); it is `null` for a cyclic graph. `statistics` and `levels` are `null` when `valid` is false.

### `POST /api/graphs/:id/traverse` - BFS / DFS

| Body field  | Type   | Rules              |
| ----------- | ------ | ------------------ |
| `algorithm` | string | `"bfs"` or `"dfs"` |
| `start`     | string | Id of a node       |

```json
{
  "algorithm": "bfs",
  "start": "DB",
  "order": ["DB", "AUTH", "ANALYTICS", "DASH", "REPORT"],
  "postOrder": null,
  "nodes": [
    { "id": "DB", "step": 0, "parent": null, "level": 0 },
    { "id": "AUTH", "step": 1, "parent": "DB", "level": 1 }
  ],
  "highlight": { "nodes": ["DB", "AUTH"], "edges": [{ "from": "DB", "to": "AUTH" }] }
}
```

- The traversal follows edge direction, so it covers the start node and everything downstream.
- `level` (edges from the start) is set for BFS and `null` for DFS.
- `postOrder` (finishing order) is set for DFS and `null` for BFS.
- `highlight` holds the visited nodes and the tree edges used to reach them.
- `404 VERTEX_NOT_FOUND` if `start` is not a node of the graph.

### `POST /api/graphs/:id/topological-sort`

```json
{ "hasCycle": false, "order": ["DB", "AUTH", "ANALYTICS", "DASH", "REPORT"], "unprocessed": [] }
```

For a cyclic graph the request still succeeds: `hasCycle` is `true`, `order` contains the nodes
that can still be executed, and `unprocessed` lists the nodes blocked by a circular dependency.

### `POST /api/graphs/:id/cycles` - cycle and SCC analysis

```json
{
  "hasCycle": true,
  "cycle": ["A", "B", "C", "A"],
  "components": [["A", "B", "C"]],
  "cyclicComponents": [["A", "B", "C"]],
  "highlight": { "nodes": ["A", "B", "C"], "edges": [{ "from": "A", "to": "B" }] }
}
```

- `cycle`: one example circular dependency as a closed path, or `null`.
- `components`: all strongly connected components.
- `cyclicComponents`: the components that contain a cycle, i.e. every node involved in any
  circular dependency.
- `highlight`: those nodes and the edges that run inside a cyclic component.

### `POST /api/graphs/:id/critical-path`

```json
{
  "projectDuration": 23,
  "tasks": [
    {
      "id": "DB",
      "duration": 5,
      "earliestStart": 0,
      "earliestFinish": 5,
      "latestStart": 0,
      "latestFinish": 5,
      "slack": 0,
      "isCritical": true
    }
  ],
  "criticalTasks": ["DB", "AUTH", "ANALYTICS", "DASH", "REPORT"],
  "criticalPath": ["DB", "AUTH", "DASH"],
  "highlight": { "nodes": ["DB", "AUTH", "DASH"], "edges": [{ "from": "DB", "to": "AUTH" }] }
}
```

`projectDuration` assumes unlimited workers. `409 CYCLE_DETECTED` for a cyclic graph, with
`error.details.unprocessed` listing the blocked nodes.

## Optimization

### `POST /api/graphs/:id/simulate` - schedule on a number of workers

| Body field    | Type     | Rules                                                                                                                  |
| ------------- | -------- | ---------------------------------------------------------------------------------------------------------------------- |
| `workers`     | integer  | Required, 1 to 64                                                                                                      |
| `strategies`  | string[] | Optional. Any of `sequential`, `fifo`, `critical-path-first`, `longest-processing-time`, no repeats. Default: all four |
| `scalingUpTo` | integer  | Optional, 1 to 64. Adds the makespan for every worker count up to it                                                   |

```json
{
  "workers": 2,
  "best": "critical-path-first",
  "results": [
    {
      "strategy": "fifo",
      "workers": 2,
      "metrics": {
        "makespan": 23,
        "totalWork": 41,
        "criticalPathLength": 23,
        "lowerBound": 23,
        "gapToLowerBound": 0,
        "speedup": 1.7826,
        "utilization": 0.8913,
        "totalIdleTime": 5,
        "averageWaitTime": 0,
        "maxWaitTime": 0,
        "peakParallelism": 2
      },
      "workerUsage": [
        { "worker": 0, "taskCount": 3, "busyTime": 23, "idleTime": 0, "utilization": 1 }
      ],
      "tasks": [{ "id": "DB", "worker": 0, "duration": 5, "readyAt": 0, "start": 0, "finish": 5 }]
    }
  ],
  "scaling": [{ "strategy": "fifo", "makespans": [41, 23, 23] }]
}
```

- `tasks` is the timeline: one entry per task, in the order they were started.
- `sequential` always uses one worker, whatever `workers` says; its result is the baseline.
- `lowerBound` is `max(criticalPathLength, totalWork / workers)`. No schedule can finish sooner.
  `gapToLowerBound` of 0 means the schedule is provably optimal; a positive value does not prove
  a better schedule exists.
- `best` is the strategy with the smallest makespan; on a tie, the first one requested.
- `workerUsage` lists workers `0 .. min(workers, tasks) - 1`. Extra workers cannot be used.
- `scaling` is `null` unless `scalingUpTo` was sent. `makespans[i]` is for `i + 1` workers.
- `409 CYCLE_DETECTED` for a cyclic graph.

### `POST /api/graphs/:id/scaling` - makespan by number of workers

Schedules the graph once per strategy and worker count. It is separate from `simulate` because it
does not depend on one worker count and costs many more schedules; a page showing both should
request it once.

| Field        | Type     | Notes                                                                                   |
| ------------ | -------- | --------------------------------------------------------------------------------------- |
| `upTo`       | integer  | Optional, 1 to 64, default 16                                                           |
| `strategies` | string[] | Optional, no repeats. Default: `fifo`, `critical-path-first`, `longest-processing-time` |

The body may be omitted.

```json
{
  "success": true,
  "data": {
    "upTo": 4,
    "series": [{ "strategy": "fifo", "makespans": [15, 13, 12, 11] }],
    "criticalPathLength": 11
  }
}
```

- `makespans[i]` is for `i + 1` workers. `criticalPathLength` is the value no worker count can beat.
- `409 CYCLE_DETECTED` for a cyclic graph; `400 VALIDATION_ERROR` for out-of-range input.

### `POST /api/graphs/:id/incremental` - incremental rebuild analysis

| Body field | Type     | Rules                                                       |
| ---------- | -------- | ----------------------------------------------------------- |
| `changed`  | string[] | Required, at least one node id. Duplicates are ignored      |
| `workers`  | integer  | Optional, 1 to 64. Default 1                                |
| `strategy` | string   | Optional scheduling strategy. Default `critical-path-first` |

```json
{
  "changed": ["AUTH"],
  "affected": [
    { "id": "AUTH", "duration": 8, "reason": "changed", "distance": 0 },
    { "id": "DASH", "duration": 10, "reason": "downstream", "distance": 1 }
  ],
  "unaffected": ["DB", "ANALYTICS", "REPORT"],
  "full": { "taskCount": 5, "totalWork": 41, "makespan": 23 },
  "incremental": { "taskCount": 2, "totalWork": 18, "makespan": 18, "criticalPathLength": 18 },
  "savings": { "tasksSkipped": 3, "workSaved": 23, "timeSaved": 5, "timeSavedFraction": 0.2174 },
  "workers": 2,
  "strategy": "critical-path-first",
  "tasks": [{ "id": "AUTH", "worker": 0, "duration": 8, "readyAt": 0, "start": 0, "finish": 8 }],
  "highlight": { "nodes": ["AUTH", "DASH"], "edges": [{ "from": "AUTH", "to": "DASH" }] }
}
```

- `affected` is every node that must be rebuilt, in a valid rebuild order. `distance` is the
  fewest dependency steps from a changed node.
- `unaffected` nodes have no changed prerequisite, direct or indirect; their previous results
  can be reused.
- `full` and `incremental` use the same workers and strategy, so the saving is like for like.
- `timeSaved` is reported as measured. With two or more workers it can, rarely, be negative:
  a heuristic scheduler may take longer on fewer tasks.
- `404 VERTEX_NOT_FOUND` if a changed node is not in the graph; `409 CYCLE_DETECTED` for a
  cyclic graph.

### `POST /api/graphs/:id/what-if` - compare two configurations

Schedules the graph twice and reports the differences. The stored graph is not changed.

| Body field           | Type    | Rules                                                                                       |
| -------------------- | ------- | ------------------------------------------------------------------------------------------- |
| `baseline.workers`   | integer | Required, 1 to 64                                                                           |
| `baseline.strategy`  | string  | Required scheduling strategy                                                                |
| `scenario.workers`   | integer | Required, 1 to 64                                                                           |
| `scenario.strategy`  | string  | Required scheduling strategy                                                                |
| `scenario.durations` | array   | Optional. `{ "id", "duration" }` items; duration >= 0; each id at most once; at most 10,000 |

```json
{
  "baseline": {
    "strategy": "critical-path-first",
    "workers": 2,
    "metrics": { "makespan": 23 },
    "workerUsage": [],
    "tasks": []
  },
  "modified": {
    "strategy": "critical-path-first",
    "workers": 2,
    "metrics": { "makespan": 31 },
    "workerUsage": [],
    "tasks": []
  },
  "delta": {
    "makespan": 8,
    "makespanFraction": 0.3478,
    "totalWork": 8,
    "criticalPathLength": 8,
    "speedup": -0.2019,
    "utilization": -0.101,
    "totalIdleTime": 8
  },
  "criticalPath": {
    "before": ["DB", "AUTH", "DASH"],
    "after": ["DB", "ANALYTICS", "REPORT"],
    "changed": true
  },
  "changedDurations": ["ANALYTICS"],
  "differenceCount": 2,
  "differences": [
    {
      "id": "ANALYTICS",
      "durationBefore": 12,
      "durationAfter": 20,
      "startBefore": 5,
      "startAfter": 5,
      "finishBefore": 17,
      "finishAfter": 25,
      "workerBefore": 1,
      "workerAfter": 1,
      "finishShift": 8
    }
  ],
  "differenceLimit": 500
}
```

(The example is shortened: `baseline` and `modified` have the full shape of a `simulate` result,
and worker numbers depend on tie-breaking.)

- `delta` is scenario minus baseline. A negative `makespan` is an improvement.
- `differences` lists tasks whose duration, start, finish or worker differs, largest finish
  shift first, at most `differenceLimit`. `differenceCount` is always the full number.
- `404 VERTEX_NOT_FOUND` if a duration names a task that is not in the graph.
- `409 CYCLE_DETECTED` for a cyclic graph.

### `POST /api/graphs/:id/benchmark` - time the algorithms on this graph

Runs each algorithm on the stored graph several times inside the server process and returns the
statistics. Only the algorithm call is timed, so the figures contain no HTTP or database time.

| Body field   | Type     | Rules                                                   |
| ------------ | -------- | ------------------------------------------------------- |
| `runs`       | integer  | Optional, 1 to 30. Default 10. Timed runs per algorithm |
| `warmup`     | integer  | Optional, 0 to 10. Default 2. Untimed runs first        |
| `algorithms` | string[] | Optional. Ids as in the benchmark report. Default all   |

The body may be omitted. The response has `nodeCount`, `edgeCount`, `cyclic`, `warmupRuns`,
`measuredRuns`, `environment` (the server's CPU, Node.js version, ...), `rows` (one per
algorithm: `runs`, `medianMs`, `minMs`, `meanMs`, `maxMs`, `stddevMs`, `nsPerElement`,
`expected`, and `retainedHeapKb`, which is always `null` here) and `skipped` (algorithms not run
because the graph is cyclic).

- The server is single-threaded: other requests wait while this one runs. That is why the run
  counts are capped.
- `422 BENCHMARK_TOO_LARGE` if `(warmup + runs) x (nodes + edges)` exceeds 400,000.
  `error.details` is `{ "maxTotalRuns": 4, "requestedRuns": 12 }`; `maxTotalRuns` is 0 when the
  graph cannot be benchmarked through the API at all (use `pnpm benchmark`).
- `422 EMPTY_GRAPH` if the graph has no nodes.
- `400 VALIDATION_ERROR` for an unknown algorithm id or an out-of-range count.

## Versions and scenarios

### `POST /api/graphs/:id/compare` - compare two graph versions

Body: `{ "other": "<graph version id>", "workers"?: 1-64 (default 4) }`. `:id` is the "before"
side, `other` the "after" side; they may belong to different projects. Returns:

- `before`, `after`: the two `GraphVersionSummary`s with `projectName`.
- `figures.before` / `figures.after`: `nodeCount`, `edgeCount`, `totalWork`, `isAcyclic`,
  `criticalPathLength`, `criticalPath`, `makespan` (shortest of the three parallel strategies on
  `workers` workers) and `bestStrategy`. The last four are `null` for a cyclic graph.
- `nodes`: `added`, `removed` (ids) and `durationChanged` (`{ id, before, after }`, largest change
  first), each with a full count (`addedCount`, ...), and `unchangedCount`.
- `edges`: `added` and `removed` (`{ from, to }`) with counts.
- `listLimit`: lists are cut at this many entries (500); the counts are complete.

`400` for a bad body, `404` if either version does not exist (`Graph to compare with not found`
for `other`). Runs on an analysis worker thread.

### `GET /api/graphs/:id/scenarios` - saved what-if scenarios

`SavedScenario[]` of this version, newest first: `{ id, graphVersionId, name, request, createdAt }`,
where `request` is a `POST /api/graphs/:id/what-if` body with its defaults filled in. `404` if the
version does not exist.

### `POST /api/graphs/:id/scenarios` - save a scenario

Body: `{ "name": string (1-120 characters), "request": <what-if body> }`. `201` with the
`SavedScenario`. `400` for an invalid name or request; `404 VERTEX_NOT_FOUND` if a duration change
names a task that is not in this graph; `404` if the version does not exist.

### `DELETE /api/graphs/:id/scenarios/:scenarioId`

`204`; `404` if this version has no scenario with that id. Scenarios are also deleted with their
project.

## Dashboard

### `GET /api/dashboard`

Figures for the dashboard, computed from stored data at request time. "Current" means the latest
graph version of each project.

```json
{
  "projectCount": 3,
  "graphVersionCount": 5,
  "totalNodes": 9,
  "totalEdges": 7,
  "projectsWithCycles": 1,
  "cyclicComponentCount": 2,
  "averageGraphDepth": 2,
  "recentVersions": [
    {
      "id": "9f1e...",
      "projectId": "5b0c...",
      "projectName": "Payments",
      "version": 2,
      "nodeCount": 4,
      "edgeCount": 3,
      "createdAt": "..."
    }
  ]
}
```

- `totalNodes` / `totalEdges` count the current graph of every project, not older versions.
- `averageGraphDepth` is the mean of the maximum dependency depth over current graphs that are
  acyclic and non-empty; `null` when there is none.
- `recentVersions` holds at most 8 entries, newest first.

## Benchmarks

These routes need no database. They serve the file written by `pnpm benchmark`
(`benchmarks/results/benchmark-results.json`); the API holds no benchmark numbers of its own.

### `GET /api/benchmarks`

Returns the report: `schemaVersion`, `generatedAt`, `environment`, `settings`, `totalSeconds`,
`rows` (one timing per algorithm, shape and size), `scheduling` (schedule quality of each
strategy on each acyclic graph) and `skipped`. See `benchmark-methodology.md`.

- `404 BENCHMARKS_NOT_AVAILABLE` if no results have been published.
- `500 BENCHMARKS_UNREADABLE` if the file is not a report this version understands.

### `GET /api/benchmarks/csv?table=timings|scheduling`

The same data as a CSV download (`text/csv`, RFC 4180 quoting, CRLF line ends). `table`
defaults to `timings`. This is the one route that does not use the JSON envelope on success.
