<script setup lang="ts">
import type {
  GraphStatistics,
  GraphValidationAnalysis,
  GraphVersionDetail,
} from '@graphforge/shared';

const route = useRoute();
const graphId = computed(() => String(route.params.id));
const api = useApi();

// The graph document and its statistics. The statistics are computed by the
// API (algorithm package); this page only displays them.
const { data, error, status, refresh } = useAsyncData(
  () => `graph-${graphId.value}`,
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

useHead({
  title: () => (data.value ? `Graph v${data.value.version.version} · GraphForge` : 'Graph'),
});

function downloadJson() {
  if (!data.value) return;
  const blob = new Blob([JSON.stringify(data.value.version.graph, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `graph-v${data.value.version.version}.json`;
  link.click();
  URL.revokeObjectURL(url);
}
</script>

<template>
  <div>
    <UiNotice v-if="error" tone="bad" title="Could not load this graph">
      <p>{{ describeError(error) }}</p>
      <div class="mt-3 flex gap-2">
        <UiButton size="sm" @click="refresh()">Try again</UiButton>
        <UiButton size="sm" variant="ghost" to="/projects">Back to projects</UiButton>
      </div>
    </UiNotice>

    <p v-else-if="loading" class="text-sm text-ink-muted">Loading…</p>

    <template v-else-if="data">
      <PageHeader :title="`Graph version ${data.version.version}`">
        <template #breadcrumb>
          <NuxtLink to="/projects" class="hover:text-ink">Projects</NuxtLink>
          <span class="mx-1.5">/</span>
          <NuxtLink :to="`/projects/${data.version.projectId}`" class="hover:text-ink">
            Project
          </NuxtLink>
          <span class="mx-1.5">/</span>
          <span>v{{ data.version.version }}</span>
        </template>
        <template #actions>
          <UiBadge :tone="data.statistics.isAcyclic ? 'ok' : 'bad'">
            {{ data.statistics.isAcyclic ? 'acyclic' : 'contains cycles' }}
          </UiBadge>
          <UiButton @click="downloadJson">Export JSON</UiButton>
        </template>
      </PageHeader>

      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <UiStat label="Nodes" :value="formatCount(data.statistics.nodeCount)" />
        <UiStat label="Edges" :value="formatCount(data.statistics.edgeCount)" />
        <UiStat
          label="Total duration"
          :value="formatDecimal(data.statistics.totalDuration)"
          hint="Sum of all task durations"
        />
        <UiStat
          label="Maximum depth"
          :value="data.statistics.maxDepth === null ? null : formatCount(data.statistics.maxDepth)"
          :hint="
            data.statistics.maxDepth === null
              ? 'Not defined for a cyclic graph'
              : 'Longest dependency chain, in edges'
          "
        />
        <UiStat
          label="Sources"
          :value="formatCount(data.statistics.sourceCount)"
          hint="Tasks without prerequisites"
        />
        <UiStat
          label="Sinks"
          :value="formatCount(data.statistics.sinkCount)"
          hint="Tasks nothing depends on"
        />
        <UiStat
          label="Circular dependency groups"
          :value="formatCount(data.statistics.cyclicComponentCount)"
          :tone="data.statistics.cyclicComponentCount > 0 ? 'bad' : 'ok'"
        />
        <UiStat label="Created" :value="formatDateTime(data.version.createdAt)" />
      </div>

      <UiCard
        class="mt-6"
        title="Tasks"
        :description="`First ${Math.min(50, data.version.graph.nodes.length)} of ${formatCount(data.version.graph.nodes.length)} nodes, in document order.`"
        flush
      >
        <p v-if="data.version.graph.nodes.length === 0" class="px-5 py-6 text-sm text-ink-muted">
          This graph is empty.
        </p>
        <div v-else class="overflow-x-auto">
          <table class="w-full text-left text-sm">
            <thead class="text-xs text-ink-faint">
              <tr class="border-b border-line">
                <th class="px-5 py-2.5 font-medium">Id</th>
                <th class="px-5 py-2.5 text-right font-medium">Duration</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="node in data.version.graph.nodes.slice(0, 50)"
                :key="node.id"
                class="border-b border-line last:border-b-0"
              >
                <td class="px-5 py-2 font-mono text-xs">{{ node.id }}</td>
                <td class="tabular px-5 py-2 text-right">{{ formatDecimal(node.duration) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </UiCard>
    </template>
  </div>
</template>
