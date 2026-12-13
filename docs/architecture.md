# GraphForge Architecture

> Status: reflects the repository as of the Day 2 milestone (graph engine). Sections marked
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
PostgreSQL (via Drizzle ORM)     [planned: Day 8]
```

There are no microservices, queues or other distributed infrastructure; none are needed at this
scale and they are explicitly out of scope.

## 2. Monorepo structure

The repository is a pnpm workspace.

| Path                  | Package                  | Responsibility                                                |
| --------------------- | ------------------------ | ------------------------------------------------------------- |
| `apps/web`            | `@graphforge/web`        | Nuxt 3 / Vue 3 user interface                                 |
| `apps/api`            | `@graphforge/api`        | Fastify REST API: HTTP, validation, persistence               |
| `packages/algorithms` | `@graphforge/algorithms` | All graph and scheduling algorithms, written by hand          |
| `packages/shared`     | `@graphforge/shared`     | Zod schemas, inferred types and constants shared by both apps |
| `benchmarks/`         | `@graphforge/benchmarks` | Seeded graph generators (done); benchmark runners _(planned)_ |
| `datasets/`           | -                        | Generated, reproducible sample graphs                         |
| `docs/`               | -                        | Technical documentation                                       |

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

Feature code is organised by module under `src/modules/` (`projects`, `graphs`, `analysis`,
`optimizer`, `benchmarks`, `reports`). Only `health` exists today.

## 5. Database structure _(planned: Day 8)_

PostgreSQL through Drizzle ORM, with these tables: `users`, `projects`, `graph_versions`,
`graph_nodes`, `graph_edges`.

- A graph version is **immutable** once created. Editing a graph creates a new version.
- A version and all of its nodes and edges are written in a single transaction.
- Foreign keys enforce referential integrity; deleting a project cascades to its versions, nodes
  and edges.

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
