# Sample datasets

These files are **generated**, not hand-written. Do not edit them; change the parameters in
`benchmarks/generators/datasets.ts` and run:

```bash
pnpm generate:datasets
```

Generation is seeded, so the output is identical on every machine. A test
(`benchmarks/generators/dag.test.ts`) fails if a file on disk differs from what its generator
produces.

| File          | Nodes |  Edges | Cyclic | Seed | Notes                                                       |
| ------------- | ----: | -----: | ------ | ---: | ----------------------------------------------------------- |
| `small.json`  |   100 |    250 | No     |    1 |                                                             |
| `medium.json` | 1,000 |  3,000 | No     |    2 |                                                             |
| `large.json`  | 5,000 | 15,000 | No     |    3 |                                                             |
| `cyclic.json` |   100 |    261 | Yes    |    4 | 250 random forward edges + 3 planted cycles (3, 4, 5 nodes) |

Format (an edge `from -> to` means `from` must finish before `to` can begin):

```json
{
  "nodes": [{ "id": "M0000", "duration": 5 }],
  "edges": [{ "from": "M0000", "to": "M0001" }]
}
```

## How the graphs are built

- **Acyclic graphs:** nodes are numbered and every edge goes from a lower number to a higher
  number, so the numbering is a topological order and no cycle can exist.
- **Cyclic graph:** an acyclic graph plus planted cycles. Each cycle uses consecutive nodes
  `i -> i+1 -> ... -> i+k-1` and one back edge `i+k-1 -> i`. In `cyclic.json` the cycles start
  at `M0000` (3 nodes), `M0033` (4 nodes) and `M0066` (5 nodes).
- Durations are integers from 1 to 20.

The larger benchmark sizes from the specification (10,000 and 25,000 nodes) are generated on
demand by the benchmark runner instead of being committed.

## Demonstration graph

`demo.json` is the one file here that is written by hand: the build of a shop platform with 41
modules and 89 dependencies, from `config` to `release`. Durations are minutes. It is the graph
used for the demonstration (see `docs/user-guide.md`) and by the browser test
`apps/web/tests/e2e/06-demonstration.spec.ts`.

| Figure                  | Value                                                                                                                                                |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Total work (one worker) | 309                                                                                                                                                  |
| Critical path length    | 88                                                                                                                                                   |
| Critical path           | config, logger, db-client, db-migrations, orm-models, catalog-service, pricing-service, cart-service, order-service, api-gateway, e2e-tests, release |
| Longest chain, in edges | 12                                                                                                                                                   |
