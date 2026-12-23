# GraphForge

**Understand Dependencies. Eliminate Bottlenecks. Optimize Execution.**

GraphForge is a dependency intelligence and build optimization platform. It analyses directed
dependency graphs with hand-written graph algorithms and shows the results in a web app.

![Critical path of a 41-module build](docs/screenshots/critical-path.png)

## The problem

A large software project is hundreds of modules that depend on each other. The people who build it
need answers that the dependency list alone does not give:

- In what order can the modules be built?
- Is there a circular dependency, and exactly which modules form it?
- Which chain of modules decides how long the whole build takes?
- How much faster is the build on 4 workers than on 1, and does an 8th worker still help?
- One module changed: what has to be rebuilt, and what can be reused?

GraphForge answers these for any dependency graph given as JSON. It is an analysis and simulation
tool: it does not compile software or replace build systems such as npm, Maven or Gradle.

## Features

| Area             | What it does                                                                                        |
| ---------------- | --------------------------------------------------------------------------------------------------- |
| Graph analysis   | BFS, DFS (with step-by-step replay), topological sort, cycle detection, SCCs (Tarjan)               |
| Critical path    | Earliest and latest times and slack of every task; the chain that fixes the minimum completion time |
| Scheduling       | Four strategies (sequential, FIFO, critical path first, longest task first) on 1 to 64 workers      |
| Optimization Lab | Strategy comparison, Gantt timeline with critical tasks and search, makespan against worker count   |
| Incremental      | What must be rebuilt after a change, and how much time is saved                                     |
| What-if          | Compare two configurations: workers, strategy, task durations; save scenarios to run again          |
| Versions         | Compare two graph versions: changed tasks and dependencies, critical path and build time            |
| Benchmarks       | Measured running time of every algorithm up to 50,000 nodes, with charts and CSV export             |
| Projects         | Import and export JSON, edit in the browser, immutable graph versions stored in PostgreSQL          |

Every graph algorithm is written by hand in TypeScript in `packages/algorithms`, with no graph
library. Cytoscape.js is used only to draw.

## Screenshots

|                                                          |                                                            |
| -------------------------------------------------------- | ---------------------------------------------------------- |
| ![Cycle detection](docs/screenshots/cycle-detection.png) | ![Optimization Lab](docs/screenshots/optimization-lab.png) |
| A circular dependency, found and highlighted             | Scheduling strategies compared on 4 workers                |
| ![Benchmarks](docs/screenshots/benchmarks.png)           | ![Dashboard](docs/screenshots/dashboard.png)               |
| Measured running times                                   | Dashboard                                                  |

The screenshots are taken from the running app by the demonstration test (set
`DEMO_SCREENSHOTS` to a folder and run `pnpm test:e2e`).

## Tech stack

TypeScript · Nuxt 3 / Vue 3 · Fastify · PostgreSQL + Drizzle ORM · Zod · Tailwind CSS ·
Cytoscape.js · Apache ECharts · Vitest · Playwright · k6 · pnpm workspaces · GitHub Actions

## Architecture

```
Browser (Nuxt / Vue)  --HTTP/JSON-->  Fastify API  -->  PostgreSQL
   draws and edits                      |
   never computes results               v
                               packages/algorithms
                               (pure TypeScript, no dependencies)
```

```
apps/
  web/          Nuxt frontend
  api/          Fastify REST API
packages/
  algorithms/   Graph and scheduling algorithms (no dependencies)
  shared/       Zod schemas, types and constants shared by web and api
benchmarks/     Seeded graph generators and the benchmark runner
datasets/       Sample graphs, including the demonstration graph
load-tests/     k6 load test
docs/           Technical documentation
```

An edge `A -> B` always means **A must finish before B can begin**. See
[docs/architecture.md](docs/architecture.md) for the design and the rules that keep the algorithm
package independent.

## Setup

Requirements: Node.js >= 22.12, pnpm 12, and Docker (or any PostgreSQL 14+ reachable through
`DATABASE_URL`).

```bash
pnpm install
cp .env.example .env
pnpm db:up        # start PostgreSQL in Docker (host port 5433)
pnpm db:migrate   # create the tables
```

### Environment variables

| Variable               | Used by | Value in `.env.example`                                      | Meaning                                    |
| ---------------------- | ------- | ------------------------------------------------------------ | ------------------------------------------ |
| `NODE_ENV`             | API     | `development`                                                | `development`, `test` or `production`      |
| `API_HOST`             | API     | `0.0.0.0`                                                    | Address the API listens on                 |
| `API_PORT`             | API     | `4000`                                                       | Port the API listens on                    |
| `CORS_ORIGIN`          | API     | `http://localhost:3000`                                      | Origin of the web app, allowed by CORS     |
| `DATABASE_URL`         | API     | `postgres://graphforge:graphforge@localhost:5433/graphforge` | PostgreSQL connection string               |
| `NUXT_PUBLIC_API_BASE` | Web     | `http://localhost:4000`                                      | Address of the API, as the browser sees it |

Never commit a real `.env` file. The values in `.env.example` are for local development only.

### Running locally

In two terminals:

```bash
pnpm dev:api   # http://localhost:4000  (health check: /api/health)
pnpm dev:web   # http://localhost:3000
```

Stop the database with `pnpm db:down` (the data is kept in a Docker volume).

## Demonstration

1. Start the app as above and open http://localhost:3000.
2. Create a project, choose `datasets/demo.json` and import it: the build of a shop platform,
   41 modules and 89 dependencies.
3. Follow the walkthrough in [docs/user-guide.md](docs/user-guide.md#demonstration-walkthrough):
   introduce a circular dependency, find it, fix it, compute the critical path (88), compare
   scheduling strategies, plan an incremental rebuild and open the benchmarks.

The same walkthrough runs as an automated browser test:
`apps/web/tests/e2e/06-demonstration.spec.ts`.

## Scripts

| Command                  | What it does                                             |
| ------------------------ | -------------------------------------------------------- |
| `pnpm check`             | Format check + lint + type-check + tests                 |
| `pnpm test`              | Run all unit and integration tests (Vitest)              |
| `pnpm test:coverage`     | The same, with a coverage report per package             |
| `pnpm test:e2e`          | Build the web app and run the browser tests (Playwright) |
| `pnpm typecheck`         | Type-check every package                                 |
| `pnpm lint`              | Lint with ESLint                                         |
| `pnpm format`            | Format with Prettier                                     |
| `pnpm build`             | Production build of the web app                          |
| `pnpm benchmark`         | Measure every algorithm (several minutes)                |
| `pnpm benchmark:report`  | Rewrite `docs/benchmark-results.md` from the result file |
| `pnpm generate:datasets` | Regenerate the seeded sample graphs                      |

## Testing

725 unit and integration tests, 24 browser tests and a load test; see
[docs/testing-strategy.md](docs/testing-strategy.md) for the counts and results. GitHub Actions
runs `pnpm check` and the browser tests on every push to `main` or `develop` and on every pull
request (`.github/workflows/ci.yml`).

## Deployment

### Vercel

One Vercel project serves both the interface and the API: the Nuxt server mounts the Fastify app
at `/api/**` (`apps/web/server/api/[...path].ts`), so the browser calls the API on the same
origin. The settings are in `apps/web/vercel.json`.

1. Create a PostgreSQL database reachable from Vercel (for example Neon, or Postgres from the
   Vercel Marketplace) and copy its connection string. Prefer the pooled one.
2. Apply the migrations from your machine once: `DATABASE_URL=<connection string> pnpm db:migrate`.
3. In Vercel, import the repository and set **Root Directory** to `apps/web`. Leave the build
   settings as `vercel.json` sets them.
4. Add the environment variable `DATABASE_URL` (Production and Preview), then deploy.

Analyses run inline in the function (there is no worker pool on serverless), so very large graphs
are limited by the function's time and memory.

### Any Node.js host

To run it in production mode on any machine with Node.js and PostgreSQL:

```bash
# API
DATABASE_URL=... pnpm db:migrate
NODE_ENV=production API_PORT=4000 CORS_ORIGIN=https://your-web-origin DATABASE_URL=... \
  pnpm --filter @graphforge/api start

# Web
pnpm build
NUXT_PUBLIC_API_BASE=https://your-api-origin node apps/web/.output/server/index.mjs
```

The web app is a standard Nuxt (Nitro) server and the API a standard Node.js process.
`CORS_ORIGIN` must be the exact origin of the web app.

## Documentation

| Document                                                       | Contents                                          |
| -------------------------------------------------------------- | ------------------------------------------------- |
| [docs/user-guide.md](docs/user-guide.md)                       | How to use the app; the demonstration walkthrough |
| [docs/architecture.md](docs/architecture.md)                   | System design, monorepo structure, database       |
| [docs/algorithms.md](docs/algorithms.md)                       | Every algorithm, with worked examples             |
| [docs/complexity-analysis.md](docs/complexity-analysis.md)     | Time and space complexity, with explanations      |
| [docs/api-documentation.md](docs/api-documentation.md)         | REST endpoints, validation, responses             |
| [docs/testing-strategy.md](docs/testing-strategy.md)           | Test layers, edge cases, large graphs, load test  |
| [docs/benchmark-methodology.md](docs/benchmark-methodology.md) | How the measurements are taken, and their limits  |
| [docs/benchmark-results.md](docs/benchmark-results.md)         | The measured results (generated)                  |

## License

[MIT](LICENSE)
