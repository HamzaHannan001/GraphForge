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
      <template v-if="data" #figures>
        <span :title="`${formatCount(data.graphVersionCount)} graph versions stored`">
          <b class="text-ink">{{ formatCount(data.projectCount) }}</b>
          {{ data.projectCount === 1 ? 'project' : 'projects' }}
        </span>
        <span title="Tasks in the current graph of every project">
          <b class="text-ink">{{ formatCount(data.totalNodes) }}</b> nodes
        </span>
        <span title="Dependencies between those tasks">
          <b class="text-ink">{{ formatCount(data.totalEdges) }}</b> edges
        </span>
        <span title="Longest dependency chain, averaged over acyclic graphs">
          Average depth
          <b class="text-ink">{{
            data.averageGraphDepth !== null ? formatDecimal(data.averageGraphDepth) : '–'
          }}</b>
        </span>
      </template>
    </PageHeader>

    <UiNotice v-if="error" tone="bad" title="Could not load the dashboard">
      <p>{{ describeError(error) }}</p>
      <UiButton class="mt-3" size="sm" @click="refresh()">Try again</UiButton>
    </UiNotice>

    <template v-else>
      <!-- One figure leads: whether every stored graph can be scheduled. -->
      <section
        class="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-line pb-8"
        aria-label="Schedulability"
        :aria-busy="loading"
      >
        <p
          class="tabular text-6xl leading-none font-bold"
          :class="data ? (data.projectsWithCycles > 0 ? 'text-bad' : 'text-ok') : 'text-ink-faint'"
        >
          {{ data ? formatCount(data.projectsWithCycles) : '–' }}
        </p>
        <div class="max-w-xl">
          <p class="text-lg font-semibold text-ink">
            {{ data && data.projectsWithCycles === 1 ? 'Project' : 'Projects' }} with circular
            dependencies
          </p>
          <p class="mt-0.5 text-sm text-ink-muted">
            <template v-if="!data">Checking every stored graph…</template>
            <template v-else-if="data.projectsWithCycles === 0">
              Every project's current graph can be scheduled.
            </template>
            <template v-else>
              {{ formatCount(data.cyclicComponentCount) }} circular dependency
              {{ data.cyclicComponentCount === 1 ? 'group blocks' : 'groups block' }} scheduling.
              Open the project and run “Find cycles” to see where.
            </template>
          </p>
        </div>
      </section>

      <UiCard
        class="mt-6"
        title="Recent graph versions"
        description="The latest graphs imported or saved, across all projects, newest first."
        flush
      >
        <p v-if="loading" class="px-5 py-6 text-sm text-ink-muted" role="status">Loading…</p>
        <div v-else-if="data && data.recentVersions.length === 0" class="px-5 py-8 text-center">
          <p class="text-sm text-ink-muted">No graphs yet.</p>
          <p class="mt-1 text-xs text-ink-faint">
            Create a project and import a dependency graph to get started.
          </p>
          <UiButton class="mt-4" variant="primary" size="sm" to="/projects">
            Create a project
          </UiButton>
        </div>
        <div v-else-if="data" class="relative overflow-x-auto">
          <table class="w-full text-left text-sm">
            <thead class="text-xs text-ink-muted">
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
                    class="font-semibold underline-offset-4 hover:underline"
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
