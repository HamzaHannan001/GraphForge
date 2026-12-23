<script setup lang="ts">
import {
  maxTotalBenchmarkRuns,
  type GraphBenchmark,
  type GraphVersionDetail,
} from '@graphforge/shared';

const RUN_OPTIONS = [5, 10, 20, 30];

const route = useRoute();
const graphId = computed(() => String(route.params.id));
const api = useApi();

useHead({ title: 'Benchmark graph · GraphForge' });

const {
  data: version,
  error,
  status,
  refresh,
} = useAsyncData(
  () => `benchmark-${graphId.value}`,
  () => api.get<GraphVersionDetail>(`/api/graphs/${graphId.value}`),
  { server: false, lazy: true, watch: [graphId] },
);
const loading = computed(() => status.value === 'idle' || status.value === 'pending');

// The measurement blocks the API, so large graphs get fewer runs. The API
// enforces the same limit; computing it here keeps the form from offering
// choices that would be refused.
const allowedRuns = computed(() =>
  version.value
    ? maxTotalBenchmarkRuns(version.value.graph.nodes.length, version.value.graph.edges.length)
    : RUN_OPTIONS[RUN_OPTIONS.length - 1]! + 2,
);
const warmup = computed(() => (allowedRuns.value >= 7 ? 2 : allowedRuns.value >= 3 ? 1 : 0));
const runOptions = computed(() => {
  const most = allowedRuns.value - warmup.value;
  const fitting = RUN_OPTIONS.filter((option) => option <= most);
  if (fitting.length > 0) return fitting;
  return most >= 1 ? [most] : [];
});
const limited = computed(() => runOptions.value.length < RUN_OPTIONS.length || warmup.value < 2);

const runs = ref(10);
watch(
  runOptions,
  (options) => {
    if (options.includes(runs.value)) return;
    // The largest choice that is not above the usual 10.
    runs.value = options.filter((option) => option <= 10).pop() ?? options[0] ?? 0;
  },
  { immediate: true },
);
const result = ref<GraphBenchmark | null>(null);
const measuring = ref(false);
const failure = ref<string | null>(null);

watch(graphId, () => {
  result.value = null;
  failure.value = null;
});

// The API times the algorithms inside its own process and returns the figures.
async function measure() {
  measuring.value = true;
  failure.value = null;
  try {
    result.value = await api.post<GraphBenchmark>(`/api/graphs/${graphId.value}/benchmark`, {
      runs: runs.value,
      warmup: warmup.value,
    });
  } catch (cause) {
    result.value = null;
    failure.value = describeError(cause);
  } finally {
    measuring.value = false;
  }
}
</script>

<template>
  <div>
    <PageLoading v-if="loading" label="Loading graph…" />

    <UiNotice v-else-if="error" class="mt-8" tone="bad" title="Could not load this graph">
      <p>{{ describeError(error) }}</p>
      <UiButton class="mt-3" size="sm" @click="refresh()">Try again</UiButton>
    </UiNotice>

    <template v-else-if="version">
      <PageHeader
        title="Benchmark this graph"
        :description="`Version ${version.version} · ${formatCount(version.graph.nodes.length)} nodes · ${formatCount(version.graph.edges.length)} edges`"
      >
        <template #breadcrumb>
          <NuxtLink to="/projects" class="hover:text-ink hover:underline">Projects</NuxtLink>
          <span class="mx-2 text-ink-faint" aria-hidden="true">/</span>
          <NuxtLink :to="`/projects/${version.projectId}`" class="hover:text-ink hover:underline">
            {{ version.projectName }}
          </NuxtLink>
          <span class="mx-2 text-ink-faint" aria-hidden="true">/</span>
          <NuxtLink :to="`/graphs/${version.id}`" class="hover:text-ink hover:underline">
            v{{ version.version }}
          </NuxtLink>
          <span class="mx-2 text-ink-faint" aria-hidden="true">/</span>
          <span aria-current="page">Benchmark</span>
        </template>
        <template #actions>
          <UiButton to="/benchmarks">Published benchmarks</UiButton>
        </template>
      </PageHeader>

      <UiCard
        title="Time the algorithms"
        description="The API runs each algorithm on this graph several times and reports the median. Only the algorithm call is timed: no network or database time is included."
      >
        <div class="flex flex-wrap items-end gap-4">
          <label class="text-xs font-medium text-ink-muted">
            Timed runs per algorithm
            <select
              v-model.number="runs"
              class="mt-1 block h-10 rounded-md border border-line-strong bg-raised px-2 text-sm text-ink hover:border-ink-faint"
              :disabled="measuring"
            >
              <option v-for="option in runOptions" :key="option" :value="option">
                {{ option }}
              </option>
            </select>
          </label>
          <UiButton
            variant="primary"
            :loading="measuring"
            :disabled="runOptions.length === 0"
            @click="measure"
          >
            {{ result ? 'Measure again' : 'Measure' }}
          </UiButton>
          <p class="pb-2 text-xs text-ink-faint" aria-live="polite">
            {{
              measuring
                ? 'Measuring… the server is busy until this finishes.'
                : 'Results differ a little from run to run.'
            }}
          </p>
        </div>

        <UiNotice
          v-if="runOptions.length === 0"
          class="mt-4"
          tone="warn"
          title="Too large to measure here"
          data-test="benchmark-limit"
        >
          Measuring blocks the API while it runs, so graphs of this size are not measured through
          it. Run <code class="font-mono">pnpm benchmark</code> on the command line instead.
        </UiNotice>
        <p v-else-if="limited" class="mt-3 text-xs text-ink-faint" data-test="benchmark-limit">
          This is a large graph, so at most {{ allowedRuns }} runs in total (warm-up and timed) are
          allowed per request: measuring blocks the API while it runs.
        </p>

        <UiNotice v-if="failure" class="mt-4" tone="bad" title="Measurement failed">
          {{ failure }}
        </UiNotice>

        <template v-if="result">
          <UiNotice
            v-if="result.cyclic"
            class="mt-4"
            tone="warn"
            title="This graph contains a circular dependency"
          >
            Not measured because they need an acyclic graph:
            {{ result.skipped.map(algorithmLabel).join(', ') }}.
          </UiNotice>

          <div class="mt-5 overflow-x-auto">
            <table class="w-full text-left text-sm" data-test="graph-benchmark-table">
              <caption class="sr-only">
                Running time of each algorithm on this graph
              </caption>
              <thead class="text-xs text-ink-faint">
                <tr class="border-b border-line">
                  <th class="py-2 pr-4 font-medium">Algorithm</th>
                  <th class="px-3 py-2 font-medium">Claimed</th>
                  <th class="px-3 py-2 text-right font-medium">Runs</th>
                  <th class="px-3 py-2 text-right font-medium">Median ms</th>
                  <th class="px-3 py-2 text-right font-medium">Min ms</th>
                  <th class="px-3 py-2 text-right font-medium">Max ms</th>
                  <th class="px-3 py-2 text-right font-medium">Std. dev.</th>
                  <th class="py-2 pl-3 text-right font-medium">ns / element</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in result.rows"
                  :key="row.algorithm"
                  class="border-b border-line last:border-b-0"
                >
                  <td class="py-2 pr-4">{{ algorithmLabel(row.algorithm) }}</td>
                  <td class="px-3 py-2 font-mono text-xs text-ink-muted">{{ row.expected }}</td>
                  <td class="tabular px-3 py-2 text-right">{{ row.runs }}</td>
                  <td class="tabular px-3 py-2 text-right">{{ formatMs(row.medianMs) }}</td>
                  <td class="tabular px-3 py-2 text-right">{{ formatMs(row.minMs) }}</td>
                  <td class="tabular px-3 py-2 text-right">{{ formatMs(row.maxMs) }}</td>
                  <td class="tabular px-3 py-2 text-right">{{ formatMs(row.stddevMs) }}</td>
                  <td class="tabular py-2 pl-3 text-right">
                    {{ formatDecimal(row.nsPerElement) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="mt-3 text-xs text-ink-faint">
            Measured on the API server: {{ result.environment.cpuModel }}, Node
            {{ result.environment.node }}, after {{ result.warmupRuns }} warm-up runs. Small graphs
            finish in microseconds, where timer resolution is a large share of the figure.
          </p>
        </template>
      </UiCard>
    </template>
  </div>
</template>
