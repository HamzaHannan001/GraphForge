<script setup lang="ts">
import {
  MAX_WORKERS,
  type CriticalPathAnalysis,
  type GraphStatistics,
  type GraphValidationAnalysis,
  type GraphVersionDetail,
  type IncrementalAnalysis,
  type ScalingAnalysis,
  type SchedulingStrategyId,
  type SimulationAnalysis,
} from '@graphforge/shared';

/** Ranges offered for the scaling chart (1 to N workers). */
const SCALING_RANGES = [8, 16, 32, MAX_WORKERS];
const LIST_LIMIT = 60;

const route = useRoute();
const graphId = computed(() => String(route.params.id));
const api = useApi();

const { data, error, status, refresh } = useAsyncData(
  () => `lab-${graphId.value}`,
  async () => {
    const [version, validation] = await Promise.all([
      api.get<GraphVersionDetail>(`/api/graphs/${graphId.value}`),
      api.post<GraphValidationAnalysis & { statistics: GraphStatistics }>(
        `/api/graphs/${graphId.value}/validate`,
      ),
    ]);
    return { version, statistics: validation.statistics };
  },
  { server: false, lazy: true, watch: [graphId] },
);

const loading = computed(() => status.value === 'idle' || status.value === 'pending');
const canSchedule = computed(
  () => data.value !== undefined && data.value !== null && data.value.statistics.isAcyclic,
);

useHead({ title: 'Optimization Lab · GraphForge' });

// --- Simulation ----------------------------------------------------------------

const workers = ref(4);
const workersValid = computed(
  () => Number.isInteger(workers.value) && workers.value >= 1 && workers.value <= MAX_WORKERS,
);

const simulation = ref<SimulationAnalysis | null>(null);
const simulating = ref(false);
const simulationError = ref<string | null>(null);
const selected = ref<SchedulingStrategyId>('critical-path-first');
let requestNumber = 0;

async function simulate() {
  if (!canSchedule.value || !workersValid.value) return;
  const current = ++requestNumber;
  simulating.value = true;
  simulationError.value = null;
  try {
    const result = await api.post<SimulationAnalysis>(`/api/graphs/${graphId.value}/simulate`, {
      workers: workers.value,
    });
    // A slower, older request must not overwrite a newer answer.
    if (current !== requestNumber) return;
    simulation.value = result;
    selected.value = result.best;
  } catch (cause) {
    if (current !== requestNumber) return;
    simulation.value = null;
    simulationError.value = describeError(cause);
  } finally {
    if (current === requestNumber) simulating.value = false;
  }
}

// The scaling chart covers every worker count, so it does not depend on the
// count being viewed. It is requested once: on a large graph it costs far more
// than one simulation (48 schedules instead of 4).
const scaling = ref<ScalingAnalysis | null>(null);
const scalingError = ref<string | null>(null);
const scalingLimit = ref(16);
/** The range the shown chart was computed for (the selection may be newer). */
const scalingShown = ref(16);
const scalingBusy = ref(false);
let scalingRequest = 0;

async function loadScaling() {
  const id = graphId.value;
  const upTo = scalingLimit.value;
  const current = ++scalingRequest;
  // The previous chart stays visible until the new one arrives.
  scalingBusy.value = true;
  scalingError.value = null;
  try {
    const result = await api.post<ScalingAnalysis>(`/api/graphs/${id}/scaling`, { upTo });
    if (current !== scalingRequest || id !== graphId.value) return;
    scaling.value = result;
    scalingShown.value = upTo;
  } catch (cause) {
    if (current !== scalingRequest || id !== graphId.value) return;
    scaling.value = null;
    scalingError.value = describeError(cause);
  } finally {
    if (current === scalingRequest) scalingBusy.value = false;
  }
}

watch(scalingLimit, () => {
  if (canSchedule.value) void loadScaling();
});
watch(graphId, () => {
  scaling.value = null;
});

// Zero-slack tasks, marked on the timeline. They do not depend on the worker count.
const criticalTasks = ref<string[]>([]);

async function loadCriticalTasks() {
  const id = graphId.value;
  criticalTasks.value = [];
  try {
    const result = await api.post<CriticalPathAnalysis>(`/api/graphs/${id}/critical-path`);
    if (id === graphId.value) criticalTasks.value = result.criticalTasks;
  } catch {
    // Only decoration: the timeline is still correct without the marks.
  }
}

// Task search on the timeline.
const taskQuery = ref('');
const SEARCH_LIST_LIMIT = 8;
const taskMatches = computed(() => {
  const needle = taskQuery.value.trim().toLowerCase();
  const tasks = selectedResult.value?.tasks ?? [];
  if (needle === '') return [];
  return tasks.filter((task) => task.id.toLowerCase().includes(needle));
});
const criticalOnTimeline = computed(() => {
  const set = new Set(criticalTasks.value);
  return (selectedResult.value?.tasks ?? []).filter((task) => set.has(task.id)).length;
});

watch(
  canSchedule,
  (ready) => {
    if (!ready) return;
    void simulate();
    void loadScaling();
    void loadCriticalTasks();
  },
  { immediate: true },
);

let debounce: ReturnType<typeof setTimeout> | undefined;
watch(workers, () => {
  clearTimeout(debounce);
  debounce = setTimeout(simulate, 300);
});
onBeforeUnmount(() => clearTimeout(debounce));

const selectedResult = computed(
  () => simulation.value?.results.find((result) => result.strategy === selected.value) ?? null,
);

/** Results with the smallest makespan (there can be several). */
const shortest = computed(() => {
  const results = simulation.value?.results ?? [];
  const minimum = Math.min(...results.map((result) => result.metrics.makespan));
  // Equal makespans can differ in the last bit when their tasks ran in a
  // different order (0.1 + 0.2 + 0.3 against 0.3 + 0.2 + 0.1); both are shortest.
  const same = (value: number) => Math.abs(value - minimum) <= 1e-12 * Math.abs(minimum);
  return new Set(results.filter((r) => same(r.metrics.makespan)).map((r) => r.strategy));
});

/** The bound for the requested worker count (the sequential result uses one worker). */
const parallelBound = computed(() => {
  const results = simulation.value?.results ?? [];
  const parallel = results.find((result) => result.strategy !== 'sequential') ?? results[0];
  return parallel?.metrics.lowerBound ?? 0;
});

const barScale = computed(() =>
  Math.max(0, ...(simulation.value?.results ?? []).map((result) => result.metrics.makespan)),
);
const share = (value: number) => (barScale.value > 0 ? (value / barScale.value) * 100 : 0);

// The API leaves out the sequential strategy: it always uses one worker, so its line would be flat.
const scalingSeries = computed(() => scaling.value?.series ?? []);

const formatPercent = (fraction: number) => `${formatDecimal(fraction * 100)}%`;

// --- Incremental rebuild --------------------------------------------------------

const changedInput = ref('');
const changed = ref<string[]>([]);
const incremental = ref<IncrementalAnalysis | null>(null);
const incrementalBusy = ref(false);
const incrementalError = ref<string | null>(null);

const nodeIds = computed(() => data.value?.version.graph.nodes.map((node) => node.id) ?? []);
const knownIds = computed(() => new Set(nodeIds.value));

function addChanged() {
  const id = changedInput.value.trim();
  incrementalError.value = null;
  if (id === '') return;
  if (!knownIds.value.has(id)) {
    incrementalError.value = `"${id}" is not a node of this graph.`;
    return;
  }
  if (!changed.value.includes(id)) changed.value = [...changed.value, id];
  changedInput.value = '';
}

function removeChanged(id: string) {
  changed.value = changed.value.filter((entry) => entry !== id);
}

let incrementalNumber = 0;

async function analyseChange() {
  if (changed.value.length === 0 || !workersValid.value) return;
  const current = ++incrementalNumber;
  incrementalBusy.value = true;
  incrementalError.value = null;
  try {
    const answer = await api.post<IncrementalAnalysis>(`/api/graphs/${graphId.value}/incremental`, {
      changed: changed.value,
      workers: workers.value,
      strategy: selected.value,
    });
    if (current !== incrementalNumber) return;
    incremental.value = answer;
  } catch (cause) {
    if (current !== incrementalNumber) return;
    incremental.value = null;
    incrementalError.value = describeError(cause);
  } finally {
    if (current === incrementalNumber) incrementalBusy.value = false;
  }
}

// A result describes one set of inputs; drop it when they change, together
// with any answer still on its way for the old inputs.
watch([changed, workers, selected], () => {
  incrementalNumber += 1;
  incrementalBusy.value = false;
  incremental.value = null;
});

const inputClass =
  'h-10 rounded-md border border-line-strong bg-canvas px-3 text-sm placeholder:text-ink-faint hover:border-ink-faint';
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
      <PageHeader
        title="Optimization Lab"
        :description="`Graph version ${data.version.version} · ${formatCount(data.statistics.nodeCount)} tasks · ${formatCount(data.statistics.edgeCount)} dependencies`"
      >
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
          <NuxtLink :to="`/graphs/${data.version.id}`" class="hover:text-ink hover:underline">
            v{{ data.version.version }}
          </NuxtLink>
          <span class="mx-2 text-ink-faint" aria-hidden="true">/</span>
          <span>Optimization Lab</span>
        </template>
        <template #actions>
          <UiButton :to="`/graphs/${data.version.id}`">Back to graph</UiButton>
        </template>
      </PageHeader>

      <UiNotice v-if="!data.statistics.isAcyclic" tone="bad" title="This graph cannot be scheduled">
        <p>
          It contains a circular dependency, so no build order exists. Open the graph and run “Find
          cycles” to see which tasks are involved.
        </p>
        <UiButton class="mt-3" size="sm" :to="`/graphs/${data.version.id}`">Open graph</UiButton>
      </UiNotice>

      <template v-else>
        <!-- Controls: one row above everything they affect. -->
        <div
          class="mb-6 flex flex-wrap items-end gap-4 rounded-lg border border-line bg-surface p-4"
        >
          <div>
            <label for="workers" class="block text-xs font-medium text-ink-muted">Workers</label>
            <input
              id="workers"
              v-model.number="workers"
              type="number"
              min="1"
              :max="MAX_WORKERS"
              step="1"
              class="mt-1.5 w-28"
              :class="inputClass"
              :aria-invalid="!workersValid"
            />
          </div>
          <p v-if="!workersValid" class="pb-2 text-xs text-bad" role="alert">
            Enter a whole number from 1 to {{ MAX_WORKERS }}.
          </p>
          <p v-else class="pb-2 text-xs text-ink-faint" aria-live="polite">
            {{
              simulating
                ? 'Simulating…'
                : 'Every figure below is computed by the API for this worker count.'
            }}
          </p>
        </div>

        <UiNotice v-if="simulationError" tone="bad" title="Simulation failed">
          <p>{{ simulationError }}</p>
          <UiButton class="mt-3" size="sm" @click="simulate">Try again</UiButton>
        </UiNotice>

        <template v-if="simulation">
          <!-- Strategy comparison -->
          <UiCard
            title="Makespan by scheduling strategy"
            :description="`Time to finish every task on ${simulation.workers} worker(s). Shorter is better.`"
          >
            <div class="relative">
              <ul class="space-y-2.5">
                <li
                  v-for="result in simulation.results"
                  :key="result.strategy"
                  class="grid grid-cols-[10rem_1fr] items-center gap-3"
                >
                  <span class="truncate text-sm">{{ STRATEGY_META[result.strategy].label }}</span>
                  <div class="flex items-center gap-2">
                    <div
                      class="h-4 rounded-r"
                      :style="{
                        width: `calc(${share(result.metrics.makespan)}% - 5rem)`,
                        minWidth: '2px',
                        backgroundColor: STRATEGY_META[result.strategy].color,
                      }"
                      :title="`${STRATEGY_META[result.strategy].label}: ${formatDecimal(result.metrics.makespan)}`"
                    />
                    <span class="tabular text-sm">{{
                      formatDecimal(result.metrics.makespan)
                    }}</span>
                    <UiBadge v-if="shortest.has(result.strategy)" tone="ok">shortest</UiBadge>
                  </div>
                </li>
              </ul>
            </div>
            <p class="mt-4 text-xs text-ink-muted">
              No schedule on {{ simulation.workers }} worker(s) can finish before
              <span class="tabular text-ink">{{ formatDecimal(parallelBound) }}</span>
              (the larger of the critical path and total work divided by workers).
            </p>

            <div class="mt-5 overflow-x-auto">
              <table class="w-full text-left text-sm">
                <caption class="sr-only">
                  Metrics of each scheduling strategy
                </caption>
                <thead class="text-xs text-ink-faint">
                  <tr class="border-b border-line">
                    <th class="py-2 pr-4 font-medium">Strategy</th>
                    <th class="px-3 py-2 text-right font-medium">Workers</th>
                    <th class="px-3 py-2 text-right font-medium">Makespan</th>
                    <th class="px-3 py-2 text-right font-medium">Speed-up</th>
                    <th class="px-3 py-2 text-right font-medium">Utilisation</th>
                    <th class="px-3 py-2 text-right font-medium">Idle time</th>
                    <th class="px-3 py-2 text-right font-medium">Avg. wait</th>
                    <th class="py-2 pl-3 text-right font-medium">Above bound</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="result in simulation.results"
                    :key="result.strategy"
                    class="border-b border-line last:border-b-0"
                  >
                    <td class="py-2.5 pr-4">
                      <span class="flex items-center gap-2">
                        <span
                          class="size-2 shrink-0 rounded-full"
                          :style="{ backgroundColor: STRATEGY_META[result.strategy].color }"
                          aria-hidden="true"
                        />
                        <span>
                          {{ STRATEGY_META[result.strategy].label }}
                          <span class="block text-xs text-ink-faint">
                            {{ STRATEGY_META[result.strategy].rule }}
                          </span>
                        </span>
                      </span>
                    </td>
                    <td class="tabular px-3 py-2.5 text-right">{{ result.workers }}</td>
                    <td class="tabular px-3 py-2.5 text-right">
                      {{ formatDecimal(result.metrics.makespan) }}
                    </td>
                    <td class="tabular px-3 py-2.5 text-right">
                      {{ formatDecimal(result.metrics.speedup) }}×
                    </td>
                    <td class="tabular px-3 py-2.5 text-right">
                      {{ formatPercent(result.metrics.utilization) }}
                    </td>
                    <td class="tabular px-3 py-2.5 text-right">
                      {{ formatDecimal(result.metrics.totalIdleTime) }}
                    </td>
                    <td class="tabular px-3 py-2.5 text-right">
                      {{ formatDecimal(result.metrics.averageWaitTime) }}
                    </td>
                    <td class="tabular py-2.5 pl-3 text-right">
                      {{ formatGap(result.metrics.gapToLowerBound) }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p class="mt-3 text-xs text-ink-faint">
              “Above bound” compares each makespan with the fastest finish that is theoretically
              possible for its worker count. “Optimal” is proven; a positive figure does not prove a
              faster schedule exists.
            </p>
          </UiCard>

          <!-- Timeline -->
          <UiCard
            class="mt-6"
            title="Schedule timeline"
            description="Which worker runs which task, and when. Scroll over the chart to zoom."
          >
            <div class="mb-4 flex flex-wrap gap-1" role="radiogroup" aria-label="Strategy to show">
              <button
                v-for="result in simulation.results"
                :key="result.strategy"
                type="button"
                role="radio"
                :aria-checked="selected === result.strategy"
                class="h-8 rounded-md border px-3 text-xs font-medium transition-colors"
                :class="
                  selected === result.strategy
                    ? 'border-line-strong bg-raised text-ink'
                    : 'border-transparent text-ink-muted hover:text-ink'
                "
                @click="selected = result.strategy"
              >
                {{ STRATEGY_META[result.strategy].label }}
              </button>
            </div>

            <template v-if="selectedResult">
              <p v-if="selectedResult.tasks.length === 0" class="text-sm text-ink-muted">
                This graph has no tasks.
              </p>
              <template v-else>
                <ClientOnly>
                  <GanttChart
                    :tasks="selectedResult.tasks"
                    :worker-count="selectedResult.workerUsage.length"
                    :makespan="selectedResult.metrics.makespan"
                    :color="STRATEGY_META[selectedResult.strategy].color"
                    :critical="criticalTasks"
                    :query="taskQuery"
                    :label="`Timeline of the ${STRATEGY_META[selectedResult.strategy].label} schedule`"
                  />
                </ClientOnly>
                <div
                  class="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-ink-muted"
                >
                  <span v-if="criticalOnTimeline > 0" class="inline-flex items-center gap-2">
                    <span class="inline-block h-[3px] w-5 rounded bg-route" aria-hidden="true" />
                    Underlined, outlined bars: {{ formatCount(criticalOnTimeline) }} critical
                    task(s), no slack. Delaying any of them delays the build.
                  </span>
                  <label class="ml-auto inline-flex items-center gap-2">
                    <span>Find task</span>
                    <input
                      v-model="taskQuery"
                      type="search"
                      placeholder="Task id"
                      class="h-10 w-44 rounded-md border border-line-strong bg-canvas px-2.5 font-mono text-sm placeholder:font-sans placeholder:text-ink-faint hover:border-ink-faint"
                    />
                  </label>
                </div>
                <p v-if="taskQuery.trim() !== ''" class="mt-2 text-xs text-ink-muted" role="status">
                  <template v-if="taskMatches.length === 0"
                    >No task matches “{{ taskQuery.trim() }}”.</template
                  >
                  <template v-else>
                    {{ formatCount(taskMatches.length) }} match(es):
                    <span
                      v-for="task in taskMatches.slice(0, SEARCH_LIST_LIMIT)"
                      :key="task.id"
                      class="tabular mr-3 inline-block"
                    >
                      <code class="font-mono text-ink">{{ task.id }}</code> on W{{
                        task.worker + 1
                      }}, {{ formatDecimal(task.start) }}–{{ formatDecimal(task.finish) }}
                    </span>
                    <span v-if="taskMatches.length > SEARCH_LIST_LIMIT">
                      and {{ formatCount(taskMatches.length - SEARCH_LIST_LIMIT) }} more
                    </span>
                  </template>
                </p>
                <ul class="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-muted">
                  <li
                    v-for="usage in selectedResult.workerUsage"
                    :key="usage.worker"
                    class="tabular"
                  >
                    W{{ usage.worker + 1 }}: {{ usage.taskCount }} task(s),
                    {{ formatPercent(usage.utilization) }} busy
                  </li>
                </ul>
                <p
                  v-if="selectedResult.workers > selectedResult.workerUsage.length"
                  class="mt-2 text-xs text-ink-faint"
                >
                  {{ selectedResult.workers - selectedResult.workerUsage.length }} worker(s) are not
                  shown: there are fewer tasks than workers.
                </p>
              </template>
            </template>
          </UiCard>

          <!-- Scaling -->
          <UiCard
            v-if="scaling && scalingSeries.length > 0"
            class="mt-6"
            title="Makespan by number of workers"
            :description="`1 to ${scalingShown} workers. Adding workers stops helping once the critical path is reached.`"
          >
            <template #actions>
              <label class="inline-flex items-center gap-2 text-xs text-ink-muted">
                <span>Up to</span>
                <select
                  v-model.number="scalingLimit"
                  aria-label="Largest worker count on the chart"
                  class="h-10 rounded-md border border-line-strong bg-raised px-2 text-sm hover:border-ink-faint"
                >
                  <option v-for="range in SCALING_RANGES" :key="range" :value="range">
                    {{ range }} workers
                  </option>
                </select>
                <span v-if="scalingBusy" class="text-ink-faint" aria-live="polite">updating…</span>
              </label>
            </template>
            <ClientOnly>
              <ScalingChart
                :series="scalingSeries"
                :critical-path-length="scaling.criticalPathLength"
              />
            </ClientOnly>
            <details class="mt-3 text-xs text-ink-muted">
              <summary class="cursor-pointer hover:text-ink">Show as a table</summary>
              <div class="mt-2 overflow-x-auto">
                <table class="tabular text-left">
                  <thead class="text-ink-faint">
                    <tr>
                      <th class="py-1 pr-4 font-medium">Workers</th>
                      <th
                        v-for="series in scalingSeries"
                        :key="series.strategy"
                        class="px-3 py-1 text-right font-medium"
                      >
                        {{ STRATEGY_META[series.strategy].label }}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="count in scalingShown" :key="count" class="border-t border-line">
                      <td class="py-1 pr-4">{{ count }}</td>
                      <td
                        v-for="series in scalingSeries"
                        :key="series.strategy"
                        class="px-3 py-1 text-right"
                      >
                        {{ formatDecimal(series.makespans[count - 1] ?? 0) }}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </details>
          </UiCard>

          <UiNotice
            v-else-if="scalingError"
            class="mt-6"
            tone="bad"
            title="The scaling chart could not be loaded"
          >
            {{ scalingError }}
          </UiNotice>
          <p v-else-if="!scaling" class="mt-6 text-sm text-ink-muted" aria-live="polite">
            Calculating makespan for 1 to {{ scalingLimit }} workers…
          </p>

          <!-- Incremental rebuild -->
          <UiCard
            class="mt-6"
            title="Incremental rebuild"
            :description="`If some tasks change, what must run again? Uses ${simulation.workers} worker(s) and the strategy selected above.`"
          >
            <form class="flex flex-wrap items-end gap-2" @submit.prevent="addChanged">
              <div>
                <label for="changed-node" class="block text-xs font-medium text-ink-muted">
                  Changed task
                </label>
                <input
                  id="changed-node"
                  v-model="changedInput"
                  list="node-ids"
                  autocomplete="off"
                  placeholder="Task id"
                  class="mt-1.5 w-56"
                  :class="inputClass"
                />
                <datalist id="node-ids">
                  <option v-for="id in nodeIds.slice(0, 500)" :key="id" :value="id" />
                </datalist>
              </div>
              <UiButton type="submit">Add</UiButton>
              <UiButton
                variant="primary"
                :disabled="changed.length === 0"
                :loading="incrementalBusy"
                @click="analyseChange"
              >
                Analyse rebuild
              </UiButton>
            </form>

            <ul
              v-if="changed.length > 0"
              class="mt-3 flex flex-wrap gap-2"
              aria-label="Changed tasks"
            >
              <li v-for="id in changed" :key="id">
                <button
                  type="button"
                  class="inline-flex items-center gap-1.5 rounded-full border border-line-strong px-2.5 py-1 font-mono text-xs hover:border-bad hover:text-bad"
                  :aria-label="`Remove ${id}`"
                  @click="removeChanged(id)"
                >
                  {{ id }} <span aria-hidden="true">×</span>
                </button>
              </li>
            </ul>
            <p v-else class="mt-3 text-xs text-ink-faint">
              Add one or more tasks that changed, then analyse.
            </p>

            <p v-if="incrementalError" class="mt-3 text-xs text-bad" role="alert">
              {{ incrementalError }}
            </p>

            <template v-if="incremental">
              <div class="mt-5 grid gap-4 sm:grid-cols-3">
                <UiStat
                  label="Tasks to rebuild"
                  :value="`${formatCount(incremental.incremental.taskCount)} of ${formatCount(incremental.full.taskCount)}`"
                  :hint="`${formatCount(incremental.savings.tasksSkipped)} reused`"
                />
                <UiStat
                  label="Rebuild time"
                  :value="formatDecimal(incremental.incremental.makespan)"
                  :hint="`Full build: ${formatDecimal(incremental.full.makespan)}`"
                />
                <UiStat
                  label="Time saved"
                  :value="formatPercent(incremental.savings.timeSavedFraction)"
                  :hint="`${formatDecimal(incremental.savings.timeSaved)} time units · ${formatDecimal(incremental.savings.workSaved)} units of work skipped`"
                  :tone="incremental.savings.timeSaved > 0 ? 'ok' : 'neutral'"
                />
              </div>

              <h3 class="mt-6 text-xs font-medium text-ink-muted">Rebuild timeline</h3>
              <ClientOnly>
                <GanttChart
                  class="mt-2"
                  :tasks="incremental.tasks"
                  :worker-count="Math.min(incremental.workers, incremental.tasks.length)"
                  :makespan="incremental.incremental.makespan"
                  :color="STRATEGY_META[incremental.strategy].color"
                  label="Timeline of the incremental rebuild"
                />
              </ClientOnly>

              <h3 class="mt-5 text-xs font-medium text-ink-muted">
                Rebuild order ({{ formatCount(incremental.affected.length) }} tasks)
              </h3>
              <ol class="mt-2 flex flex-wrap gap-1.5">
                <li
                  v-for="node in incremental.affected.slice(0, LIST_LIMIT)"
                  :key="node.id"
                  class="rounded border px-2 py-0.5 font-mono text-xs"
                  :class="
                    node.reason === 'changed'
                      ? 'border-ink bg-ink text-signage font-semibold'
                      : 'border-line-strong text-ink-muted'
                  "
                  :title="
                    node.reason === 'changed'
                      ? 'Changed'
                      : `Depends on a changed task (${node.distance} step(s) away)`
                  "
                >
                  {{ node.id }}
                </li>
              </ol>
              <p class="mt-2 text-xs text-ink-faint">
                <span class="font-semibold text-ink">Filled white</span>: changed. Outlined grey:
                must rebuild because it depends on a changed task.
                <span v-if="incremental.affected.length > LIST_LIMIT">
                  Showing the first {{ LIST_LIMIT }}.
                </span>
              </p>
            </template>
          </UiCard>
        </template>
      </template>
    </template>
  </div>
</template>
