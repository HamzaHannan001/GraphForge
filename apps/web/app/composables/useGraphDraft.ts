import {
  MAX_DURATION,
  graphNodeInputSchema,
  type GraphEdgeInput,
  type GraphInput,
  type GraphNodeInput,
} from '@graphforge/shared';

/**
 * An editable copy of a stored graph version.
 *
 * Stored versions are immutable, so editing happens on this in-memory draft
 * and "save" sends the whole draft to the API, which creates the next version.
 *
 * Every operation returns `null` on success or a message explaining why it was
 * refused. These checks only keep the draft tidy while editing; the API
 * validates the document again when it is saved.
 */
export function useGraphDraft() {
  const nodes = ref<GraphNodeInput[]>([]);
  const edges = ref<GraphEdgeInput[]>([]);
  const dirty = ref(false);

  const graph = computed<GraphInput>(() => ({ nodes: nodes.value, edges: edges.value }));

  function reset(source: GraphInput) {
    nodes.value = source.nodes.map((node) => ({ ...node }));
    edges.value = source.edges.map((edge) => ({ ...edge }));
    dirty.value = false;
  }

  const hasNode = (id: string) => nodes.value.some((node) => node.id === id);

  function addNode(id: string, duration: number): string | null {
    const parsed = graphNodeInputSchema.safeParse({ id, duration });
    if (!parsed.success) return parsed.error.issues[0]?.message ?? 'Invalid node';
    if (hasNode(parsed.data.id)) return `A node with id "${parsed.data.id}" already exists.`;
    nodes.value = [...nodes.value, parsed.data];
    dirty.value = true;
    return null;
  }

  function setDuration(id: string, duration: number): string | null {
    if (!Number.isFinite(duration) || duration < 0 || duration > MAX_DURATION) {
      return 'Duration must be a number from 0 to 1,000,000,000.';
    }
    if (!hasNode(id)) return `Node "${id}" does not exist.`;
    nodes.value = nodes.value.map((node) => (node.id === id ? { ...node, duration } : node));
    dirty.value = true;
    return null;
  }

  /** Removes a node together with every edge that starts or ends at it. */
  function removeNode(id: string): string | null {
    if (!hasNode(id)) return `Node "${id}" does not exist.`;
    nodes.value = nodes.value.filter((node) => node.id !== id);
    edges.value = edges.value.filter((edge) => edge.from !== id && edge.to !== id);
    dirty.value = true;
    return null;
  }

  function addEdge(from: string, to: string): string | null {
    const source = from.trim();
    const target = to.trim();
    if (!hasNode(source)) return `Node "${source}" does not exist.`;
    if (!hasNode(target)) return `Node "${target}" does not exist.`;
    if (edges.value.some((edge) => edge.from === source && edge.to === target)) {
      return `The edge ${source} → ${target} already exists.`;
    }
    edges.value = [...edges.value, { from: source, to: target }];
    dirty.value = true;
    return null;
  }

  function removeEdge(from: string, to: string): string | null {
    const remaining = edges.value.filter((edge) => !(edge.from === from && edge.to === to));
    if (remaining.length === edges.value.length) return 'That edge does not exist.';
    edges.value = remaining;
    dirty.value = true;
    return null;
  }

  return {
    nodes,
    edges,
    graph,
    dirty,
    reset,
    addNode,
    setDuration,
    removeNode,
    addEdge,
    removeEdge,
  };
}
