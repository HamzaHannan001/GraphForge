<script setup lang="ts">
import type { GraphEdgeInput, GraphHighlight, GraphInput } from '@graphforge/shared';
import type { Core, ElementDefinition } from 'cytoscape';

/**
 * Draws a graph with Cytoscape.js. This component only renders: which nodes
 * and edges to emphasise is decided by the API and passed in as `highlight`.
 */
const props = withDefaults(
  defineProps<{
    graph: GraphInput;
    highlight?: GraphHighlight | null;
    /** Colour of the highlight: accent = critical path, bad = cycles, info = traversal. */
    tone?: 'accent' | 'bad' | 'info';
    selectedNode?: string | null;
    selectedEdge?: GraphEdgeInput | null;
    /** The node an animation is currently at; drawn with a halo. */
    focusNode?: string | null;
    /**
     * Layered suits acyclic graphs (prerequisites above dependants). A cycle has
     * no top, so the caller asks for a circle when the API reports one.
     */
    arrangement?: 'layered' | 'circle';
    /**
     * Dependency levels computed by the API: `levels[d]` holds the ids of the
     * nodes whose longest chain of prerequisites has d edges. When given, the
     * layered arrangement puts level d on row d, so every edge points down.
     */
    levels?: string[][] | null;
    /**
     * The critical route, drawn quietly whenever no result is highlighted, so
     * the longest chain is visible the moment the graph opens.
     */
    route?: GraphHighlight | null;
  }>(),
  {
    highlight: null,
    tone: 'accent',
    selectedNode: null,
    selectedEdge: null,
    focusNode: null,
    arrangement: 'layered',
    levels: null,
    route: null,
  },
);

const emit = defineEmits<{
  selectNode: [id: string | null];
  selectEdge: [edge: GraphEdgeInput | null];
}>();

// Cytoscape paints on a <canvas>, so it cannot read CSS variables.
// These values mirror the design tokens in assets/css/main.css.
const COLOR = {
  node: '#262b2f',
  nodeBorder: '#5b646a',
  /** Light enough to read as a line on the near-black canvas, quieter than text. */
  edge: '#8d969b',
  /** Edges touching the node under the pointer. */
  edgeNear: '#e4e6e1',
  ink: '#f2f1ec',
  inkMuted: '#b6b8b2',
  /** The critical route (--color-route). */
  accent: '#f2c230',
  bad: '#f0524a',
  info: '#4d9be6',
  selected: '#33393d',
  /** Fill of a node on the critical route: the route colour, barely there. */
  routeFill: '#3a3214',
  hoverBorder: '#c9ccc6',
};

/** Approximate width of one character of a 15px semibold Public Sans label. */
const CHAR_WIDTH = 9;

// Node and edge elements share one id namespace in Cytoscape; the prefixes
// keep a node called "e:..." from colliding with an edge.
const nodeKey = (id: string) => `n:${id}`;
const edgeKey = (edge: GraphEdgeInput) => `e:${JSON.stringify([edge.from, edge.to])}`;

const container = ref<HTMLDivElement | null>(null);
/** A cycle result is drawn in red; the legend names it while it is shown. */
const showCycleKey = computed(() => props.highlight !== null && props.tone === 'bad');
/** The legend explains the yellow route only while it is what is drawn. */
const showRouteKey = computed(
  () => props.highlight === null && props.route !== null && props.route.nodes.length > 0,
);
const failed = ref<string | null>(null);
let cy: Core | null = null;

function toElements(graph: GraphInput): ElementDefinition[] {
  return [
    ...graph.nodes.map((node) => ({
      group: 'nodes' as const,
      data: {
        id: nodeKey(node.id),
        key: node.id,
        label: `${node.id}\n${node.duration}`,
        // Pill width from the longer of the two label lines.
        width: Math.max(node.id.length, String(node.duration).length, 3) * CHAR_WIDTH,
      },
    })),
    ...graph.edges.map((edge) => ({
      group: 'edges' as const,
      data: {
        id: edgeKey(edge),
        source: nodeKey(edge.from),
        target: nodeKey(edge.to),
        from: edge.from,
        to: edge.to,
      },
    })),
  ];
}

/**
 * Space between dependency levels. Shallow graphs get room for their edges to
 * read clearly; deep ones keep tight rows so the labels stay legible once the
 * whole graph is fitted into view.
 */
const rowGap = (levelCount: number) => (levelCount <= 8 ? 100 : 64);
const COLUMN_GAP = 28;

/**
 * Positions for the layered arrangement, from the API's dependency levels
 * (see utils/layout.ts). Returns null when the levels do not describe the
 * drawn graph, for example while it has unsaved edits.
 */
function layeredLayout(): Map<string, { x: number; y: number }> | null {
  const levels = props.levels;
  if (levels === null) return null;
  const drawn = new Set(props.graph.nodes.map((node) => node.id));
  let placed = 0;
  for (const level of levels) {
    for (const id of level) {
      if (!drawn.has(id)) return null;
      placed += 1;
    }
  }
  if (placed !== drawn.size) return null;

  // Same box width as in toElements, plus the node padding.
  const boxWidth = new Map(
    props.graph.nodes.map((node) => [
      node.id,
      Math.max(node.id.length, String(node.duration).length, 3) * CHAR_WIDTH + 24,
    ]),
  );
  return layeredPositions(props.graph, levels, {
    boxWidth: (id) => boxWidth.get(id)!,
    rowGap: rowGap(levels.length),
    columnGap: COLUMN_GAP,
  });
}

function runLayout() {
  if (cy === null) return;
  const layered = props.arrangement === 'layered' ? layeredLayout() : null;
  if (props.arrangement === 'circle') {
    // The default ring is sized for the widest node and grows huge with long
    // ids; sizing it from the total width keeps labels readable once fitted.
    const total = props.graph.nodes.reduce(
      (sum, node) =>
        sum + Math.max(node.id.length, String(node.duration).length, 3) * CHAR_WIDTH + 24,
      0,
    );
    const radius = Math.max(80, (total / (2 * Math.PI)) * 1.2);
    cy.layout({ name: 'circle', radius, avoidOverlap: false, animate: false }).run();
  } else if (layered !== null) {
    cy.batch(() => {
      cy!.nodes().forEach((node) => {
        node.position(layered.get(node.data('key') as string)!);
      });
    });
  } else {
    cy.layout({
      name: 'breadthfirst',
      directed: true,
      spacingFactor: 1.1,
      padding: 24,
      animate: false,
    }).run();
  }
  cy.fit(undefined, 48);
}

function fit() {
  cy?.fit(undefined, 48);
}

/**
 * Replaces the drawn elements with the current graph. Nodes that were already
 * on screen keep their position, so an edit does not rearrange the picture.
 */
function syncElements(initial: boolean) {
  if (cy === null) return;
  const instance = cy;
  const known = new Map<string, { x: number; y: number }>();
  instance.nodes().forEach((node) => {
    known.set(node.id(), { ...node.position() });
  });
  const extent = instance.extent();
  const centre = { x: (extent.x1 + extent.x2) / 2, y: (extent.y1 + extent.y2) / 2 };

  instance.batch(() => {
    instance.elements().remove();
    instance.add(toElements(props.graph));
    if (!initial) {
      let added = 0;
      instance.nodes().forEach((node) => {
        const previous = known.get(node.id());
        if (previous !== undefined) {
          node.position(previous);
        } else {
          // New nodes appear in the middle of the view, slightly staggered.
          node.position({ x: centre.x + added * 24, y: centre.y + added * 24 });
          added += 1;
        }
      });
    }
  });
  if (initial) runLayout();
  applyClasses();
}

function applyClasses() {
  if (cy === null) return;
  const instance = cy;
  instance.batch(() => {
    instance.elements().removeClass('dim hl hl-accent hl-bad hl-info sel cur route');
    if (props.highlight === null && props.route !== null) {
      for (const id of props.route.nodes) instance.getElementById(nodeKey(id)).addClass('route');
      for (const edge of props.route.edges)
        instance.getElementById(edgeKey(edge)).addClass('route');
    }
    if (props.highlight !== null) {
      const toneClass = `hl hl-${props.tone}`;
      instance.elements().addClass('dim');
      for (const id of props.highlight.nodes) {
        instance.getElementById(nodeKey(id)).removeClass('dim').addClass(toneClass);
      }
      for (const edge of props.highlight.edges) {
        instance.getElementById(edgeKey(edge)).removeClass('dim').addClass(toneClass);
      }
    }
    if (props.selectedNode !== null) {
      instance.getElementById(nodeKey(props.selectedNode)).addClass('sel');
    }
    if (props.selectedEdge !== null) {
      instance.getElementById(edgeKey(props.selectedEdge)).addClass('sel');
    }
    if (props.focusNode !== null) {
      instance.getElementById(nodeKey(props.focusNode)).removeClass('dim').addClass('cur');
    }
  });
}

onMounted(async () => {
  try {
    // Loaded here so the library is only ever evaluated in the browser.
    const { default: cytoscape } = await import('cytoscape');
    if (container.value === null) return;
    cy = cytoscape({
      container: container.value,
      minZoom: 0.05,
      maxZoom: 3,
      style: [
        {
          selector: 'node',
          style: {
            shape: 'round-rectangle',
            'corner-radius': '18',
            width: 'data(width)',
            height: 40,
            padding: '12px',
            'background-color': COLOR.node,
            'border-width': 1.5,
            'border-color': COLOR.nodeBorder,
            label: 'data(label)',
            color: COLOR.ink,
            'font-size': 15,
            'font-weight': 600,
            'line-height': 1.25,
            'font-family': 'Public Sans, system-ui, sans-serif',
            'text-wrap': 'wrap',
            'text-valign': 'center',
            'text-halign': 'center',
            // Below this the labels are unreadable anyway; hiding them keeps the
            // shape of the graph clear until the viewer zooms in.
            'min-zoomed-font-size': 7,
          },
        },
        {
          selector: 'edge',
          style: {
            width: 1.75,
            'line-color': COLOR.edge,
            'target-arrow-color': COLOR.edge,
            'target-arrow-shape': 'triangle',
            'arrow-scale': 1.15,
            'curve-style': 'bezier',
          },
        },
        { selector: '.dim', style: { opacity: 0.4 } },
        { selector: 'node.hover', style: { 'border-color': COLOR.hoverBorder, 'border-width': 2 } },
        {
          selector: 'edge.near',
          style: {
            width: 2.75,
            'line-color': COLOR.edgeNear,
            'target-arrow-color': COLOR.edgeNear,
            'z-index': 10,
          },
        },
        {
          selector: 'node.route',
          style: {
            'border-width': 2,
            'border-color': COLOR.accent,
            'background-color': COLOR.routeFill,
          },
        },
        {
          selector: 'edge.route',
          style: {
            width: 3,
            'line-color': COLOR.accent,
            'target-arrow-color': COLOR.accent,
            'z-index': 5,
          },
        },
        {
          selector: 'node.cur',
          style: {
            'border-width': 4,
            'border-color': COLOR.info,
            'underlay-color': COLOR.info,
            'underlay-opacity': 0.35,
            'underlay-padding': 8,
          },
        },
        { selector: 'node.hl', style: { 'border-width': 2.5 } },
        { selector: 'edge.hl', style: { width: 3 } },
        { selector: 'node.hl-accent', style: { 'border-color': COLOR.accent } },
        { selector: 'node.hl-bad', style: { 'border-color': COLOR.bad } },
        { selector: 'node.hl-info', style: { 'border-color': COLOR.info } },
        {
          selector: 'edge.hl-accent',
          style: { 'line-color': COLOR.accent, 'target-arrow-color': COLOR.accent },
        },
        {
          selector: 'edge.hl-bad',
          style: { 'line-color': COLOR.bad, 'target-arrow-color': COLOR.bad },
        },
        {
          selector: 'edge.hl-info',
          style: { 'line-color': COLOR.info, 'target-arrow-color': COLOR.info },
        },
        {
          selector: 'node.sel',
          style: {
            'border-width': 2.5,
            'border-color': COLOR.ink,
            'background-color': COLOR.selected,
          },
        },
        {
          selector: 'edge.sel',
          style: { width: 3, 'line-color': COLOR.ink, 'target-arrow-color': COLOR.ink },
        },
      ],
    });

    // Hover feedback: a lighter outline and a pointer, so nodes read as clickable.
    // Hovering a node also lights up its arrows, so its prerequisites and
    // dependants can be read without clicking.
    cy.on('mouseover', 'node', (event) => {
      event.target.addClass('hover');
      event.target.connectedEdges().addClass('near');
      if (container.value) container.value.style.cursor = 'pointer';
    });
    cy.on('mouseout', 'node', (event) => {
      event.target.removeClass('hover');
      event.target.connectedEdges().removeClass('near');
      if (container.value) container.value.style.cursor = '';
    });
    cy.on('tap', (event) => {
      if (event.target === cy) {
        emit('selectNode', null);
        emit('selectEdge', null);
      }
    });
    cy.on('tap', 'node', (event) => {
      emit('selectEdge', null);
      emit('selectNode', event.target.data('key') as string);
    });
    cy.on('tap', 'edge', (event) => {
      emit('selectNode', null);
      emit('selectEdge', {
        from: event.target.data('from') as string,
        to: event.target.data('to') as string,
      });
    });

    syncElements(true);
  } catch (cause) {
    failed.value = cause instanceof Error ? cause.message : 'The graph view failed to start.';
  }
});

onBeforeUnmount(() => {
  cy?.destroy();
  cy = null;
});

watch(
  () => props.graph,
  () => syncElements(false),
);
watch(
  () => [
    props.highlight,
    props.tone,
    props.selectedNode,
    props.selectedEdge,
    props.focusNode,
    props.route,
  ],
  () => applyClasses(),
);
</script>

<template>
  <div
    class="graph-canvas relative h-[38rem] overflow-hidden rounded-xl border border-line bg-[#101314]"
  >
    <!-- Sized with h-full, not absolute positioning: Cytoscape sets `position: relative` on its container. -->
    <div ref="container" class="h-full w-full" role="img" aria-label="Dependency graph" />
    <p v-if="failed" class="absolute inset-x-0 top-4 text-center text-sm text-bad" role="alert">
      {{ failed }}
    </p>
    <div class="absolute top-3 right-3 flex gap-2">
      <UiButton size="sm" title="Zoom to show the whole graph" @click="fit">Fit</UiButton>
      <UiButton size="sm" title="Put every node back in its layered position" @click="runLayout">
        Re-arrange
      </UiButton>
    </div>
    <!-- How to read the picture: shapes and colours explained in place. -->
    <ul
      class="pointer-events-none absolute bottom-3 left-3 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-line bg-signage/90 px-3 py-1.5 text-xs text-ink-muted"
      aria-label="Legend"
    >
      <li class="flex items-center gap-2">
        <span
          class="grid h-5 min-w-9 place-items-center rounded-md border border-[#5b646a] bg-[#262b2f] px-1 text-[0.625rem] leading-none font-semibold text-ink"
          aria-hidden="true"
          >A 3</span
        >
        task and its duration
      </li>
      <li class="flex items-center gap-2">
        <svg width="26" height="8" viewBox="0 0 26 8" aria-hidden="true">
          <path d="M0 4h19" stroke="#8d969b" stroke-width="1.75" />
          <path d="M18 0l8 4-8 4z" fill="#8d969b" />
        </svg>
        must finish before
      </li>
      <li v-if="showRouteKey" class="flex items-center gap-2">
        <span class="h-[3px] w-6 rounded-full bg-route" aria-hidden="true" />
        critical path (sets the finish time)
      </li>
      <li v-if="showCycleKey" class="flex items-center gap-2">
        <span class="h-[3px] w-6 rounded-full bg-bad" aria-hidden="true" />
        circular dependency
      </li>
    </ul>
    <p
      class="pointer-events-none absolute top-3 left-3 rounded-md bg-signage/85 px-2.5 py-1 text-xs text-ink-faint"
    >
      Hover a task to trace its arrows · scroll to zoom · drag to pan
    </p>
  </div>
</template>

<style scoped>
/* A faint dot grid gives the canvas a sense of space without competing with the graph. */
.graph-canvas {
  background-image: radial-gradient(circle, #23282b 1px, transparent 1.2px);
  background-size: 22px 22px;
}
</style>
