<script setup lang="ts">
import { MAX_WORKERS, type VersionComparison, type VersionFigures } from '@graphforge/shared';

// Differences between two graph versions: /graphs/<before>/compare?with=<after>

const route = useRoute();
const beforeId = computed(() => String(route.params.id));
const afterId = computed(() => (typeof route.query.with === 'string' ? route.query.with : ''));
const api = useApi();

useHead({ title: 'Compare versions · GraphForge' });

const workers = ref(4);
const workersValid = computed(
  () => Number.isInteger(workers.value) && workers.value >= 1 && workers.value <= MAX_WORKERS,
);

const { data, error, status, refresh } = useAsyncData(
  () => `compare-${beforeId.value}-${afterId.value}`,
  () => {
    if (afterId.value === '') {
      return Promise.reject(new Error('Choose the version to compare with on the project page.'));
    }
    return api.post<VersionComparison>(`/api/graphs/${beforeId.value}/compare`, {
      other: afterId.value,
      workers: workers.value,
    });
  },
  { server: false, lazy: true, watch: [beforeId, afterId] },
);
const loading = computed(() => status.value === 'idle' || status.value === 'pending');

let debounce: ReturnType<typeof setTimeout> | undefined;
watch(workers, () => {
  clearTimeout(debounce);
  if (workersValid.value) debounce = setTimeout(() => refresh(), 300);
});
onBeforeUnmount(() => clearTimeout(debounce));

/** Rows of the figures table: label, value on each side, and how to format it. */
const FIGURES: { key: keyof VersionFigures; label: string; lowerIsBetter: boolean }[] = [
  { key: 'nodeCount', label: 'Tasks', lowerIsBetter: false },
  { key: 'edgeCount', label: 'Dependencies', lowerIsBetter: false },
  { key: 'totalWork', label: 'Total work', lowerIsBetter: true },
  { key: 'criticalPathLength', label: 'Critical path length', lowerIsBetter: true },
  { key: 'makespan', label: 'Makespan (best strategy)', lowerIsBetter: true },
];

const show = (value: unknown) =>
  typeof value === 'number' ? formatDecimal(value) : value === null ? '—' : String(value);

function change(key: keyof VersionFigures, lowerIsBetter: boolean) {
  const before = data.value?.figures.before[key];
  const after = data.value?.figures.after[key];
  if (typeof before !== 'number' || typeof after !== 'number') return null;
  const delta = after - before;
  if (delta === 0) return { text: 'no change', tone: 'text-ink-faint' };
  const better = lowerIsBetter ? delta < 0 : null;
  return {
    text: `${delta > 0 ? '+' : '−'}${formatDecimal(Math.abs(delta))}`,
    tone: better === null ? 'text-ink' : better ? 'text-ok' : 'text-bad',
  };
}

const noDifferences = computed(() => {
  const value = data.value;
  if (!value) return false;
  return (
    value.nodes.addedCount +
      value.nodes.removedCount +
      value.nodes.durationChangedCount +
      value.edges.addedCount +
      value.edges.removedCount ===
    0
  );
});

const more = (shown: number, total: number) =>
  total > shown ? ` and ${formatCount(total - shown)} more` : '';
</script>

<template>
  <div>
    <UiNotice v-if="error" class="mt-8" tone="bad" title="Could not compare these versions">
      <p>{{ describeError(error) }}</p>
      <div class="mt-3 flex gap-2">
        <UiButton size="sm" @click="refresh()">Try again</UiButton>
        <UiButton size="sm" variant="ghost" :to="`/graphs/${beforeId}`">Back to the graph</UiButton>
      </div>
    </UiNotice>

    <PageLoading v-else-if="loading && !data" label="Comparing…" />

    <template v-else-if="data">
      <PageHeader
        :title="`Version ${data.before.version} → version ${data.after.version}`"
        description="What changed between the two versions, and what that does to the build."
      >
        <template #breadcrumb>
          <NuxtLink to="/projects" class="hover:text-ink hover:underline">Projects</NuxtLink>
          <span class="mx-2 text-ink-faint" aria-hidden="true">/</span>
          <NuxtLink
            :to="`/projects/${data.before.projectId}`"
            class="hover:text-ink hover:underline"
          >
            {{ data.before.projectName }}
          </NuxtLink>
          <span class="mx-2 text-ink-faint" aria-hidden="true">/</span>
          <span>Compare</span>
        </template>
        <template #actions>
          <UiButton :to="`/graphs/${data.before.id}`">Open v{{ data.before.version }}</UiButton>
          <UiButton :to="`/graphs/${data.after.id}`">Open v{{ data.after.version }}</UiButton>
        </template>
      </PageHeader>

      <UiNotice
        v-if="data.before.projectId !== data.after.projectId"
        class="mb-4"
        tone="info"
        title="These versions belong to different projects"
      >
        “{{ data.before.projectName }}” and “{{ data.after.projectName }}”.
      </UiNotice>

      <UiCard title="Build figures">
        <template #actions>
          <label class="inline-flex items-center gap-2 text-xs text-ink-muted">
            Workers
            <input
              v-model.number="workers"
              type="number"
              min="1"
              :max="MAX_WORKERS"
              step="1"
              class="h-10 w-20 rounded-md border border-line-strong bg-canvas px-2 text-sm hover:border-ink-faint"
              :aria-invalid="!workersValid"
            />
            <span v-if="loading" class="text-ink-faint" aria-live="polite">updating…</span>
          </label>
        </template>
        <div class="relative overflow-x-auto">
          <table class="tabular w-full text-left text-sm" data-test="figures">
            <caption class="sr-only">
              Figures of both versions
            </caption>
            <thead class="text-xs text-ink-faint">
              <tr>
                <th class="py-2 pr-4 font-medium"></th>
                <th class="px-3 py-2 text-right font-medium">v{{ data.before.version }}</th>
                <th class="px-3 py-2 text-right font-medium">v{{ data.after.version }}</th>
                <th class="py-2 pl-3 text-right font-medium">Change</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in FIGURES" :key="row.key" class="border-t border-line">
                <th scope="row" class="py-2 pr-4 font-normal text-ink-muted">{{ row.label }}</th>
                <td class="px-3 py-2 text-right">{{ show(data.figures.before[row.key]) }}</td>
                <td class="px-3 py-2 text-right">{{ show(data.figures.after[row.key]) }}</td>
                <td class="py-2 pl-3 text-right" :class="change(row.key, row.lowerIsBetter)?.tone">
                  {{ change(row.key, row.lowerIsBetter)?.text ?? '—' }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-3 text-xs text-ink-faint">
          Makespan: the shortest schedule of the three parallel strategies on
          {{ data.workers }} worker(s). “—” means the version has a circular dependency and cannot
          be scheduled.
        </p>
      </UiCard>

      <UiCard class="mt-6" title="Critical path">
        <div class="grid gap-4 md:grid-cols-2">
          <div v-for="side in ['before', 'after'] as const" :key="side">
            <p class="text-xs text-ink-muted">
              v{{ data[side].version }}
              <template v-if="data.figures[side].criticalPathLength !== null">
                · length {{ formatDecimal(data.figures[side].criticalPathLength!) }}
              </template>
            </p>
            <p
              v-if="data.figures[side].criticalPath"
              class="mt-1 font-mono text-xs leading-5 break-words"
            >
              {{ data.figures[side].criticalPath!.join(' → ') }}
            </p>
            <p v-else class="mt-1 text-xs text-bad">No critical path: the graph has a cycle.</p>
          </div>
        </div>
      </UiCard>

      <UiNotice v-if="noDifferences" class="mt-6" tone="info" title="The graphs are identical">
        Same tasks, same durations, same dependencies.
      </UiNotice>

      <div v-else class="mt-6 grid gap-6 lg:grid-cols-2">
        <UiCard
          title="Tasks"
          :description="`${formatCount(data.nodes.addedCount)} added · ${formatCount(data.nodes.removedCount)} removed · ${formatCount(data.nodes.durationChangedCount)} with a new duration · ${formatCount(data.nodes.unchangedCount)} unchanged`"
        >
          <div class="space-y-4 text-xs" data-test="task-changes">
            <div v-if="data.nodes.addedCount > 0">
              <p class="font-medium text-ok">Added</p>
              <p class="mt-1 font-mono leading-5 break-words">
                {{ data.nodes.added.join(', ')
                }}{{ more(data.nodes.added.length, data.nodes.addedCount) }}
              </p>
            </div>
            <div v-if="data.nodes.removedCount > 0">
              <p class="font-medium text-bad">Removed</p>
              <p class="mt-1 font-mono leading-5 break-words">
                {{ data.nodes.removed.join(', ')
                }}{{ more(data.nodes.removed.length, data.nodes.removedCount) }}
              </p>
            </div>
            <div v-if="data.nodes.durationChangedCount > 0">
              <p class="font-medium text-warn">New duration (largest change first)</p>
              <ul class="tabular mt-1 space-y-0.5">
                <li v-for="entry in data.nodes.durationChanged" :key="entry.id">
                  <code class="font-mono text-ink">{{ entry.id }}</code>
                  <span class="ml-1.5 text-ink-muted">
                    {{ formatDecimal(entry.before) }} → {{ formatDecimal(entry.after) }}
                  </span>
                </li>
              </ul>
              <p
                v-if="data.nodes.durationChangedCount > data.nodes.durationChanged.length"
                class="mt-1 text-ink-faint"
              >
                {{ more(data.nodes.durationChanged.length, data.nodes.durationChangedCount) }}
              </p>
            </div>
            <p
              v-if="
                data.nodes.addedCount +
                  data.nodes.removedCount +
                  data.nodes.durationChangedCount ===
                0
              "
              class="text-ink-faint"
            >
              No task changed.
            </p>
          </div>
        </UiCard>

        <UiCard
          title="Dependencies"
          :description="`${formatCount(data.edges.addedCount)} added · ${formatCount(data.edges.removedCount)} removed`"
        >
          <div class="space-y-4 text-xs" data-test="edge-changes">
            <div v-if="data.edges.addedCount > 0">
              <p class="font-medium text-ok">Added</p>
              <ul class="mt-1 space-y-0.5 font-mono">
                <li v-for="edge in data.edges.added" :key="`${edge.from}>${edge.to}`">
                  {{ edge.from }} → {{ edge.to }}
                </li>
              </ul>
              <p class="text-ink-faint">
                {{ more(data.edges.added.length, data.edges.addedCount) }}
              </p>
            </div>
            <div v-if="data.edges.removedCount > 0">
              <p class="font-medium text-bad">Removed</p>
              <ul class="mt-1 space-y-0.5 font-mono">
                <li v-for="edge in data.edges.removed" :key="`${edge.from}>${edge.to}`">
                  {{ edge.from }} → {{ edge.to }}
                </li>
              </ul>
              <p class="text-ink-faint">
                {{ more(data.edges.removed.length, data.edges.removedCount) }}
              </p>
            </div>
            <p v-if="data.edges.addedCount + data.edges.removedCount === 0" class="text-ink-faint">
              No dependency changed.
            </p>
          </div>
        </UiCard>
      </div>
    </template>
  </div>
</template>
