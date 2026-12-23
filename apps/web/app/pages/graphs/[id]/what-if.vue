<script setup lang="ts">
import {
  MAX_DURATION,
  MAX_WORKERS,
  SCHEDULING_STRATEGY_IDS,
  type GraphStatistics,
  type GraphValidationAnalysis,
  type GraphVersionDetail,
  type SavedScenario,
  type SchedulingStrategyId,
  type WhatIfAnalysis,
} from '@graphforge/shared';

const LIST_LIMIT = 60;
/** Ids offered as suggestions while typing; any id of the graph can still be entered. */
const SUGGESTION_LIMIT = 500;

const route = useRoute();
const graphId = computed(() => String(route.params.id));
const api = useApi();

useHead({ title: 'What-if analysis · GraphForge' });

const { data, error, status, refresh } = useAsyncData(
  () => `what-if-${graphId.value}`,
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

// --- Inputs ----------------------------------------------------------------------

const baseline = reactive({ workers: 2, strategy: 'fifo' as SchedulingStrategyId });
const scenario = reactive({ workers: 4, strategy: 'fifo' as SchedulingStrategyId });
/** New durations by node id. */
const edits = ref<{ id: string; duration: number }[]>([]);

const validWorkers = (value: number) =>
  Number.isInteger(value) && value >= 1 && value <= MAX_WORKERS;
const inputsValid = computed(
  () => validWorkers(baseline.workers) && validWorkers(scenario.workers),
);

const durationOf = computed(
  () => new Map((data.value?.version.graph.nodes ?? []).map((node) => [node.id, node.duration])),
);
const suggestions = computed(() =>
  (data.value?.version.graph.nodes ?? []).slice(0, SUGGESTION_LIMIT).map((node) => node.id),
);

const editId = ref('');
const editDuration = ref<number | ''>('');
const editError = ref<string | null>(null);

function addEdit() {
  const id = editId.value.trim();
  const duration = editDuration.value;
  editError.value = null;
  if (id === '') return;
  if (!durationOf.value.has(id)) {
    editError.value = `"${id}" is not a task of this graph.`;
    return;
  }
  if (
    typeof duration !== 'number' ||
    !Number.isFinite(duration) ||
    duration < 0 ||
    duration > MAX_DURATION
  ) {
    editError.value = 'Enter a duration from 0 to 1,000,000,000.';
    return;
  }
  edits.value = [...edits.value.filter((entry) => entry.id !== id), { id, duration }];
  editId.value = '';
  editDuration.value = '';
}

function removeEdit(id: string) {
  edits.value = edits.value.filter((entry) => entry.id !== id);
}

// --- Comparison ------------------------------------------------------------------

const result = ref<WhatIfAnalysis | null>(null);
const comparing = ref(false);
const failure = ref<string | null>(null);

// The API schedules the graph under both configurations and reports the differences.
let compareNumber = 0;

async function compare() {
  if (!inputsValid.value) return;
  const current = ++compareNumber;
  comparing.value = true;
  failure.value = null;
  try {
    const answer = await api.post<WhatIfAnalysis>(`/api/graphs/${graphId.value}/what-if`, {
      baseline: { ...baseline },
      scenario: { ...scenario, durations: edits.value },
    });
    if (current !== compareNumber) return;
    result.value = answer;
  } catch (cause) {
    if (current !== compareNumber) return;
    result.value = null;
    failure.value = describeError(cause);
  } finally {
    if (current === compareNumber) comparing.value = false;
  }
}

// A result describes one set of inputs; drop it when they change, together
// with any answer still on its way for the old inputs.
watch([baseline, scenario, edits, graphId], () => {
  compareNumber += 1;
  comparing.value = false;
  result.value = null;
  failure.value = null;
});

// --- Saved scenarios -----------------------------------------------------------

const scenarios = ref<SavedScenario[]>([]);
const scenariosError = ref<string | null>(null);
const scenarioName = ref('');
const savingScenario = ref(false);

async function loadScenarios() {
  const id = graphId.value;
  scenariosError.value = null;
  try {
    const list = await api.get<SavedScenario[]>(`/api/graphs/${id}/scenarios`);
    if (id === graphId.value) scenarios.value = list;
  } catch (cause) {
    if (id === graphId.value) scenariosError.value = describeError(cause);
  }
}
watch(graphId, loadScenarios, { immediate: true });

async function saveCurrentScenario() {
  const name = scenarioName.value.trim();
  scenariosError.value = null;
  if (name === '') {
    scenariosError.value = 'Give the scenario a name.';
    return;
  }
  if (!inputsValid.value) return;
  savingScenario.value = true;
  try {
    const saved = await api.post<SavedScenario>(`/api/graphs/${graphId.value}/scenarios`, {
      name,
      request: {
        baseline: { ...baseline },
        scenario: { ...scenario, durations: edits.value },
      },
    });
    scenarios.value = [saved, ...scenarios.value];
    scenarioName.value = '';
  } catch (cause) {
    scenariosError.value = describeError(cause);
  } finally {
    savingScenario.value = false;
  }
}

/** Puts a saved scenario back into the inputs and runs the comparison. */
async function applyScenario(saved: SavedScenario) {
  Object.assign(baseline, saved.request.baseline);
  const { durations, ...settings } = saved.request.scenario;
  Object.assign(scenario, settings);
  edits.value = durations.map((entry) => ({ ...entry }));
  // Let the watcher that clears old results run first.
  await nextTick();
  await compare();
}

async function removeScenario(saved: SavedScenario) {
  scenariosError.value = null;
  try {
    await api.delete(`/api/graphs/${graphId.value}/scenarios/${saved.id}`);
    scenarios.value = scenarios.value.filter((entry) => entry.id !== saved.id);
  } catch (cause) {
    scenariosError.value = describeError(cause);
  }
}

const describeScenario = (saved: SavedScenario) => {
  const { baseline: before, scenario: after } = saved.request;
  const changes = after.durations.length;
  return `${before.workers} → ${after.workers} workers · ${STRATEGY_META[before.strategy].label} → ${STRATEGY_META[after.strategy].label}${changes > 0 ? ` · ${changes} duration change${changes === 1 ? '' : 's'}` : ''}`;
};

const formatPercent = (fraction: number) => `${formatDecimal(fraction * 100)}%`;
const signed = (value: number, format: (value: number) => string = formatDecimal) =>
  value === 0 ? 'no change' : `${value > 0 ? '+' : '−'}${format(Math.abs(value))}`;

/** "5 → 8", or just "5" when nothing changed. */
const fromTo = (before: string, after: string) =>
  before === after ? before : `${before} → ${after}`;

const verdict = computed(() => {
  const delta = result.value?.delta;
  if (!delta) return null;
  if (delta.makespan === 0) {
    return { tone: 'info' as const, title: 'The scenario finishes at the same time' };
  }
  const amount = `${formatDecimal(Math.abs(delta.makespan))} time units (${formatPercent(Math.abs(delta.makespanFraction))})`;
  return delta.makespan < 0
    ? { tone: 'ok' as const, title: `The scenario finishes ${amount} sooner` }
    : { tone: 'warn' as const, title: `The scenario finishes ${amount} later` };
});

/** Rows of the before / after table. `better` says which direction is an improvement. */
const metricRows = computed(() => {
  const current = result.value;
  if (!current) return [];
  const a = current.baseline.metrics;
  const b = current.modified.metrics;
  const d = current.delta;
  return [
    {
      label: 'Makespan',
      before: formatDecimal(a.makespan),
      after: formatDecimal(b.makespan),
      change: signed(d.makespan),
      good: d.makespan < 0,
      bad: d.makespan > 0,
    },
    {
      label: 'Total work',
      before: formatDecimal(a.totalWork),
      after: formatDecimal(b.totalWork),
      change: signed(d.totalWork),
      good: false,
      bad: false,
    },
    {
      label: 'Critical path length',
      before: formatDecimal(a.criticalPathLength),
      after: formatDecimal(b.criticalPathLength),
      change: signed(d.criticalPathLength),
      good: d.criticalPathLength < 0,
      bad: d.criticalPathLength > 0,
    },
    {
      label: 'Speed-up',
      before: `${formatDecimal(a.speedup)}×`,
      after: `${formatDecimal(b.speedup)}×`,
      change: signed(d.speedup),
      good: d.speedup > 0,
      bad: d.speedup < 0,
    },
    {
      label: 'Utilisation',
      before: formatPercent(a.utilization),
      after: formatPercent(b.utilization),
      change: signed(d.utilization, formatPercent),
      good: false,
      bad: false,
    },
    {
      label: 'Idle time',
      before: formatDecimal(a.totalIdleTime),
      after: formatDecimal(b.totalIdleTime),
      change: signed(d.totalIdleTime),
      good: false,
      bad: false,
    },
  ];
});

/** One time scale for both timelines, so their lengths can be compared by eye. */
const sharedSpan = computed(() =>
  Math.max(
    result.value?.baseline.metrics.makespan ?? 0,
    result.value?.modified.metrics.makespan ?? 0,
  ),
);

const inputClass =
  'h-10 rounded-md border border-line-strong bg-canvas px-3 text-sm placeholder:text-ink-faint hover:border-ink-faint';
</script>

<template>
  <div>
    <UiNotice v-if="error" class="mt-8" tone="bad" title="Could not load this graph">
      <p>{{ describeError(error) }}</p>
      <UiButton class="mt-3" size="sm" @click="refresh()">Try again</UiButton>
    </UiNotice>

    <PageLoading v-else-if="loading" />

    <template v-else-if="data">
      <PageHeader
        title="What-if analysis"
        :description="`Graph version ${data.version.version} · ${formatCount(data.statistics.nodeCount)} tasks. Try a different setup and see exactly what changes. The stored graph is not modified.`"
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
          <span aria-current="page">What-if</span>
        </template>
        <template #actions>
          <UiButton :to="`/graphs/${data.version.id}/optimize`">Optimization Lab</UiButton>
        </template>
      </PageHeader>

      <UiNotice v-if="!data.statistics.isAcyclic" tone="bad" title="This graph cannot be scheduled">
        It contains a circular dependency, so no build order exists.
      </UiNotice>

      <template v-else>
        <div class="grid gap-4 lg:grid-cols-2">
          <UiCard title="Baseline" description="The setup to compare against.">
            <div class="flex flex-wrap gap-4">
              <label class="text-xs font-medium text-ink-muted">
                Workers
                <input
                  v-model.number="baseline.workers"
                  type="number"
                  min="1"
                  :max="MAX_WORKERS"
                  step="1"
                  class="mt-1.5 block w-24"
                  :class="inputClass"
                  data-test="baseline-workers"
                  :aria-invalid="!validWorkers(baseline.workers)"
                />
              </label>
              <label class="text-xs font-medium text-ink-muted">
                Strategy
                <select
                  v-model="baseline.strategy"
                  class="mt-1.5 block"
                  :class="inputClass"
                  data-test="baseline-strategy"
                >
                  <option v-for="id in SCHEDULING_STRATEGY_IDS" :key="id" :value="id">
                    {{ STRATEGY_META[id].label }}
                  </option>
                </select>
              </label>
            </div>
            <p class="mt-3 text-xs text-ink-faint">Uses the task durations stored in the graph.</p>
          </UiCard>

          <UiCard title="Scenario" description="The setup to try.">
            <div class="flex flex-wrap gap-4">
              <label class="text-xs font-medium text-ink-muted">
                Workers
                <input
                  v-model.number="scenario.workers"
                  type="number"
                  min="1"
                  :max="MAX_WORKERS"
                  step="1"
                  class="mt-1.5 block w-24"
                  :class="inputClass"
                  data-test="scenario-workers"
                  :aria-invalid="!validWorkers(scenario.workers)"
                />
              </label>
              <label class="text-xs font-medium text-ink-muted">
                Strategy
                <select
                  v-model="scenario.strategy"
                  class="mt-1.5 block"
                  :class="inputClass"
                  data-test="scenario-strategy"
                >
                  <option v-for="id in SCHEDULING_STRATEGY_IDS" :key="id" :value="id">
                    {{ STRATEGY_META[id].label }}
                  </option>
                </select>
              </label>
            </div>

            <form class="mt-4 flex flex-wrap items-end gap-2" @submit.prevent="addEdit">
              <label class="text-xs font-medium text-ink-muted">
                Change a task's duration
                <input
                  v-model="editId"
                  list="task-ids"
                  placeholder="Task id"
                  class="mt-1.5 block w-44 font-mono"
                  :class="inputClass"
                  data-test="edit-id"
                />
              </label>
              <datalist id="task-ids">
                <option v-for="id in suggestions" :key="id" :value="id" />
              </datalist>
              <label class="text-xs font-medium text-ink-muted">
                New duration
                <input
                  v-model.number="editDuration"
                  type="number"
                  min="0"
                  step="any"
                  class="mt-1.5 block w-28"
                  :class="inputClass"
                  data-test="edit-duration"
                />
              </label>
              <UiButton type="submit" data-test="edit-add">Add</UiButton>
            </form>
            <p v-if="editError" class="mt-2 text-xs text-bad" role="alert">{{ editError }}</p>

            <ul v-if="edits.length > 0" class="mt-3 flex flex-wrap gap-1.5" data-test="edits">
              <li
                v-for="entry in edits"
                :key="entry.id"
                class="tabular flex items-center gap-1.5 rounded border border-line-strong py-0.5 pr-1 pl-2 text-xs"
              >
                <span class="font-mono">{{ entry.id }}</span>
                <span class="text-ink-muted">
                  {{ formatDecimal(durationOf.get(entry.id) ?? 0) }} →
                  {{ formatDecimal(entry.duration) }}
                </span>
                <button
                  type="button"
                  class="rounded px-1 text-ink-muted hover:bg-raised hover:text-ink"
                  :aria-label="`Remove the change to ${entry.id}`"
                  @click="removeEdit(entry.id)"
                >
                  ×
                </button>
              </li>
            </ul>
          </UiCard>
        </div>

        <div class="mt-4 flex flex-wrap items-center gap-3">
          <UiButton
            variant="primary"
            :loading="comparing"
            :disabled="!inputsValid"
            data-test="compare"
            @click="compare"
          >
            Compare
          </UiButton>
          <p v-if="!inputsValid" class="text-xs text-bad" role="alert">
            Workers must be a whole number from 1 to {{ MAX_WORKERS }}.
          </p>
        </div>

        <UiCard
          class="mt-4"
          title="Saved scenarios"
          description="Keep a setup to run again later. Scenarios belong to this graph version."
        >
          <form class="flex flex-wrap items-end gap-2" @submit.prevent="saveCurrentScenario">
            <label class="text-xs font-medium text-ink-muted">
              Name
              <input
                v-model="scenarioName"
                maxlength="120"
                placeholder="e.g. Faster auth, 8 workers"
                class="mt-1.5 block w-64"
                :class="inputClass"
                data-test="scenario-name"
              />
            </label>
            <UiButton type="submit" :loading="savingScenario" :disabled="!inputsValid">
              Save current setup
            </UiButton>
          </form>
          <p v-if="scenariosError" class="mt-2 text-xs text-bad" role="alert">
            {{ scenariosError }}
          </p>
          <p v-if="scenarios.length === 0" class="mt-3 text-xs text-ink-faint">
            No saved scenarios yet.
          </p>
          <ul v-else class="mt-3 divide-y divide-line" data-test="saved-scenarios">
            <li
              v-for="saved in scenarios"
              :key="saved.id"
              class="flex flex-wrap items-center justify-between gap-3 py-2"
            >
              <div class="min-w-0">
                <p class="truncate text-sm">{{ saved.name }}</p>
                <p class="tabular text-xs text-ink-muted">{{ describeScenario(saved) }}</p>
              </div>
              <div class="flex gap-1.5">
                <UiButton size="sm" @click="applyScenario(saved)">Load and compare</UiButton>
                <UiButton
                  size="sm"
                  variant="ghost"
                  :aria-label="`Delete scenario ${saved.name}`"
                  @click="removeScenario(saved)"
                >
                  Delete
                </UiButton>
              </div>
            </li>
          </ul>
        </UiCard>

        <UiNotice v-if="failure" class="mt-4" tone="bad" title="Comparison failed">
          {{ failure }}
        </UiNotice>

        <template v-if="result && verdict">
          <UiNotice class="mt-6" :tone="verdict.tone" :title="verdict.title" data-test="verdict">
            {{ formatCount(result.differenceCount) }} of
            {{ formatCount(data.statistics.nodeCount) }} tasks are scheduled differently.
            <span v-if="result.delta.makespan > 0 && result.delta.totalWork <= 0">
              A change that looks helpful can still lengthen a greedy schedule, because it changes
              which tasks compete for a worker at each moment.
            </span>
          </UiNotice>

          <UiCard class="mt-6" title="Before and after">
            <div class="relative overflow-x-auto">
              <table class="w-full text-left text-sm" data-test="metrics-table">
                <caption class="sr-only">
                  Schedule metrics of the baseline and the scenario
                </caption>
                <thead class="text-xs text-ink-faint">
                  <tr class="border-b border-line">
                    <th class="py-2 pr-4 font-medium">Metric</th>
                    <th class="px-3 py-2 text-right font-medium">
                      Baseline · {{ result.baseline.workers }} worker(s),
                      {{ STRATEGY_META[result.baseline.strategy].label }}
                    </th>
                    <th class="px-3 py-2 text-right font-medium">
                      Scenario · {{ result.modified.workers }} worker(s),
                      {{ STRATEGY_META[result.modified.strategy].label }}
                    </th>
                    <th class="py-2 pl-3 text-right font-medium">Change</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="row in metricRows"
                    :key="row.label"
                    class="border-b border-line last:border-b-0"
                  >
                    <td class="py-2.5 pr-4">{{ row.label }}</td>
                    <td class="tabular px-3 py-2.5 text-right">{{ row.before }}</td>
                    <td class="tabular px-3 py-2.5 text-right">{{ row.after }}</td>
                    <td
                      class="tabular py-2.5 pl-3 text-right"
                      :class="{ 'text-ok': row.good, 'text-warn': row.bad }"
                    >
                      {{ row.change }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <h3 class="mt-6 text-xs font-medium text-ink-muted">
              Critical path
              <UiBadge v-if="result.criticalPath.changed" tone="warn" class="ml-2">changed</UiBadge>
            </h3>
            <dl class="mt-2 space-y-2 text-xs" data-test="critical-path">
              <div
                v-for="entry in [
                  { name: 'Baseline', path: result.criticalPath.before },
                  { name: 'Scenario', path: result.criticalPath.after },
                ]"
                :key="entry.name"
                class="grid grid-cols-[5rem_1fr] gap-2"
              >
                <dt class="pt-0.5 text-ink-muted">{{ entry.name }}</dt>
                <dd class="flex flex-wrap gap-1.5">
                  <span
                    v-for="id in entry.path.slice(0, LIST_LIMIT)"
                    :key="id"
                    class="rounded border border-line-strong px-2 py-0.5 font-mono"
                  >
                    {{ id }}
                  </span>
                  <span v-if="entry.path.length > LIST_LIMIT" class="pt-0.5 text-ink-faint">
                    … {{ formatCount(entry.path.length - LIST_LIMIT) }} more
                  </span>
                  <span v-if="entry.path.length === 0" class="text-ink-faint">none</span>
                </dd>
              </div>
            </dl>
          </UiCard>

          <UiCard
            class="mt-6"
            title="Timelines"
            description="Both are drawn on the same time scale. Scroll over a chart to zoom."
          >
            <template
              v-for="side in [
                { name: 'Baseline', run: result.baseline },
                { name: 'Scenario', run: result.modified },
              ]"
              :key="side.name"
            >
              <h3 class="mt-2 text-xs font-medium text-ink-muted">
                {{ side.name }} · finishes at {{ formatDecimal(side.run.metrics.makespan) }}
              </h3>
              <p v-if="side.run.tasks.length === 0" class="text-sm text-ink-muted">No tasks.</p>
              <ClientOnly v-else>
                <GanttChart
                  class="mt-1 mb-4"
                  :tasks="side.run.tasks"
                  :worker-count="side.run.workerUsage.length"
                  :makespan="sharedSpan"
                  :color="STRATEGY_META[side.run.strategy].color"
                  :label="`Timeline of the ${side.name.toLowerCase()} schedule`"
                />
              </ClientOnly>
            </template>
          </UiCard>

          <UiCard
            v-if="result.differenceCount > 0"
            class="mt-6"
            title="Tasks scheduled differently"
            description="Largest change in finish time first."
          >
            <div class="relative overflow-x-auto">
              <table class="w-full text-left text-sm" data-test="differences-table">
                <caption class="sr-only">
                  Tasks whose duration, time or worker differs between the two schedules
                </caption>
                <thead class="text-xs text-ink-faint">
                  <tr class="border-b border-line">
                    <th class="py-2 pr-4 font-medium">Task</th>
                    <th class="px-3 py-2 text-right font-medium">Duration</th>
                    <th class="px-3 py-2 text-right font-medium">Start</th>
                    <th class="px-3 py-2 text-right font-medium">Finish</th>
                    <th class="px-3 py-2 text-right font-medium">Worker</th>
                    <th class="py-2 pl-3 text-right font-medium">Finish shift</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="entry in result.differences.slice(0, LIST_LIMIT)"
                    :key="entry.id"
                    class="border-b border-line last:border-b-0"
                  >
                    <td class="py-2 pr-4 font-mono text-xs">{{ entry.id }}</td>
                    <td class="tabular px-3 py-2 text-right">
                      {{ formatDecimal(entry.durationBefore) }}
                      <template v-if="entry.durationAfter !== entry.durationBefore">
                        → {{ formatDecimal(entry.durationAfter) }}
                      </template>
                    </td>
                    <td class="tabular px-3 py-2 text-right">
                      {{
                        fromTo(formatDecimal(entry.startBefore), formatDecimal(entry.startAfter))
                      }}
                    </td>
                    <td class="tabular px-3 py-2 text-right">
                      {{
                        fromTo(formatDecimal(entry.finishBefore), formatDecimal(entry.finishAfter))
                      }}
                    </td>
                    <td class="tabular px-3 py-2 text-right">
                      {{ fromTo(`W${entry.workerBefore + 1}`, `W${entry.workerAfter + 1}`) }}
                    </td>
                    <td
                      class="tabular py-2 pl-3 text-right"
                      :class="{
                        'text-ok': entry.finishShift < 0,
                        'text-warn': entry.finishShift > 0,
                      }"
                    >
                      {{ signed(entry.finishShift) }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p v-if="result.differenceCount > LIST_LIMIT" class="mt-3 text-xs text-ink-faint">
              Showing {{ LIST_LIMIT }} of {{ formatCount(result.differenceCount) }}.
            </p>
          </UiCard>
        </template>
      </template>
    </template>
  </div>
</template>
