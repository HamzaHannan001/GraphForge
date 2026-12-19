<script setup lang="ts">
import type { GraphBenchmark, GraphVersionDetail } from '@graphforge/shared';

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

const runs = ref(10);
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
      warmup: 2,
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
    <p v-if="loading" class="text-sm text-ink-muted" aria-live="polite">Loading graph…</p>

    <UiNotice v-else-if="error" tone="bad" title="Could not load this graph">
      <p>{{ describeError(error) }}</p>
      <UiButton class="mt-3" size="sm" @click="refresh()">Try again</UiButton>
    </UiNotice>

    <template v-else-if="version">
      <PageHeader
        title="Benchmark this graph"
        :description="`Version ${version.version} · ${formatCount(version.graph.nodes.length)} nodes · ${formatCount(version.graph.edges.length)} edges`"
      >
        <template #breadcrumb>
          <NuxtLink :to="`/graphs/${version.id}`" class="hover:text-ink">← Back to graph</NuxtLink>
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
              class="mt-1 block h-9 rounded-md border border-line-strong bg-raised px-2 text-sm text-ink"
              :disabled="measuring"
            >
              <option v-for="option in RUN_OPTIONS" :key="option" :value="option">
                {{ option }}
              </option>
            </select>
          </label>
          <UiButton variant="primary" :loading="measuring" @click="measure">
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
