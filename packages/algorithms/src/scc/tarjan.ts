import type { Graph } from '../graph/graph';
import type { VertexId } from '../graph/types';

export interface SccResult {
  /**
   * Every strongly connected component. Each vertex appears in exactly one
   * component; inside a component vertices are in DFS discovery order.
   *
   * Components come out in *reverse topological order* of the component
   * graph: if any edge leads from component X to component Y, then Y is listed
   * before X. (A component is completed only after everything it can reach.)
   */
  readonly components: VertexId[][];
  /** Index into `components` for every vertex. */
  readonly componentOf: Map<VertexId, number>;
  /**
   * The components that contain a cycle: more than one vertex, or a single
   * vertex with a self-loop. Together they hold every vertex that takes part
   * in any circular dependency. Empty exactly when the graph is acyclic.
   */
  readonly cyclicComponents: VertexId[][];
}

interface Frame {
  readonly vertex: VertexId;
  readonly neighbours: readonly VertexId[];
  next: number;
}

/**
 * Tarjan's strongly connected components algorithm.
 *
 * A strongly connected component (SCC) is a maximal set of vertices in which
 * every vertex can reach every other vertex. For a dependency graph, an SCC
 * with more than one task is a knot of tasks that all (transitively) depend
 * on each other - none of them can ever be built first.
 *
 * The algorithm is a single depth-first search that maintains, per vertex:
 *
 *  - index:    the order in which the vertex was discovered (0, 1, 2, ...)
 *  - low-link: the smallest index reachable from the vertex using tree edges
 *              followed by at most one edge to a vertex still on the stack
 *  - a stack of vertices that have been discovered but not yet assigned to a
 *    component, with an on-stack flag for O(1) membership tests
 *
 * Processing an edge v -> w:
 *
 *  - w undiscovered: explore w first; when it returns,
 *        low[v] = min(low[v], low[w])
 *  - w on the stack: w belongs to the component being built, so
 *        low[v] = min(low[v], index[w])
 *  - w discovered but not on the stack: w is already in a finished component;
 *    the edge leads out of the current component and is ignored
 *
 * When all edges of v are done and low[v] === index[v], nothing reachable from
 * v leads back above v, so v is the *root* of a component: every vertex above
 * v on the stack (and v itself) forms one SCC and is popped off.
 *
 * Iterative with an explicit DFS stack, so deep graphs cannot overflow the
 * call stack. (This DFS stack is separate from Tarjan's component stack.)
 *
 * Time: O(V + E) - each vertex is discovered once, pushed and popped from the
 *       component stack once, and each edge is examined once.
 * Auxiliary space: O(V) for the index, low-link and on-stack data and the
 *       component stack; the explicit DFS stack is O(V + E) in the worst case
 *       (it holds the neighbour lists of the vertices on the current path).
 */
export function tarjanScc(graph: Graph): SccResult {
  const index = new Map<VertexId, number>();
  const lowLink = new Map<VertexId, number>();
  const onStack = new Set<VertexId>();
  const componentStack: VertexId[] = [];
  const dfsStack: Frame[] = [];

  const components: VertexId[][] = [];
  const componentOf = new Map<VertexId, number>();
  const cyclicComponents: VertexId[][] = [];

  let nextIndex = 0;

  const discover = (vertex: VertexId): void => {
    index.set(vertex, nextIndex);
    lowLink.set(vertex, nextIndex);
    nextIndex += 1;
    componentStack.push(vertex);
    onStack.add(vertex);
    dfsStack.push({ vertex, neighbours: graph.getNeighbours(vertex), next: 0 });
  };

  for (const root of graph.vertices()) {
    if (index.has(root)) continue;
    discover(root);

    while (dfsStack.length > 0) {
      const frame = dfsStack[dfsStack.length - 1]!;
      const vertex = frame.vertex;

      if (frame.next < frame.neighbours.length) {
        const neighbour = frame.neighbours[frame.next]!;
        frame.next += 1;
        if (!index.has(neighbour)) {
          discover(neighbour);
        } else if (onStack.has(neighbour)) {
          lowLink.set(vertex, Math.min(lowLink.get(vertex)!, index.get(neighbour)!));
        }
        continue;
      }

      // All edges of `vertex` have been explored.
      dfsStack.pop();

      if (lowLink.get(vertex) === index.get(vertex)) {
        // `vertex` is the root of a component: pop the component off the stack.
        const component: VertexId[] = [];
        let member: VertexId;
        do {
          member = componentStack.pop()!;
          onStack.delete(member);
          component.push(member);
        } while (member !== vertex);
        component.reverse(); // discovery order, root first

        const componentIndex = components.length;
        for (const id of component) {
          componentOf.set(id, componentIndex);
        }
        components.push(component);
        if (component.length > 1 || graph.hasEdge(vertex, vertex)) {
          cyclicComponents.push(component);
        }
      }

      // The equivalent of returning from the recursive call: pass the
      // low-link up to the vertex this one was discovered from.
      const parent = dfsStack[dfsStack.length - 1];
      if (parent !== undefined) {
        lowLink.set(parent.vertex, Math.min(lowLink.get(parent.vertex)!, lowLink.get(vertex)!));
      }
    }
  }

  return { components, componentOf, cyclicComponents };
}
