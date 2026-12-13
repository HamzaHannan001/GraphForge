# Complexity Analysis

Notation: `V` = number of vertices, `E` = number of edges, `deg(v)` = out-degree of vertex `v`.

"Average" refers to the expected cost of hash-table operations (`Map` / `Set`). In the worst
case a hash table can degrade to O(n) per operation; JavaScript engines make this practically
unreachable for string keys, and all bounds below are stated for the average case unless noted.

This document covers only algorithms that are implemented. Practical performance observations
will be added from real benchmark runs; no measurements are quoted before they exist.

## 1. Graph representation (adjacency list)

Space: **O(V + E)** - one map entry and one duration per vertex, one set entry per edge.

| Operation                   | Time         | Specification target | Why                                                                                 |
| --------------------------- | ------------ | -------------------- | ----------------------------------------------------------------------------------- |
| `addVertex`                 | O(1) average | O(1) average         | One hash insert into each of two maps                                               |
| `addEdge`                   | O(1) average | O(1) average         | Two hash lookups for the endpoints, one for the duplicate check, one insert         |
| `hasEdge`                   | O(1) average | O(deg)               | Hash lookup in the source's neighbour set; no scan                                  |
| `getNeighbours`             | O(deg(v))    | O(deg)               | Copies the neighbour set into a new array                                           |
| `removeEdge`                | O(1) average | -                    | Hash delete in the source's neighbour set                                           |
| `removeVertex`              | O(V) average | O(V + E)             | One hash delete attempt in each of the other V - 1 neighbour sets                   |
| `hasVertex`                 | O(1) average | -                    | Hash lookup                                                                         |
| `outDegree`                 | O(1)         | -                    | Size of the neighbour set                                                           |
| `getDuration`/`setDuration` | O(1) average | -                    | Hash lookup / update                                                                |
| `vertexCount`/`edgeCount`   | O(1)         | -                    | Map size / incrementally maintained counter                                         |
| `vertices`                  | O(V)         | -                    | Copies the key set                                                                  |
| `edges` / `toData`          | O(V + E)     | -                    | Visits every vertex and every edge once                                             |
| `reverse`                   | O(V + E)     | -                    | Re-inserts every vertex and every edge once; O(V + E) extra space for the new graph |

### Why some operations beat the specification target

The specification's targets describe a classic adjacency list whose neighbour collections are
arrays: checking for an edge scans `deg(v)` entries, and removing a vertex scans all `E` entries
to find incoming edges. Using a hash set per vertex removes both scans. `removeVertex` no longer
depends on `E` at all: it performs exactly one O(1) delete attempt per remaining vertex.

The price is memory: a hash set has a larger constant factor per entry than a packed array. The
asymptotic space is unchanged at O(V + E).

### Best / worst cases

- `removeVertex` is Theta(V) in every case, because every other neighbour set is checked whether
  or not it contains the vertex. Maintaining a second, reversed adjacency map would reduce it to
  O(deg_in + deg_out) but double the memory and the work of every edge mutation; vertex removal
  is rare (interactive editing only), so that trade was not made.
- `getNeighbours` is Theta(deg(v)); for a vertex with no dependents it is O(1).

## Graph validation

`validateGraphData`: **O(V + E) average time, O(V + E) auxiliary space.**

- Node pass: V iterations, each with O(1) hash operations on the id set.
- Edge pass: E iterations, each with two O(1) id lookups and one O(1) lookup/insert in the
  per-source set of seen targets.
- Auxiliary space: the id set holds up to V entries; the seen-edge sets hold up to E entries.

Best case equals worst case: every node and edge is always examined, because the function
reports all problems rather than stopping at the first.

`buildGraph`: validation plus V `addVertex` and E `addEdge` calls, so **O(V + E) average**.
