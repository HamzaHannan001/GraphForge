# GraphForge

**Understand Dependencies. Eliminate Bottlenecks. Optimize Execution.**

GraphForge is a dependency intelligence and build optimization platform. It analyses directed
dependency graphs with hand-written graph algorithms to answer questions such as: in what order
must modules be processed, are there circular dependencies, which modules delay completion, what
can run in parallel, and what must be rebuilt when one module changes.

GraphForge is an analysis and simulation tool. It does not compile software or replace build
systems such as npm, Maven or Gradle.

> **Project status: tested end to end (Day 18 of 21).** Implemented: the graph engine (BFS, DFS,
> topological sorting, cycle detection, Tarjan's SCC, critical path), four task schedulers with
> simulation metrics, incremental rebuild analysis, PostgreSQL persistence with immutable graph
> versions, the REST API, and a web app with a dashboard, projects, an interactive graph view and
> an Optimization Lab (strategy comparison, Gantt timeline, worker scaling), and measured
> benchmarks of every algorithm (`docs/benchmark-results.md`, with charts and CSV export in the
> app), and what-if analysis that compares two build configurations. It is covered by 683 unit and
> integration tests, 20 browser tests and a load test (`docs/testing-strategy.md`). CI/CD and
> deployment are not implemented yet.

## Tech stack

TypeScript · Nuxt 3 / Vue 3 · Fastify · PostgreSQL + Drizzle ORM · Zod · Tailwind CSS ·
Cytoscape.js · Apache ECharts · Vitest · pnpm workspaces

## Repository layout

```
apps/
  web/          Nuxt frontend
  api/          Fastify REST API
packages/
  algorithms/   Graph + scheduling algorithms (no dependencies)
  shared/       Zod schemas, types and constants shared by web and api
benchmarks/     Seeded graph generators and the benchmark runner (`pnpm benchmark`)
datasets/       Generated sample graphs (see datasets/README.md)
docs/           Technical documentation
```

See [docs/architecture.md](docs/architecture.md) for the design and the rules that keep the
algorithm package independent.

## Getting started

Requirements: Node.js >= 22.12 and pnpm 12.

Requirements for the database: Docker (or any PostgreSQL 14+ reachable through `DATABASE_URL`).

```bash
pnpm install
cp .env.example .env
pnpm db:up        # start PostgreSQL in Docker (host port 5433)
pnpm db:migrate   # create the tables
```

Run the two apps in separate terminals:

```bash
pnpm dev:api   # http://localhost:4000  (health check: /api/health)
pnpm dev:web   # http://localhost:3000
```

## Scripts

| Command                 | What it does                                             |
| ----------------------- | -------------------------------------------------------- |
| `pnpm test`             | Run all unit and integration tests (Vitest)              |
| `pnpm test:coverage`    | The same, with a coverage report per package             |
| `pnpm test:e2e`         | Build the web app and run the browser tests (Playwright) |
| `pnpm typecheck`        | Type-check every package                                 |
| `pnpm lint`             | Lint with ESLint                                         |
| `pnpm format`           | Format with Prettier                                     |
| `pnpm format:check`     | Verify formatting without changing files                 |
| `pnpm build`            | Production build of the web app                          |
| `pnpm check`            | Format check + lint + type-check + tests                 |
| `pnpm benchmark`        | Measure every algorithm (several minutes)                |
| `pnpm benchmark:report` | Rewrite `docs/benchmark-results.md` from the result file |

## Environment variables

Documented in [.env.example](.env.example). Never commit a real `.env` file.

## License

[MIT](LICENSE)
