<script setup lang="ts">
import type {
  CriticalPathAnalysis,
  CycleAnalysis,
  GraphEdgeInput,
  GraphHighlight,
  GraphIssueInfo,
  GraphStatistics,
  GraphValidationAnalysis,
  GraphVersionDetail,
  GraphVersionSummary,
  TopologicalSortAnalysis,
  TraversalAlgorithm,
  TraversalAnalysis,
} from '@graphforge/shared';

/** Above this size the picture is unreadable and slow, so drawing is opt-in. */
const RENDER_LIMIT = 1500;
/** Long result lists are shortened on screen. */
const LIST_LIMIT = 60;

const currentRoute = useRoute();
const graphId = computed(() => String(currentRoute.params.id));
const api = useApi();

// The stored graph and its statistics. Statistics come from the API; this
// page never computes a graph result itself.
const { data, error, status, refresh } = useAsyncData(
  () => `graph-${graphId.value}`,
  async () => {
    const [version, validation] = await Promise.all([
      api.get<GraphVersionDetail>(`/api/graphs/${graphId.value}`),
      api.post<
        GraphValidationAnalysis & { statistics: GraphStatistics; levels: string[][] | null }
      >(`/api/graphs/${graphId.value}/validate`),
    ]);
    return { version, statistics: validation.statistics, levels: validation.levels };
  },
  { server: false, lazy: true, watch: [graphId] },
);

const loading = computed(() => status.value === 'idle' || status.value === 'pending');

useHead({
  title: () => (data.value ? `Graph v${data.value.version.version} · GraphForge` : 'Graph'),
});

// --- Draft, selection --------------------------------------------------------

const draft = useGraphDraft();
const selectedNode = ref<string | null>(null);
const selectedEdge = ref<GraphEdgeInput | null>(null);
const renderLarge = ref(false);

watch(
  data,
  (loaded) => {
    if (!loaded) return;
    draft.reset(loaded.version.graph);
    selectedNode.value = null;
    selectedEdge.value = null;
    renderLarge.value = false;
    clearResult();
  },
  { immediate: true },
);

// The critical path strip under the header. Loaded on its own so the page
// does not wait for it; only an acyclic, non-empty graph has a critical path.
const criticalRoute = shallowRef<CriticalPathAnalysis | null>(null);
const routeState = ref<'loading' | 'ready' | 'cycle' | 'error' | 'empty'>('loading');
const routeError = ref<string | null>(null);

async function loadRoute() {
  const loaded = data.value;
  if (!loaded) return;
  if (!loaded.statistics.isAcyclic) {
    routeState.value = 'cycle';
    return;
  }
  if (loaded.statistics.nodeCount === 0) {
    routeState.value = 'empty';
    return;
  }
  routeState.value = 'loading';
  try {
    criticalRoute.value = await api.post<CriticalPathAnalysis>(
      `/api/graphs/${loaded.version.id}/critical-path`,
    );
    routeState.value = 'ready';
  } catch (cause) {
    routeError.value = describeError(cause);
    routeState.value = 'error';
  }
}
watch(data, () => loadRoute(), { immediate: true });

const canRender = computed(() => draft.nodes.value.length <= RENDER_LIMIT || renderLarge.value);
const selectedNodeData = computed(
  () => draft.nodes.value.find((node) => node.id === selectedNode.value) ?? null,
);

// --- Analysis ----------------------------------------------------------------

type Result =
  | { kind: 'traversal'; data: TraversalAnalysis }
  | { kind: 'topological'; data: TopologicalSortAnalysis }
  | { kind: 'cycles'; data: CycleAnalysis }
  | { kind: 'critical'; data: CriticalPathAnalysis };

const result = ref<Result | null>(null);
const running = ref<string | null>(null);
const analysisError = ref<string | null>(null);

function selectNodeFromRoute(id: string) {
  selectedEdge.value = null;
  selectedNode.value = id;
}

function clearResult() {
  result.value = null;
  analysisError.value = null;
}

// Two analyses can be in flight if a second button is clicked before the
// first answers. Only the latest request may show its result.
let runNumber = 0;

async function run(name: string, task: () => Promise<Result>) {
  const current = ++runNumber;
  running.value = name;
  analysisError.value = null;
  try {
    const answer = await task();
    if (current !== runNumber) return;
    result.value = answer;
  } catch (cause) {
    if (current !== runNumber) return;
    result.value = null;
    analysisError.value =
      cause instanceof ApiError && cause.code === 'CYCLE_DETECTED'
        ? 'This graph contains a circular dependency, so it has no critical path. Run "Find cycles" to see it.'
        : describeError(cause);
  } finally {
    if (current === runNumber) running.value = null;
  }
}

const base = computed(() => `/api/graphs/${graphId.value}`);

function runTraversal(algorithm: TraversalAlgorithm) {
  const start = selectedNode.value;
  if (start === null) return;
  return run(algorithm, async () => ({
    kind: 'traversal',
    data: await api.post<TraversalAnalysis>(`${base.value}/traverse`, { algorithm, start }),
  }));
}
const runTopological = () =>
  run('topological', async () => ({
    kind: 'topological',
    data: await api.post<TopologicalSortAnalysis>(`${base.value}/topological-sort`),
  }));
const runCycles = () =>
  run('cycles', async () => ({
    kind: 'cycles',
    data: await api.post<CycleAnalysis>(`${base.value}/cycles`),
  }));
const runCritical = () =>
  run('critical', async () => ({
    kind: 'critical',
    data: await api.post<CriticalPathAnalysis>(`${base.value}/critical-path`),
  }));

// --- Traversal playback -------------------------------------------------------
// Replays the visiting order the API returned (each node carries its `step`).
// `shown` = how many nodes are visited so far; the full result shows them all.

const shown = ref(0);
const playing = ref(false);
const SPEEDS = [
  { label: 'Slow', ms: 1200 },
  { label: 'Normal', ms: 600 },
  { label: 'Fast', ms: 200 },
];
const speed = ref(600);
let timer: ReturnType<typeof setInterval> | undefined;

const traversal = computed(() => (result.value?.kind === 'traversal' ? result.value.data : null));
const totalSteps = computed(() => traversal.value?.order.length ?? 0);
const animating = computed(() => traversal.value !== null && shown.value < totalSteps.value);

function stopPlayback() {
  playing.value = false;
  clearInterval(timer);
  timer = undefined;
}

function startTimer() {
  clearInterval(timer);
  timer = setInterval(() => {
    if (shown.value >= totalSteps.value) {
      stopPlayback();
      return;
    }
    shown.value += 1;
  }, speed.value);
}

function play() {
  if (traversal.value === null) return;
  if (shown.value >= totalSteps.value) shown.value = 1;
  playing.value = true;
  startTimer();
}

function stepBy(delta: number) {
  stopPlayback();
  shown.value = Math.min(totalSteps.value, Math.max(1, shown.value + delta));
}

function restart() {
  stopPlayback();
  shown.value = 1;
}

watch(speed, () => {
  if (playing.value) startTimer();
});

// A new traversal arrives complete; the user replays it step by step.
watch(traversal, (next) => {
  stopPlayback();
  shown.value = next?.order.length ?? 0;
});
onBeforeUnmount(stopPlayback);

/** The node the playback is at, and the node it was reached from. */
const currentVisit = computed(() => {
  const data = traversal.value;
  if (data === null || shown.value === 0) return null;
  return data.nodes.find((node) => node.step === shown.value - 1) ?? null;
});

/** What the canvas should emphasise, taken from the API result as-is. */
const highlight = computed<GraphHighlight | null>(() => {
  const current = result.value;
  if (current === null || draft.dirty.value) return null;
  if (current.kind === 'traversal' && shown.value < current.data.order.length) {
    const visited = new Set(current.data.order.slice(0, shown.value));
    return {
      nodes: [...visited],
      edges: current.data.highlight.edges.filter(
        (edge) => visited.has(edge.from) && visited.has(edge.to),
      ),
    };
  }
  if (current.kind === 'topological') {
    return current.data.hasCycle ? { nodes: current.data.unprocessed, edges: [] } : null;
  }
  if (current.kind === 'cycles' && !current.data.hasCycle) return null;
  return current.data.highlight;
});

const tone = computed(() => {
  const kind = result.value?.kind;
  if (kind === 'traversal') return 'info' as const;
  if (kind === 'critical') return 'accent' as const;
  return 'bad' as const;
});

const shorten = (ids: string[]) => ids.slice(0, LIST_LIMIT);

// --- Editing -----------------------------------------------------------------

const tab = ref<'analyse' | 'edit'>('analyse');
const editError = ref<string | null>(null);
const newNode = reactive({ id: '', duration: 1 });
const newEdge = reactive({ from: '', to: '' });
const durationInput = ref(0);

watch(selectedNodeData, (node) => {
  if (node !== null) durationInput.value = node.duration;
});

/** Runs a draft operation and shows its message if it was refused. */
function edit(outcome: string | null): boolean {
  editError.value = outcome;
  return outcome === null;
}

/**
 * The number typed into a duration field, or null if there is none. A cleared
 * number field holds an empty string, and Number('') is 0: without this check
 * an empty field was silently saved as a duration of 0.
 */
function typedDuration(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
const NO_DURATION = 'Enter a duration of 0 or more.';

function addNode() {
  const duration = typedDuration(newNode.duration);
  if (duration === null) {
    edit(NO_DURATION);
    return;
  }
  if (edit(draft.addNode(newNode.id, duration))) {
    selectedEdge.value = null;
    selectedNode.value = newNode.id.trim();
    newNode.id = '';
  }
}

function addEdge() {
  if (edit(draft.addEdge(newEdge.from, newEdge.to))) {
    newEdge.from = '';
    newEdge.to = '';
  }
}

function applyDuration() {
  if (selectedNode.value === null) return;
  const duration = typedDuration(durationInput.value);
  edit(duration === null ? NO_DURATION : draft.setDuration(selectedNode.value, duration));
}

function removeSelectedNode() {
  if (selectedNode.value !== null && edit(draft.removeNode(selectedNode.value))) {
    selectedNode.value = null;
  }
}

function removeSelectedEdge() {
  const edge = selectedEdge.value;
  if (edge !== null && edit(draft.removeEdge(edge.from, edge.to))) {
    selectedEdge.value = null;
  }
}

function discardChanges() {
  if (!data.value) return;
  draft.reset(data.value.version.graph);
  selectedNode.value = null;
  selectedEdge.value = null;
  editError.value = null;
}

const saving = ref(false);
const saveError = ref<string | null>(null);
const saveIssues = ref<GraphIssueInfo[]>([]);

async function saveAsNewVersion() {
  if (!data.value) return;
  saving.value = true;
  saveError.value = null;
  saveIssues.value = [];
  try {
    const created = await api.post<GraphVersionSummary>(
      `/api/projects/${data.value.version.projectId}/graphs`,
      draft.graph.value,
    );
    draft.dirty.value = false;
    await navigateTo(`/graphs/${created.id}`);
  } catch (cause) {
    saveError.value = describeError(cause);
    if (cause instanceof ApiError && Array.isArray(cause.details)) {
      saveIssues.value = (cause.details as GraphIssueInfo[]).slice(0, 20);
    }
  } finally {
    saving.value = false;
  }
}

function confirmLeaving() {
  if (draft.dirty.value && !window.confirm('Leave without saving your changes to this graph?')) {
    return false;
  }
}
onBeforeRouteLeave(confirmLeaving);
// Going to another version of the graph (browser Back after a save, for
// example) stays on this route, so it is an update, not a leave.
onBeforeRouteUpdate(confirmLeaving);

function downloadJson() {
  if (!data.value) return;
  const blob = new Blob([JSON.stringify(draft.graph.value, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `graph-v${data.value.version.version}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

const inputClass =
  'h-10 w-full rounded-md border border-line-strong bg-canvas px-3 text-sm hover:border-ink-faint';
</script>

<template>
  <div>
    <UiNotice v-if="error" class="mt-8" tone="bad" title="Could not load this graph">
      <p>{{ describeError(error) }}</p>
      <div class="mt-3 flex gap-2">
        <UiButton size="sm" @click="refresh()">Try again</UiButton>
        <UiButton size="sm" variant="ghost" to="/projects">Back to projects</UiButton>
      </div>
    </UiNotice>

    <PageLoading v-else-if="loading" />

    <template v-else-if="data">
      <PageHeader :title="`Graph version ${data.version.version}`">
        <template #breadcrumb>
          <NuxtLink to="/projects" class="hover:text-ink hover:underline">Projects</NuxtLink>
          <span class="mx-2 text-ink-faint" aria-hidden="true">/</span>
          <NuxtLink
            :to="`/projects/${data.version.projectId}`"
            class="hover:text-ink hover:underline"
          >
            {{ data.version.projectName }}
          </NuxtLink>
          <span class="mx-2 text-ink-faint" aria-hidden="true">/</span>
          <span aria-current="page">v{{ data.version.version }}</span>
        </template>
        <template #actions>
          <UiButton variant="ghost" @click="downloadJson">
            <UiIcon name="download" />
            Export JSON
          </UiButton>
          <UiButton :to="`/graphs/${data.version.id}/benchmark`">Benchmark</UiButton>
          <UiButton :to="`/graphs/${data.version.id}/what-if`">What-if</UiButton>
          <UiButton :to="`/graphs/${data.version.id}/optimize`"> Optimization Lab </UiButton>
        </template>
        <template #figures>
          <span title="Tasks in this version">
            <b class="text-ink">{{ formatCount(data.statistics.nodeCount) }}</b> nodes
          </span>
          <span title="Dependencies between the tasks">
            <b class="text-ink">{{ formatCount(data.statistics.edgeCount) }}</b> edges
          </span>
          <span title="Sum of all task durations: the time one worker needs">
            <b class="text-ink">{{ formatDecimal(data.statistics.totalDuration) }}</b> total work
          </span>
          <span
            :title="
              data.statistics.maxDepth === null
                ? 'Not defined for a cyclic graph'
                : 'Longest dependency chain, in edges'
            "
          >
            Maximum depth
            <b class="text-ink">{{
              data.statistics.maxDepth === null ? '–' : formatCount(data.statistics.maxDepth)
            }}</b>
          </span>
          <UiBadge v-if="draft.dirty.value" tone="warn">unsaved changes</UiBadge>
          <UiBadge v-else :tone="data.statistics.isAcyclic ? 'ok' : 'bad'">
            {{ data.statistics.isAcyclic ? 'acyclic' : 'contains cycles' }}
          </UiBadge>
        </template>
      </PageHeader>

      <CriticalStrip
        :analysis="criticalRoute"
        :state="routeState"
        :error="routeError"
        :selected="selectedNode"
        :note="
          draft.dirty.value
            ? `Drawn for the saved version ${data.version.version}, not your unsaved changes.`
            : null
        "
        @select="selectNodeFromRoute"
        @retry="loadRoute"
      />
      <p v-if="draft.dirty.value" class="mt-2 text-xs text-ink-faint">
        The figures above describe the saved version {{ data.version.version }}, not your unsaved
        changes.
      </p>

      <div class="mt-6 grid gap-6 xl:grid-cols-[1fr_24rem]">
        <!-- Graph view -->
        <div class="min-w-0">
          <ClientOnly v-if="canRender">
            <GraphCanvas
              :graph="draft.graph.value"
              :highlight="highlight"
              :tone="tone"
              :selected-node="selectedNode"
              :selected-edge="selectedEdge"
              :focus-node="animating && !draft.dirty.value ? (currentVisit?.id ?? null) : null"
              :arrangement="data.statistics.isAcyclic ? 'layered' : 'circle'"
              :levels="draft.dirty.value ? null : data.levels"
              :route="draft.dirty.value ? null : (criticalRoute?.highlight ?? null)"
              @select-node="selectedNode = $event"
              @select-edge="selectedEdge = $event"
            />
          </ClientOnly>
          <UiNotice v-else tone="info" title="This graph is large">
            <p>
              Drawing {{ formatCount(draft.nodes.value.length) }} nodes is slow and hard to read.
              Analysis works without the picture.
            </p>
            <UiButton class="mt-3" size="sm" @click="renderLarge = true">Draw it anyway</UiButton>
          </UiNotice>
        </div>

        <!-- Side panel -->
        <div class="space-y-4">
          <div
            class="flex gap-1 rounded-lg border border-line bg-signage p-1"
            role="tablist"
            aria-label="Panel"
          >
            <button
              v-for="option in ['analyse', 'edit'] as const"
              :key="option"
              type="button"
              role="tab"
              :aria-selected="tab === option"
              class="h-10 flex-1 rounded-md text-sm font-semibold capitalize transition-colors duration-150"
              :class="
                tab === option
                  ? 'bg-raised text-ink shadow-[inset_0_-2px_0_var(--color-ink)]'
                  : 'text-ink-muted hover:bg-raised hover:text-ink'
              "
              @click="tab = option"
            >
              {{ option }}
            </button>
          </div>

          <UiCard title="Selection">
            <p v-if="selectedNodeData" class="text-sm">
              Node <code class="font-mono font-semibold text-ink">{{ selectedNodeData.id }}</code>
              <span class="text-ink-muted"> · duration {{ selectedNodeData.duration }}</span>
            </p>
            <p v-else-if="selectedEdge" class="text-sm">
              Edge
              <code class="font-mono font-semibold text-ink"
                >{{ selectedEdge.from }} → {{ selectedEdge.to }}</code
              >
            </p>
            <p v-else class="text-sm text-ink-muted">Click a node or an edge in the graph.</p>
          </UiCard>

          <!-- Analyse -->
          <template v-if="tab === 'analyse'">
            <UiCard
              title="Run an algorithm"
              description="Computed by the API on the saved version."
            >
              <UiNotice v-if="draft.dirty.value" tone="warn">
                Save your changes as a new version to analyse them.
              </UiNotice>
              <div v-else class="grid grid-cols-2 gap-2">
                <UiButton
                  size="sm"
                  :disabled="selectedNode === null"
                  :loading="running === 'bfs'"
                  @click="runTraversal('bfs')"
                >
                  BFS
                </UiButton>
                <UiButton
                  size="sm"
                  :disabled="selectedNode === null"
                  :loading="running === 'dfs'"
                  @click="runTraversal('dfs')"
                >
                  DFS
                </UiButton>
                <UiButton size="sm" :loading="running === 'topological'" @click="runTopological">
                  Topological sort
                </UiButton>
                <UiButton size="sm" :loading="running === 'cycles'" @click="runCycles">
                  Find cycles
                </UiButton>
                <UiButton
                  class="col-span-2"
                  size="sm"
                  variant="primary"
                  :loading="running === 'critical'"
                  @click="runCritical"
                >
                  Critical path
                </UiButton>
                <p v-if="selectedNode === null" class="col-span-2 text-xs text-ink-faint">
                  Select a node to use it as the start of a BFS or DFS.
                </p>
              </div>
            </UiCard>

            <UiNotice v-if="analysisError" tone="bad" title="Analysis failed">
              {{ analysisError }}
            </UiNotice>

            <UiCard v-if="result && !draft.dirty.value" title="Result">
              <template #actions>
                <UiButton size="sm" variant="ghost" @click="clearResult">Clear</UiButton>
              </template>

              <div v-if="result.kind === 'traversal'" class="space-y-2 text-sm">
                <p>
                  <span class="uppercase">{{ result.data.algorithm }}</span> from
                  <code class="font-mono text-info">{{ result.data.start }}</code> reached
                  {{ formatCount(result.data.order.length) }} of
                  {{ formatCount(data.statistics.nodeCount) }} nodes.
                </p>
                <div class="rounded-md border border-line bg-signage p-3">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <UiButton
                      size="sm"
                      variant="ghost"
                      aria-label="Previous step"
                      :disabled="shown <= 1"
                      @click="stepBy(-1)"
                    >
                      <UiIcon name="previous" />
                    </UiButton>
                    <UiButton v-if="!playing" size="sm" variant="primary" @click="play">
                      <UiIcon name="play" :size="14" />
                      {{ shown >= totalSteps ? 'Play from start' : 'Play' }}
                    </UiButton>
                    <UiButton v-else size="sm" @click="stopPlayback">
                      <UiIcon name="pause" :size="14" />
                      Pause
                    </UiButton>
                    <UiButton
                      size="sm"
                      variant="ghost"
                      aria-label="Next step"
                      :disabled="shown >= totalSteps"
                      @click="stepBy(1)"
                    >
                      <UiIcon name="next" />
                    </UiButton>
                    <UiButton size="sm" variant="ghost" @click="restart">
                      <UiIcon name="restart" :size="14" />
                      Restart
                    </UiButton>
                    <label class="ml-auto text-xs text-ink-muted">
                      <span class="sr-only">Speed</span>
                      <select
                        v-model.number="speed"
                        class="h-10 rounded-md border border-line-strong bg-raised px-2.5 text-sm hover:border-ink-faint"
                      >
                        <option v-for="option in SPEEDS" :key="option.ms" :value="option.ms">
                          {{ option.label }}
                        </option>
                      </select>
                    </label>
                  </div>
                  <p
                    class="tabular mt-2 text-xs text-ink-muted"
                    role="status"
                    data-test="traversal-step"
                  >
                    Step {{ formatCount(shown) }} of {{ formatCount(totalSteps)
                    }}<template v-if="currentVisit"
                      >: visiting
                      <code class="font-mono text-info">{{ currentVisit.id }}</code>
                      <template v-if="currentVisit.parent !== null">
                        from <code class="font-mono">{{ currentVisit.parent }}</code></template
                      ><template v-if="currentVisit.level !== null">
                        (level {{ currentVisit.level }})</template
                      ></template
                    >
                  </p>
                </div>
                <p class="text-xs text-ink-muted">Visiting order</p>
                <p class="font-mono text-xs leading-5 break-words">
                  <template v-for="(id, index) in shorten(result.data.order)" :key="id"
                    ><span v-if="index > 0" class="text-ink-faint"> → </span
                    ><span :class="index < shown ? 'text-ink' : 'text-ink-faint'">{{
                      id
                    }}</span></template
                  >
                  <span v-if="result.data.order.length > LIST_LIMIT" class="text-ink-faint">
                    … +{{ result.data.order.length - LIST_LIMIT }} more
                  </span>
                </p>
              </div>

              <div v-else-if="result.kind === 'topological'" class="space-y-2 text-sm">
                <p v-if="result.data.hasCycle" class="text-bad">
                  No complete order exists: {{ formatCount(result.data.unprocessed.length) }} nodes
                  are blocked by a circular dependency (highlighted).
                </p>
                <p v-else class="text-ok">A valid execution order exists.</p>
                <p class="text-xs text-ink-muted">
                  Order ({{ formatCount(result.data.order.length) }} nodes)
                </p>
                <p class="font-mono text-xs leading-5 break-words">
                  {{ shorten(result.data.order).join(' → ') || '—' }}
                  <span v-if="result.data.order.length > LIST_LIMIT" class="text-ink-faint">
                    … +{{ result.data.order.length - LIST_LIMIT }} more
                  </span>
                </p>
              </div>

              <div v-else-if="result.kind === 'cycles'" class="space-y-2 text-sm">
                <p v-if="!result.data.hasCycle" class="text-ok">No circular dependencies.</p>
                <template v-else>
                  <p class="text-bad">
                    {{ formatCount(result.data.cyclicComponents.length) }} circular dependency
                    group(s) found.
                  </p>
                  <p class="text-xs text-ink-muted">Example cycle</p>
                  <p class="font-mono text-xs leading-5 break-words">
                    {{ (result.data.cycle ?? []).join(' → ') }}
                  </p>
                  <p class="text-xs text-ink-muted">Groups</p>
                  <ul class="space-y-1 font-mono text-xs">
                    <li
                      v-for="(component, index) in result.data.cyclicComponents.slice(0, 10)"
                      :key="index"
                      class="break-words"
                    >
                      {{ shorten(component).join(', ') }}
                    </li>
                  </ul>
                </template>
              </div>

              <div v-else class="space-y-2 text-sm">
                <p>
                  Minimum completion time:
                  <span class="tabular text-lg font-bold text-route">
                    {{ formatDecimal(result.data.projectDuration) }}
                  </span>
                </p>
                <p class="text-xs text-ink-muted">Critical path</p>
                <p class="font-mono text-xs leading-5 break-words">
                  {{ result.data.criticalPath.join(' → ') || '—' }}
                </p>
                <p class="text-xs text-ink-muted">
                  {{ formatCount(result.data.criticalTasks.length) }} task(s) have no slack.
                </p>
                <div class="max-h-64 overflow-auto rounded-md border border-line">
                  <table class="w-full text-left text-xs">
                    <thead class="sticky top-0 bg-surface text-ink-faint">
                      <tr>
                        <th class="px-2 py-1.5 font-medium">Task</th>
                        <th class="px-2 py-1.5 text-right font-medium">Start</th>
                        <th class="px-2 py-1.5 text-right font-medium">Finish</th>
                        <th class="px-2 py-1.5 text-right font-medium">Slack</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr
                        v-for="task in result.data.tasks.slice(0, 200)"
                        :key="task.id"
                        class="border-t border-line"
                        :class="{ 'font-semibold text-route': task.isCritical }"
                      >
                        <td class="px-2 py-1 font-mono">{{ task.id }}</td>
                        <td class="tabular px-2 py-1 text-right">
                          {{ formatDecimal(task.earliestStart) }}
                        </td>
                        <td class="tabular px-2 py-1 text-right">
                          {{ formatDecimal(task.earliestFinish) }}
                        </td>
                        <td class="tabular px-2 py-1 text-right">
                          {{ formatDecimal(task.slack) }}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p v-if="result.data.tasks.length > 200" class="text-xs text-ink-faint">
                  Showing the first 200 of {{ formatCount(result.data.tasks.length) }} tasks.
                </p>
              </div>
            </UiCard>
          </template>

          <!-- Edit -->
          <template v-else>
            <UiCard
              title="Edit the graph"
              description="Changes stay in your browser until you save them as a new version."
            >
              <div class="space-y-5">
                <form class="space-y-2" @submit.prevent="addNode">
                  <p class="text-xs font-medium text-ink-muted">Add a node</p>
                  <div class="grid grid-cols-[1fr_5rem] gap-2">
                    <input
                      v-model="newNode.id"
                      :class="inputClass"
                      placeholder="Node id"
                      aria-label="New node id"
                    />
                    <input
                      v-model="newNode.duration"
                      :class="inputClass"
                      type="number"
                      min="0"
                      step="any"
                      aria-label="New node duration"
                    />
                  </div>
                  <UiButton size="sm" type="submit">Add node</UiButton>
                </form>

                <form class="space-y-2" @submit.prevent="addEdge">
                  <p class="text-xs font-medium text-ink-muted">Add a dependency</p>
                  <div class="grid grid-cols-2 gap-2">
                    <input
                      v-model="newEdge.from"
                      :class="inputClass"
                      placeholder="From (first)"
                      aria-label="Edge source node id"
                    />
                    <input
                      v-model="newEdge.to"
                      :class="inputClass"
                      placeholder="To (after)"
                      aria-label="Edge target node id"
                    />
                  </div>
                  <UiButton size="sm" type="submit">Add edge</UiButton>
                </form>

                <form v-if="selectedNodeData" class="space-y-2" @submit.prevent="applyDuration">
                  <p class="text-xs font-medium text-ink-muted">
                    Selected node
                    <code class="font-mono font-semibold text-ink">{{ selectedNodeData.id }}</code>
                  </p>
                  <div class="grid grid-cols-[1fr_auto] gap-2">
                    <input
                      v-model="durationInput"
                      :class="inputClass"
                      type="number"
                      min="0"
                      step="any"
                      aria-label="Duration of the selected node"
                    />
                    <UiButton size="sm" type="submit">Set duration</UiButton>
                  </div>
                  <UiButton size="sm" variant="danger" @click="removeSelectedNode">
                    Remove node and its edges
                  </UiButton>
                </form>

                <div v-else-if="selectedEdge" class="space-y-2">
                  <p class="text-xs font-medium text-ink-muted">Selected edge</p>
                  <UiButton size="sm" variant="danger" @click="removeSelectedEdge">
                    Remove {{ selectedEdge.from }} → {{ selectedEdge.to }}
                  </UiButton>
                </div>

                <p v-if="editError" class="text-xs text-bad" role="alert">{{ editError }}</p>
              </div>
            </UiCard>

            <UiCard title="Save">
              <p class="text-xs text-ink-muted">
                {{ formatCount(draft.nodes.value.length) }} nodes ·
                {{ formatCount(draft.edges.value.length) }} edges in the draft. Version
                {{ data.version.version }} stays unchanged.
              </p>
              <UiNotice v-if="saveError" class="mt-3" tone="bad" :title="saveError">
                <ul v-if="saveIssues.length > 0" class="space-y-1 text-xs">
                  <li v-for="(issue, index) in saveIssues" :key="index">
                    <code class="font-mono text-ink">{{ issue.path }}</code> — {{ issue.message }}
                  </li>
                </ul>
                <p v-else class="text-xs">Nothing was saved.</p>
              </UiNotice>
              <div class="mt-3 flex gap-2">
                <UiButton
                  variant="primary"
                  size="sm"
                  :disabled="!draft.dirty.value"
                  :loading="saving"
                  @click="saveAsNewVersion"
                >
                  Save as new version
                </UiButton>
                <UiButton
                  size="sm"
                  variant="ghost"
                  :disabled="!draft.dirty.value"
                  @click="discardChanges"
                >
                  Discard
                </UiButton>
              </div>
            </UiCard>
          </template>
        </div>
      </div>
    </template>
  </div>
</template>
