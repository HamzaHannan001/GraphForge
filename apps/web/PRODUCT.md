# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- Primary: the student team presenting GraphForge as a Design and Analysis of Algorithms semester project, and the examiners watching the demonstration and viva.
- Situation: shown both on a projector or shared screen in a lit room, read from a distance, and used close up on a laptop. Screens must stay readable at a distance and still efficient at arm's length.
- Job: import a dependency graph, run the analyses, and show each algorithm working on real data.

## Product Purpose

GraphForge analyses directed build dependency graphs with hand-written graph algorithms: BFS and DFS with step-by-step replay, topological sort (Kahn and DFS), cycle detection, strongly connected components (Tarjan), critical path analysis, list scheduling on 1 to 64 workers with four strategies, incremental rebuild planning, what-if analysis, version comparison and measured benchmarks.

Success: after one minute, an examiner remembers the algorithms at work (the graph, the traversal replay, the critical path, the schedule), not the chrome around them.

## Positioning

Every algorithm is written by hand in a dependency-free package and verified by proof, tests and benchmarks; the web app only draws results the API computes. It is an analysis and simulation tool, not a build system.

## Operating Context

- Local app: Nuxt web app on port 3000, Fastify API on 4000, PostgreSQL in Docker.
- Demonstration dataset: `datasets/demo.json` (a shop platform, 41 modules, 89 dependencies); spec example graph DB, AUTH, DASH, ANALYTICS, REPORT.
- Graphs are imported as JSON; every import or saved edit is an immutable version.

## Capabilities and Constraints

- Pages: Dashboard, Projects list, Project page (versions, import, edit, delete, compare versions), Graph workspace (canvas, analyses, editing, traversal replay), Optimization Lab, What-if (with saved scenarios), Version compare, per-graph Benchmark, Benchmarks.
- Must stay: every feature and flow, and the current page structure and order. Redesign changes look and usability only.
- The frontend never computes algorithm results.
- Playwright end-to-end tests rely on existing labels, roles and `data-test` attributes.
- Graphs above 1,500 nodes are analysed but drawn only on request.
- User accounts and public deployment are out of scope.

## Brand Commitments

- Name: GraphForge.
- Dark interface (user requirement). No purple and no neon colours (user requirement).
- Usability must follow Jakob Nielsen's 10 usability heuristics (user requirement).

## Evidence on Hand

- Real benchmark results: `benchmarks/results/benchmark-results.json`, `docs/benchmark-results.md`.
- Real datasets in `datasets/`.
- No testimonials, users or deployment claims exist; none may be invented.

## Product Principles

1. The algorithm is the subject: graphs, orders, paths and schedules get the space; chrome recedes.
2. Every result shows its evidence: numbers sit next to the graph or chart that proves them.
3. Always tell the user what is happening, what went wrong and how to recover.
4. Readable from the back of a room, efficient at arm's length.

## Accessibility & Inclusion

- WCAG AA contrast on the dark ground; keyboard operable with visible focus; respects reduced motion.
