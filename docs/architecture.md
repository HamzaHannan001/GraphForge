# GraphForge Architecture

> Status: reflects the repository as of the Day 14 milestone (Optimization Lab). Sections marked
> _planned_ describe the agreed design for work that has not been implemented yet.

## 1. Overview

GraphForge is a **modular monolith**: one web frontend, one REST API and one database, with the
graph algorithms isolated in their own dependency-free package.

```
Developer
    |
    v
Nuxt frontend (apps/web)
    |  HTTP + JSON
    v
Fastify REST API (apps/api)
    |
    +--> @graphforge/shared      (Zod schemas, types, constants)
    +--> @graphforge/algorithms  (graph + scheduling algorithms, no dependencies)
    |
    v
PostgreSQL (via Drizzle ORM)
```

There are no microservices, queues or other distributed infrastructure; none are needed at this
scale and they are explicitly out of scope.

## 2. Monorepo structure

The repository is a pnpm workspace.

| Path                  | Package                  | Responsibility                                                                   |
| --------------------- | ------------------------ | -------------------------------------------------------------------------------- |
| `apps/web`            | `@graphforge/web`        | Nuxt 3 / Vue 3 user interface                                                    |
| `apps/api`            | `@graphforge/api`        | Fastify REST API: HTTP, validation, persistence                                  |
| `packages/algorithms` | `@graphforge/algorithms` | All graph and scheduling algorithms, written by hand                             |
| `packages/shared`     | `@graphforge/shared`     | Zod schemas, inferred types and constants shared by both apps                    |
| `load-tests/`         | -                        | k6 load test of the API; see `testing-strategy.md`                               |
| `benchmarks/`         | `@graphforge/benchmarks` | Seeded graph generators and the benchmark runner; see `benchmark-methodology.md` |
| `datasets/`           | -                        | Generated, reproducible sample graphs                                            |
| `docs/`               | -                        | Technical documentation                                                          |

### Dependency rules

```
apps/web  ───────────────> packages/shared
apps/api  ──┬────────────> packages/shared
            └────────────> packages/algorithms ──> (nothing)
```

1. `packages/algorithms` imports nothing from the rest of the system and has no runtime
   dependencies. It can be tested and benchmarked without the API, database or UI. An ESLint
   `no-restricted-imports` rule enforces this.
2. The frontend never implements graph algorithms. It sends a request to the API and renders the
   result. Cytoscape.js is used for drawing and layout only.
3. API route handlers do not contain algorithm logic; they validate input, call the algorithm
   package and shape the response.
4. Schemas and types that cross the HTTP boundary live in `packages/shared`, and TypeScript types
   are inferred from the Zod schemas so validation and typing cannot drift apart.

### Internal packages are consumed as TypeScript source

`packages/shared` and `packages/algorithms` export their `src/index.ts` directly (no build step).
Every consumer already understands TypeScript: Vite/Nuxt for the web app, `tsx` for the API and
Vitest for tests. This removes a build-order problem and keeps "go to definition" pointing at real
source. Type-checking uses `tsc --noEmit` per package.

## 3. Frontend / backend communication

- The frontend calls the API over HTTP with JSON bodies. The API base URL comes from the
  `NUXT_PUBLIC_API_BASE` environment variable.
- The API allows the frontend's origin through CORS (`CORS_ORIGIN`).
- Every response uses one envelope, defined in `packages/shared/src/types/api.ts`:

  ```jsonc
  // success
  { "success": true, "data": { /* ... */ } }
  // failure
  { "success": false, "error": { "code": "NOT_FOUND", "message": "...", "details": {} } }
  ```

- Server errors (5xx) never expose internal details to the client; they are logged server-side.

## 4. API application structure

`apps/api/src/app.ts` exports `buildApp()`, which constructs the Fastify instance without opening
a network port. `server.ts` is the only file that calls `listen()`. Tests therefore exercise the
real application in-process with `app.inject()`.

Environment variables are validated once at startup with Zod (`src/config/env.ts`); a bad value
stops the process with a readable message.

Feature code is organised by module under `src/modules/`. Each module has a `*.routes.ts` file
(HTTP: parse and validate input, call a service or repository, wrap the result) and, where needed,
a `*.repository.ts` (SQL) or `*.service.ts` file. The modules are `projects`,
`graphs`, `versions` (version comparison, saved what-if scenarios), `analysis`, `optimizer`,
`benchmarks`, `reports` and `health`.

The service files (`analysis`, `optimizer`, `benchmarks`) are the only places where the API
calls the algorithm package. They convert the engine's results (Maps, Sets) into the plain JSON
shapes defined in `packages/shared` and select what the graph view should highlight. They
contain no algorithm logic.

### Analyses run on worker threads

Every analysis endpoint (validate, traverse, sort, cycles, critical path, simulate, scaling,
incremental, what-if, benchmark, compare) describes its work as a plain-data task
(`src/analysis/tasks.ts`) and hands it to an `AnalysisRunner`. The servers use a `WorkerPool`
(`src/analysis/runner.ts`): up to `min(4, cores - 1)` worker threads, further tasks queue. The
algorithms are synchronous and CPU-bound; on the main thread a 6 s scaling request on a
25,000-node graph made every other request, health checks included, wait 6 s. In the pool the
event loop stays free (measured: 104 health checks answered during a 7.5 s analysis, slowest
0.48 s). Errors cross the thread boundary with their code, so HTTP statuses are unchanged. A
worker that crashes fails only its own task and is replaced. Tests use the inline runner (same
code, calling thread); `runner.test.ts` and the version tests run the real pool.

Responses above 4 KB are compressed (brotli/gzip): a simulation of a 25,000-node graph is 8.5 MB
of JSON and shrinks by about 90%.

Errors are converted to the response envelope in one function (`src/errors.ts`), which also maps
algorithm errors to HTTP statuses: unknown node 404, cyclic graph 409, invalid graph 422.

### Frontend structure (`apps/web`)

| Location                               | Contents                                                                             |
| -------------------------------------- | ------------------------------------------------------------------------------------ |
| `app/assets/css/main.css`              | Design tokens (colours, fonts) declared once with Tailwind's `@theme`                |
| `app/components/common/`               | Base components: `UiButton`, `UiCard`, `UiBadge`, `UiStat`, `UiNotice`, `PageHeader` |
| `app/composables/useApi.ts`            | The only code that talks to the API; unwraps the envelope, throws `ApiError`         |
| `app/components/graph/GraphCanvas.vue` | Cytoscape rendering, selection and highlighting; draws only what it is given         |
| `app/composables/useGraphDraft.ts`     | In-browser editable copy of a graph; saved as a new version                          |
| `app/components/charts/`               | `BaseChart` (ECharts wrapper), `GanttChart`, `ScalingChart`                          |
| `app/utils/strategies.ts`              | Labels and chart colours of the scheduling strategies; HTML escaping for tooltips    |
| `app/utils/format.ts`                  | Number and date formatting                                                           |
| `app/pages/`                           | `/` dashboard, `/projects`, `/projects/:id`, `/graphs/:id`, `/graphs/:id/optimize`   |

Pages never compute graph results. They request them from the API and display them. The only
logic shared with the backend is input validation, by importing the same Zod schemas from
`packages/shared`, so a form and the endpoint behind it cannot disagree about what is valid.

Data is fetched in the browser (`server: false`), so the page shell still renders, with an error
notice and a retry button, when the API is unreachable.

The base components are written by hand on Tailwind tokens. The `shadcn-vue` generator was tried
and its current release fails to start on Node 22.14 (it needs a newer Node runtime), so it was
not adopted.

## 5. Database structure

PostgreSQL through Drizzle ORM. Schema: `apps/api/src/db/schema.ts`; generated SQL migrations:
`apps/api/drizzle/`.

```
users            (id, email, created_at)                              -- reserved; no auth in the MVP
projects         (id, name, description, created_at)
graph_versions   (id, project_id -> projects, version, created_at)
graph_nodes      (id, graph_version_id, name, duration, metadata, position)
graph_edges      (id, graph_version_id, source_id, target_id, position)
what_if_scenarios(id, graph_version_id -> graph_versions, name, request, created_at)
```

`graph_nodes` and `graph_edges` have no foreign keys, on purpose. PostgreSQL checks a foreign key
with one trigger call per inserted row; for a 25,000-node graph with 75,000 edges those checks
were 16 of the 20 s the import took (measured with `EXPLAIN ANALYZE`). The rows are written only
by the import, in the transaction that creates their version, and deleted only with their
project, so the guarantees the keys gave are kept by those two code paths instead (table below).
Import of that graph: 21.6 s -> 3.4 s; deleting it: 7.6 s -> 0.2 s.

| Rule                                   | How it is enforced                                                                                                                                  |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Version numbers are unique per project | Unique index on `(project_id, version)`                                                                                                             |
| Node ids are unique within a graph     | Unique index on `(graph_version_id, name)`                                                                                                          |
| No duplicate edges                     | Unique index on `(graph_version_id, source_id, target_id)`                                                                                          |
| Edges reference existing nodes         | The import takes both ends from the nodes it has just inserted; an unknown end is null, which `NOT NULL` rejects, rolling the version back (tested) |
| Deleting a project removes everything  | `deleteProject` deletes edges, nodes and the project in one transaction; versions and scenarios cascade (tested: no orphan rows)                    |
| Versions are immutable                 | The API has no update or delete operation for versions, nodes or edges                                                                              |
| A version is all-or-nothing            | Version, nodes and edges are inserted in one transaction                                                                                            |
| No two imports get the same number     | The project row is locked (`SELECT ... FOR UPDATE`) while the next number is read                                                                   |

`position` columns preserve the order of nodes and edges in the imported document, so an export
returns exactly what was imported. The unique indexes double as the lookup indexes for "all
versions of a project" and "all nodes / edges of a version".

Graphs are validated by the algorithm package before anything is written; the database
constraints are a second line of defence.

### Repositories and the driver-independent database type

SQL lives in `*.repository.ts` files and is written against a driver-independent `Database`
type. Production connects with `node-postgres`. Tests use **PGlite**, a real PostgreSQL compiled
to WebAssembly that runs inside the test process, with the same migrations applied. The
integration tests therefore exercise the real schema, constraints and SQL without needing Docker
or any external service, locally or in CI.

### Local database

`docker-compose.yml` defines a PostgreSQL 17 container on host port **5433**.

```bash
pnpm db:up        # start the container and wait until it is healthy
pnpm db:migrate   # apply migrations
pnpm db:down      # stop it (data is kept in a named volume)
```

After changing `schema.ts`, run `pnpm --filter @graphforge/api db:generate` to create the next
migration file.

## 6. Graph convention

An edge `A -> B` means **A must finish before B can begin**. This convention is used in the JSON
format, the algorithm package, the database and the UI.

## 7. Technology choices and deviations from the specification

Versions were checked against the npm registry on 2026-12-13 on Node.js 22.14.0.

| Area            | Choice                         | Note                                                                                                                                                                        |
| --------------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend        | Nuxt **3.21.11** (pinned)      | As specified. Uses `future.compatibilityVersion: 4` so source lives in `app/`, matching the required layout. Nuxt 4.7 requires Node >= 22.22.3, newer than the dev machine. |
| Language        | TypeScript **5.9** (not 7.x)   | `typescript-eslint` currently supports TypeScript `< 6.1`.                                                                                                                  |
| Routing         | vue-router **4.x**             | The version Nuxt 3 depends on; 5.x requires a newer Node.js.                                                                                                                |
| Styling         | Tailwind CSS 4 via Vite plugin | No separate PostCSS/Tailwind config file needed.                                                                                                                            |
| API validation  | Zod 4                          |                                                                                                                                                                             |
| Tests           | Vitest 5                       |                                                                                                                                                                             |
| Package manager | pnpm 12                        | Dependency install scripts are blocked by default; only `esbuild` is allowed (`pnpm-workspace.yaml`).                                                                       |

Known, accepted warning: `pnpm peers check` reports that `@nuxt/cli` (a dependency of Nuxt 3.21
itself) wants `@nuxt/schema@^4`. This comes from Nuxt's own dependency tree, not from this
project's choices, and does not affect type-checking or the build.
