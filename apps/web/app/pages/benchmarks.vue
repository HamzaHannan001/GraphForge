<script setup lang="ts">
import type { BenchmarkReport, BenchmarkRow, GraphShapeId } from '@graphforge/shared';
import type { TimingSeries } from '~/components/charts/TimingChart.vue';

useHead({ title: 'Benchmarks · GraphForge' });

const api = useApi();
const apiBase = useRuntimeConfig().public.apiBase;

// The report is the file written by `pnpm benchmark`, served by the API.
// This page only selects and draws rows of it; it computes no measurement.
const {
  data: report,
  error,
  status,
  refresh,
} = useAsyncData('benchmarks', () => api.get<BenchmarkReport>('/api/benchmarks'), {
  server: false,
  lazy: true,
});

const loading = computed(() => status.value === 'idle' || status.value === 'pending');
const notPublished = computed(
  () => error.value instanceof ApiError && error.value.code === 'BENCHMARKS_NOT_AVAILABLE',
);

// --- Selection -----------------------------------------------------------------

const shape = ref<GraphShapeId>('random');
const groupId = ref(ALGORITHM_GROUPS[0]!.id);

watch(report, (loaded) => {
  if (loaded && !loaded.settings.shapes.includes(shape.value)) {
    shape.value = loaded.settings.shapes[0] ?? 'random';
  }
});

const group = computed(
  () => ALGORITHM_GROUPS.find((entry) => entry.id === groupId.value) ?? ALGORITHM_GROUPS[0]!,
);

/** Rows of the selected shape, by algorithm, smallest graph first. */
const rowsByAlgorithm = computed(() => {
  const map = new Map<string, BenchmarkRow[]>();
  for (const row of report.value?.rows ?? []) {
    if (row.shape !== shape.value) continue;
    const list = map.get(row.algorithm) ?? [];
    list.push(row);
    map.set(row.algorithm, list);
  }
  for (const list of map.values()) list.sort((a, b) => a.nodeCount - b.nodeCount);
  return map;
});

/** The group's algorithms that were measured on the selected shape. */
const shown = computed(() =>
  group.value.algorithms.filter((entry) => rowsByAlgorithm.value.has(entry.id)),
);
const notMeasured = computed(() =>
  group.value.algorithms.filter((entry) => !rowsByAlgorithm.value.has(entry.id)),
);

function seriesOf(value: (row: BenchmarkRow) => number): TimingSeries[] {
  return shown.value.map((entry) => ({
    ...entry,
    points: (rowsByAlgorithm.value.get(entry.id) ?? []).map((row): [number, number] => [
      row.nodeCount + row.edgeCount,
      value(row),
    ]),
  }));
}
const timeSeries = computed(() => seriesOf((row) => row.medianMs));
const perElementSeries = computed(() => seriesOf((row) => row.nsPerElement));

const tableRows = computed(() =>
  shown.value.flatMap((entry) => rowsByAlgorithm.value.get(entry.id) ?? []),
);
const colorOf = (id: string) =>
  group.value.algorithms.find((entry) => entry.id === id)?.color ?? CHART_INK.text;

const skippedHere = computed(() =>
  (report.value?.skipped ?? []).filter((entry) => entry.shape === shape.value),
);
/** These two stop at the first cycle, so on the cyclic shape they do not grow with size. */
const earlyExit = computed(
  () =>
    shape.value === 'cyclic' &&
    shown.value.some((entry) => ['topological-dfs', 'cycle-detection'].includes(entry.id)),
);

// --- Scheduling comparison -----------------------------------------------------

const schedulingShapes = computed(() => [
  ...new Set((report.value?.scheduling ?? []).map((row) => row.shape)),
]);
const schedulingShape = ref<GraphShapeId>('layered');
const schedulingSize = ref(0);

const schedulingSizes = computed(() =>
  [
    ...new Set(
      (report.value?.scheduling ?? [])
        .filter((row) => row.shape === schedulingShape.value)
        .map((row) => row.nodeCount),
    ),
  ].sort((a, b) => a - b),
);

watch(
  [schedulingShapes, schedulingSizes],
  ([shapes, sizes]) => {
    if (shapes.length > 0 && !shapes.includes(schedulingShape.value)) {
      schedulingShape.value = shapes[0]!;
      return;
    }
    if (sizes.length > 0 && !sizes.includes(schedulingSize.value)) {
      schedulingSize.value = sizes[sizes.length - 1]!;
    }
  },
  { immediate: true },
);

const schedulingRows = computed(() =>
  (report.value?.scheduling ?? []).filter(
    (row) => row.shape === schedulingShape.value && row.nodeCount === schedulingSize.value,
  ),
);
const longestMakespan = computed(() =>
  Math.max(0, ...schedulingRows.value.map((row) => row.makespan)),
);
const share = (makespan: number) =>
  longestMakespan.value > 0 ? (makespan / longestMakespan.value) * 100 : 0;

const formatPercent = (fraction: number) => `${formatDecimal(fraction * 100)}%`;
const formatNs = (value: number) => `${formatDecimal(value)} ns`;
const formatMsUnit = (value: number) => `${formatMs(value)} ms`;
</script>

<template>
  <div>
    <PageHeader
      title="Benchmarks"
      description="Measured running time of every algorithm on generated graphs of increasing size."
    >
      <template v-if="report" #actions>
        <a
          class="inline-flex h-10 items-center rounded-md border border-line-strong bg-raised px-4 text-sm font-medium text-ink transition-colors hover:border-ink-faint"
          :href="`${apiBase}/api/benchmarks/csv?table=timings`"
          download
        >
          Timings CSV
        </a>
        <a
          class="inline-flex h-10 items-center rounded-md border border-line-strong bg-raised px-4 text-sm font-medium text-ink transition-colors hover:border-ink-faint"
          :href="`${apiBase}/api/benchmarks/csv?table=scheduling`"
          download
        >
          Scheduling CSV
        </a>
      </template>
    </PageHeader>

    <p v-if="loading" class="text-sm text-ink-muted" aria-live="polite">Loading results…</p>

    <UiNotice v-else-if="notPublished" tone="info" title="No benchmark results yet">
      <p>
        Results are produced by running <code class="font-mono text-ink">pnpm benchmark</code> in
        the repository. Nothing is shown until that has been done: this page has no built-in
        numbers.
      </p>
      <UiButton class="mt-3" size="sm" @click="refresh()">Check again</UiButton>
    </UiNotice>

    <UiNotice v-else-if="error" tone="bad" title="Could not load the benchmark results">
      <p>{{ describeError(error) }}</p>
      <UiButton class="mt-3" size="sm" @click="refresh()">Try again</UiButton>
    </UiNotice>

    <template v-else-if="report">
      <!-- Where and how the numbers were measured -->
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <UiStat
          label="Measurements"
          :value="formatCount(report.rows.length)"
          :hint="`${report.settings.shapes.length} shapes × ${report.settings.sizes.length} sizes`"
        />
        <UiStat
          label="Timed runs each"
          :value="formatCount(report.settings.measuredRuns)"
          :hint="`after ${report.settings.warmupRuns} warm-up runs; median reported`"
        />
        <UiStat
          label="Largest graph"
          :value="formatCount(Math.max(0, ...report.settings.sizes))"
          hint="nodes"
        />
        <UiStat
          label="Measured on"
          :value="formatDateTime(report.generatedAt)"
          :hint="`run took ${formatDecimal(report.totalSeconds)} s`"
        />
      </div>
      <p class="mt-3 text-xs text-ink-faint" data-test="environment">
        {{ report.environment.cpuModel }} · {{ report.environment.logicalCores }} logical cores ·
        {{ formatDecimal(report.environment.totalMemoryGb) }} GB · Node
        {{ report.environment.node }} · {{ report.environment.platform }}
        {{ report.environment.arch }} · seed {{ report.settings.seed }}. Times from another machine
        are not comparable with these.
      </p>

      <!-- Timings -->
      <UiCard class="mt-6" title="Running time against graph size" :description="group.question">
        <div class="mb-4 flex flex-wrap items-end gap-x-6 gap-y-3">
          <div>
            <p id="group-label" class="mb-1 text-xs font-medium text-ink-muted">Compare</p>
            <div class="flex flex-wrap gap-1" role="radiogroup" aria-labelledby="group-label">
              <button
                v-for="entry in ALGORITHM_GROUPS"
                :key="entry.id"
                type="button"
                role="radio"
                :aria-checked="groupId === entry.id"
                class="h-8 rounded-md border px-3 text-xs font-medium transition-colors"
                :class="
                  groupId === entry.id
                    ? 'border-line-strong bg-raised text-ink'
                    : 'border-transparent text-ink-muted hover:text-ink'
                "
                @click="groupId = entry.id"
              >
                {{ entry.label }}
              </button>
            </div>
          </div>
          <label class="text-xs font-medium text-ink-muted">
            Graph shape
            <select
              v-model="shape"
              class="mt-1 block h-10 rounded-md border border-line-strong bg-raised px-2 text-sm text-ink hover:border-ink-faint"
            >
              <option v-for="id in report.settings.shapes" :key="id" :value="id">
                {{ SHAPE_META[id].label }}
              </option>
            </select>
          </label>
          <p class="pb-1.5 text-xs text-ink-faint">{{ SHAPE_META[shape].description }}</p>
        </div>

        <UiNotice v-if="earlyExit" tone="warn" title="Best case, not growth" class="mb-4">
          On the cyclic shape, “Topological sort (DFS)” and “Cycle detection” stop at the first
          cycle they meet, which is planted at the first node. Their times here are only set-up work
          and say nothing about their complexity.
        </UiNotice>

        <p v-if="shown.length === 0" class="text-sm text-ink-muted">
          None of these algorithms was measured on the {{ SHAPE_META[shape].label }} shape.
        </p>
        <template v-else>
          <div class="grid gap-8 lg:grid-cols-2">
            <div>
              <h3 class="mb-2 text-xs font-medium text-ink-muted">Median time</h3>
              <ClientOnly>
                <TimingChart
                  :series="timeSeries"
                  value-label="Median time (ms)"
                  :format="formatMsUnit"
                  label="Line chart of median running time against graph size, one line per algorithm"
                />
              </ClientOnly>
              <p class="mt-2 text-xs text-ink-faint">
                A linear-time algorithm draws a straight line through the origin.
              </p>
            </div>
            <div>
              <h3 class="mb-2 text-xs font-medium text-ink-muted">Time per node or edge</h3>
              <ClientOnly>
                <TimingChart
                  :series="perElementSeries"
                  value-label="Median time per element (ns)"
                  :format="formatNs"
                  label="Line chart of running time divided by graph size, one line per algorithm"
                />
              </ClientOnly>
              <p class="mt-2 text-xs text-ink-faint">
                Median time divided by nodes + edges. Roughly level means linear growth; the
                smallest graphs are noisy.
              </p>
            </div>
          </div>

          <div class="mt-6 overflow-x-auto">
            <table class="w-full text-left text-sm" data-test="timings-table">
              <caption class="sr-only">
                Repeated-run statistics for the selected algorithms and graph shape
              </caption>
              <thead class="text-xs text-ink-faint">
                <tr class="border-b border-line">
                  <th class="py-2 pr-4 font-medium">Algorithm</th>
                  <th class="px-3 py-2 text-right font-medium">Nodes</th>
                  <th class="px-3 py-2 text-right font-medium">Edges</th>
                  <th class="px-3 py-2 text-right font-medium">Runs</th>
                  <th class="px-3 py-2 text-right font-medium">Median ms</th>
                  <th class="px-3 py-2 text-right font-medium">Min ms</th>
                  <th class="px-3 py-2 text-right font-medium">Max ms</th>
                  <th class="px-3 py-2 text-right font-medium">Std. dev.</th>
                  <th class="px-3 py-2 text-right font-medium">ns / element</th>
                  <th class="py-2 pl-3 text-right font-medium">Result size (KB)</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in tableRows"
                  :key="`${row.algorithm}-${row.nodeCount}`"
                  class="border-b border-line last:border-b-0"
                >
                  <td class="py-2 pr-4">
                    <span class="flex items-center gap-2">
                      <span
                        class="size-2 shrink-0 rounded-full"
                        :style="{ backgroundColor: colorOf(row.algorithm) }"
                        aria-hidden="true"
                      />
                      {{ algorithmLabel(row.algorithm) }}
                      <span class="font-mono text-xs text-ink-faint">{{ row.expected }}</span>
                    </span>
                  </td>
                  <td class="tabular px-3 py-2 text-right">{{ formatCount(row.nodeCount) }}</td>
                  <td class="tabular px-3 py-2 text-right">{{ formatCount(row.edgeCount) }}</td>
                  <td class="tabular px-3 py-2 text-right">{{ row.runs }}</td>
                  <td class="tabular px-3 py-2 text-right">{{ formatMs(row.medianMs) }}</td>
                  <td class="tabular px-3 py-2 text-right">{{ formatMs(row.minMs) }}</td>
                  <td class="tabular px-3 py-2 text-right">{{ formatMs(row.maxMs) }}</td>
                  <td class="tabular px-3 py-2 text-right">{{ formatMs(row.stddevMs) }}</td>
                  <td class="tabular px-3 py-2 text-right">
                    {{ formatDecimal(row.nsPerElement) }}
                  </td>
                  <td class="tabular py-2 pl-3 text-right">
                    {{ row.retainedHeapKb === null ? '–' : formatDecimal(row.retainedHeapKb) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="mt-3 text-xs text-ink-faint">
            “Result size” is the memory still held by the algorithm's result after the call<template
              v-if="!report.settings.memoryMeasured"
            >
              (not measured in this run)</template
            >. It is not the peak memory used during the call, which was not measured.
          </p>
        </template>

        <p v-if="notMeasured.length > 0 && shown.length > 0" class="mt-3 text-xs text-ink-muted">
          Not measured on this shape:
          {{ notMeasured.map((entry) => entry.label).join(', ') }}.
        </p>
        <p v-if="skippedHere.length > 0" class="mt-1 text-xs text-ink-muted" data-test="skipped">
          {{ skippedHere.length }} algorithm(s) were skipped on this shape because
          {{ skippedHere[0]!.reason }}.
        </p>
      </UiCard>

      <!-- Scheduling comparison -->
      <UiCard
        class="mt-6"
        title="Scheduling strategies compared"
        :description="`Schedule quality on ${report.settings.workers} workers. These are exact results of the scheduler, not timings, so they are the same on every machine.`"
      >
        <p v-if="schedulingShapes.length === 0" class="text-sm text-ink-muted">
          This run did not include an acyclic shape, so no schedules were compared.
        </p>
        <template v-else>
          <div class="mb-4 flex flex-wrap gap-4">
            <label class="text-xs font-medium text-ink-muted">
              Graph shape
              <select
                v-model="schedulingShape"
                class="mt-1 block h-10 rounded-md border border-line-strong bg-raised px-2 text-sm text-ink hover:border-ink-faint"
              >
                <option v-for="id in schedulingShapes" :key="id" :value="id">
                  {{ SHAPE_META[id].label }}
                </option>
              </select>
            </label>
            <label class="text-xs font-medium text-ink-muted">
              Nodes
              <select
                v-model.number="schedulingSize"
                class="mt-1 block h-10 rounded-md border border-line-strong bg-raised px-2 text-sm text-ink hover:border-ink-faint"
              >
                <option v-for="size in schedulingSizes" :key="size" :value="size">
                  {{ formatCount(size) }}
                </option>
              </select>
            </label>
          </div>

          <ul class="space-y-2.5">
            <li
              v-for="row in schedulingRows"
              :key="row.strategy"
              class="grid grid-cols-[10rem_1fr] items-center gap-3"
            >
              <span class="truncate text-sm">{{ STRATEGY_META[row.strategy].label }}</span>
              <div class="flex items-center gap-2">
                <div
                  class="h-4 rounded-r"
                  :style="{
                    width: `calc(${share(row.makespan)}% - 5rem)`,
                    minWidth: '2px',
                    backgroundColor: STRATEGY_META[row.strategy].color,
                  }"
                  :title="`${STRATEGY_META[row.strategy].label}: ${formatDecimal(row.makespan)}`"
                />
                <span class="tabular text-sm">{{ formatDecimal(row.makespan) }}</span>
              </div>
            </li>
          </ul>

          <div class="mt-5 overflow-x-auto">
            <table class="w-full text-left text-sm" data-test="scheduling-table">
              <caption class="sr-only">
                Schedule quality of each strategy on the selected graph
              </caption>
              <thead class="text-xs text-ink-faint">
                <tr class="border-b border-line">
                  <th class="py-2 pr-4 font-medium">Strategy</th>
                  <th class="px-3 py-2 text-right font-medium">Workers</th>
                  <th class="px-3 py-2 text-right font-medium">Makespan</th>
                  <th class="px-3 py-2 text-right font-medium">Speed-up</th>
                  <th class="px-3 py-2 text-right font-medium">Utilisation</th>
                  <th class="px-3 py-2 text-right font-medium">Idle time</th>
                  <th class="py-2 pl-3 text-right font-medium">Above bound</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in schedulingRows"
                  :key="row.strategy"
                  class="border-b border-line last:border-b-0"
                >
                  <td class="py-2.5 pr-4">{{ STRATEGY_META[row.strategy].label }}</td>
                  <td class="tabular px-3 py-2.5 text-right">{{ row.workers }}</td>
                  <td class="tabular px-3 py-2.5 text-right">{{ formatDecimal(row.makespan) }}</td>
                  <td class="tabular px-3 py-2.5 text-right">{{ formatDecimal(row.speedup) }}×</td>
                  <td class="tabular px-3 py-2.5 text-right">
                    {{ formatPercent(row.utilization) }}
                  </td>
                  <td class="tabular px-3 py-2.5 text-right">
                    {{ formatDecimal(row.totalIdleTime) }}
                  </td>
                  <td class="tabular py-2.5 pl-3 text-right">
                    {{ formatGap(row.gapToLowerBound) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </UiCard>

      <UiNotice class="mt-6" tone="info" title="Reading these numbers">
        Times are wall-clock medians from one machine. Garbage collection was not controlled, so
        compare minimum and maximum before trusting a small difference. Measurements can support or
        contradict a claimed growth rate; they cannot prove it.
      </UiNotice>
    </template>
  </div>
</template>
