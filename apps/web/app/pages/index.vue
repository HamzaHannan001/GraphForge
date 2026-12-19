<script setup lang="ts">
import { APP_TAGLINE, type DashboardSummary } from '@graphforge/shared';

useHead({ title: 'Dashboard · GraphForge' });

const api = useApi();

// Loaded in the browser so the page shell renders even when the API is down.
const { data, error, status, refresh } = useAsyncData(
  'dashboard',
  () => api.get<DashboardSummary>('/api/dashboard'),
  { server: false, lazy: true },
);

const loading = computed(() => status.value === 'idle' || status.value === 'pending');
</script>

<template>
  <div>
    <PageHeader title="Dashboard" :description="APP_TAGLINE">
      <template #actions>
        <UiButton variant="primary" to="/projects">Open projects</UiButton>
      </template>
    </PageHeader>

    <UiNotice v-if="error" tone="bad" title="Could not load the dashboard">
      <p>{{ describeError(error) }}</p>
      <UiButton class="mt-3" size="sm" @click="refresh()">Try again</UiButton>
    </UiNotice>

    <template v-else>
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" :aria-busy="loading">
        <UiStat
          label="Projects"
          :value="data ? formatCount(data.projectCount) : null"
          :hint="data ? `${formatCount(data.graphVersionCount)} graph versions stored` : undefined"
        />
        <UiStat
          label="Nodes"
          :value="data ? formatCount(data.totalNodes) : null"
          hint="In the current graph of every project"
        />
        <UiStat
          label="Edges"
          :value="data ? formatCount(data.totalEdges) : null"
          hint="Dependencies between those nodes"
        />
        <UiStat
          label="Projects with cycles"
          :value="data ? formatCount(data.projectsWithCycles) : null"
          :tone="data && data.projectsWithCycles > 0 ? 'bad' : 'ok'"
          :hint="
            data
              ? `${formatCount(data.cyclicComponentCount)} circular dependency groups`
              : undefined
          "
        />
        <UiStat
          label="Average graph depth"
          :value="
            data && data.averageGraphDepth !== null ? formatDecimal(data.averageGraphDepth) : null
          "
          hint="Longest dependency chain, averaged over acyclic graphs"
        />
      </div>

      <UiCard
        class="mt-6"
        title="Recent graph versions"
        description="The latest graphs imported or saved, across all projects."
        flush
      >
        <p v-if="loading" class="px-5 py-6 text-sm text-ink-muted">Loading…</p>
        <div v-else-if="data && data.recentVersions.length === 0" class="px-5 py-8 text-center">
          <p class="text-sm text-ink-muted">No graphs yet.</p>
          <p class="mt-1 text-xs text-ink-faint">
            Create a project and import a dependency graph to get started.
          </p>
          <UiButton class="mt-4" variant="primary" size="sm" to="/projects">
            Create a project
          </UiButton>
        </div>
        <div v-else-if="data" class="overflow-x-auto">
          <table class="w-full text-left text-sm">
            <thead class="text-xs text-ink-faint">
              <tr class="border-b border-line">
                <th class="px-5 py-2.5 font-medium">Project</th>
                <th class="px-5 py-2.5 font-medium">Version</th>
                <th class="px-5 py-2.5 text-right font-medium">Nodes</th>
                <th class="px-5 py-2.5 text-right font-medium">Edges</th>
                <th class="px-5 py-2.5 font-medium">Created</th>
                <th class="px-5 py-2.5"><span class="sr-only">Open</span></th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="version in data.recentVersions"
                :key="version.id"
                class="border-b border-line last:border-b-0"
              >
                <td class="px-5 py-3">
                  <NuxtLink
                    :to="`/projects/${version.projectId}`"
                    class="font-medium hover:text-accent"
                  >
                    {{ version.projectName }}
                  </NuxtLink>
                </td>
                <td class="px-5 py-3">
                  <UiBadge>v{{ version.version }}</UiBadge>
                </td>
                <td class="tabular px-5 py-3 text-right">{{ formatCount(version.nodeCount) }}</td>
                <td class="tabular px-5 py-3 text-right">{{ formatCount(version.edgeCount) }}</td>
                <td class="px-5 py-3 text-ink-muted">{{ formatDateTime(version.createdAt) }}</td>
                <td class="px-5 py-3 text-right">
                  <UiButton size="sm" variant="ghost" :to="`/graphs/${version.id}`">
                    Open graph
                  </UiButton>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UiCard>
    </template>
  </div>
</template>
