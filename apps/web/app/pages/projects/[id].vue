<script setup lang="ts">
import {
  graphInputSchema,
  type GraphIssueInfo,
  type GraphVersionSummary,
  type ProjectDetail,
} from '@graphforge/shared';

const route = useRoute();
const projectId = computed(() => String(route.params.id));
const api = useApi();

const { data, error, status, refresh } = useAsyncData(
  () => `project-${projectId.value}`,
  () => api.get<ProjectDetail>(`/api/projects/${projectId.value}`),
  { server: false, lazy: true, watch: [projectId] },
);

const loading = computed(() => status.value === 'idle' || status.value === 'pending');

useHead({ title: () => `${data.value?.name ?? 'Project'} · GraphForge` });

// --- Import -----------------------------------------------------------------

const EXAMPLE_GRAPH = {
  nodes: [
    { id: 'DB', duration: 5 },
    { id: 'AUTH', duration: 8 },
    { id: 'DASH', duration: 10 },
    { id: 'ANALYTICS', duration: 12 },
    { id: 'REPORT', duration: 6 },
  ],
  edges: [
    { from: 'DB', to: 'AUTH' },
    { from: 'DB', to: 'ANALYTICS' },
    { from: 'AUTH', to: 'DASH' },
    { from: 'ANALYTICS', to: 'REPORT' },
  ],
};

const documentText = ref('');
const importing = ref(false);
const importError = ref<string | null>(null);
const importIssues = ref<{ path: string; message: string }[]>([]);

function useExample() {
  documentText.value = JSON.stringify(EXAMPLE_GRAPH, null, 2);
  importError.value = null;
  importIssues.value = [];
}

async function onFileSelected(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file === undefined) return;
  documentText.value = await file.text();
  importError.value = null;
  importIssues.value = [];
  // Allow selecting the same file again later.
  input.value = '';
}

async function importGraph() {
  importError.value = null;
  importIssues.value = [];

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(documentText.value);
  } catch {
    importError.value = 'This is not valid JSON.';
    return;
  }

  // Check the document's shape here for instant feedback. Structural rules
  // (duplicates, unknown references) are checked by the API.
  const shape = graphInputSchema.safeParse(parsedJson);
  if (!shape.success) {
    importError.value = 'The document does not match the graph format.';
    importIssues.value = shape.error.issues
      .slice(0, 20)
      .map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
    return;
  }

  importing.value = true;
  try {
    const version = await api.post<GraphVersionSummary>(
      `/api/projects/${projectId.value}/graphs`,
      shape.data,
    );
    await navigateTo(`/graphs/${version.id}`);
  } catch (cause) {
    importError.value = describeError(cause);
    if (cause instanceof ApiError && Array.isArray(cause.details)) {
      importIssues.value = (cause.details as GraphIssueInfo[])
        .slice(0, 20)
        .map((issue) => ({ path: issue.path, message: issue.message }));
    }
  } finally {
    importing.value = false;
  }
}
</script>

<template>
  <div>
    <UiNotice v-if="error" tone="bad" title="Could not load this project">
      <p>{{ describeError(error) }}</p>
      <div class="mt-3 flex gap-2">
        <UiButton size="sm" @click="refresh()">Try again</UiButton>
        <UiButton size="sm" variant="ghost" to="/projects">Back to projects</UiButton>
      </div>
    </UiNotice>

    <p v-else-if="loading" class="text-sm text-ink-muted">Loading…</p>

    <template v-else-if="data">
      <PageHeader :title="data.name" :description="data.description || undefined">
        <template #breadcrumb>
          <NuxtLink to="/projects" class="hover:text-ink">Projects</NuxtLink>
          <span class="mx-1.5">/</span>
          <span>{{ data.name }}</span>
        </template>
        <template v-if="data.latestVersion" #actions>
          <UiButton variant="primary" :to="`/graphs/${data.latestVersion.id}`">
            Open current graph
          </UiButton>
        </template>
      </PageHeader>

      <div class="grid gap-6 lg:grid-cols-2">
        <UiCard
          title="Graph versions"
          description="Versions are immutable. Saving a change creates the next version."
          flush
        >
          <div v-if="data.versions.length === 0" class="px-5 py-10 text-center">
            <p class="text-sm text-ink-muted">This project has no graph yet.</p>
            <p class="mt-1 text-xs text-ink-faint">Import a graph to create version 1.</p>
          </div>
          <ul v-else>
            <li
              v-for="version in data.versions"
              :key="version.id"
              class="flex items-center justify-between gap-4 border-b border-line px-5 py-3 last:border-b-0"
            >
              <div class="flex items-center gap-3">
                <UiBadge :tone="version.id === data.latestVersion?.id ? 'accent' : 'neutral'">
                  v{{ version.version }}
                </UiBadge>
                <div>
                  <p class="tabular text-sm">
                    {{ formatCount(version.nodeCount) }} nodes ·
                    {{ formatCount(version.edgeCount) }} edges
                  </p>
                  <p class="text-xs text-ink-faint">{{ formatDateTime(version.createdAt) }}</p>
                </div>
              </div>
              <UiButton size="sm" :to="`/graphs/${version.id}`">Open</UiButton>
            </li>
          </ul>
        </UiCard>

        <UiCard
          title="Import a graph"
          description="Paste or load a JSON document. It is stored as a new version."
        >
          <div class="flex flex-wrap items-center gap-2">
            <label
              class="inline-flex h-8 cursor-pointer items-center rounded-md border border-line-strong bg-raised px-3 text-xs font-medium hover:border-ink-faint"
            >
              Choose file…
              <input
                type="file"
                accept=".json,application/json"
                class="sr-only"
                @change="onFileSelected"
              />
            </label>
            <UiButton size="sm" variant="ghost" @click="useExample">Use example graph</UiButton>
          </div>

          <label for="graph-document" class="sr-only">Graph JSON document</label>
          <textarea
            id="graph-document"
            v-model="documentText"
            rows="12"
            spellcheck="false"
            placeholder='{ "nodes": [{ "id": "A", "duration": 3 }], "edges": [] }'
            class="mt-3 w-full rounded-md border border-line-strong bg-canvas px-3 py-2 font-mono text-xs leading-5 placeholder:text-ink-faint"
          />
          <p class="mt-2 text-xs text-ink-faint">
            An edge <code class="font-mono">from → to</code> means
            <code class="font-mono">from</code> must finish before
            <code class="font-mono">to</code> can begin.
          </p>

          <UiNotice v-if="importError" class="mt-3" tone="bad" :title="importError">
            <ul v-if="importIssues.length > 0" class="space-y-1 text-xs">
              <li v-for="(issue, index) in importIssues" :key="index">
                <code class="font-mono text-ink">{{ issue.path || 'document' }}</code>
                — {{ issue.message }}
              </li>
            </ul>
            <p v-else class="text-xs">Fix the document and try again.</p>
          </UiNotice>

          <UiButton
            class="mt-4"
            variant="primary"
            :loading="importing"
            :disabled="documentText.trim() === ''"
            @click="importGraph"
          >
            Import as new version
          </UiButton>
        </UiCard>
      </div>
    </template>
  </div>
</template>
