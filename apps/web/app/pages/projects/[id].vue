<script setup lang="ts">
import {
  graphInputSchema,
  updateProjectSchema,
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

// --- Rename / delete -------------------------------------------------------

type Panel = 'none' | 'edit' | 'delete';
const panel = ref<Panel>('none');
const editForm = reactive({ name: '', description: '' });
const saving = ref(false);
const deleting = ref(false);
const manageError = ref<string | null>(null);

function openPanel(next: Panel) {
  manageError.value = null;
  if (next === 'edit' && data.value) {
    editForm.name = data.value.name;
    editForm.description = data.value.description;
  }
  panel.value = panel.value === next ? 'none' : next;
}

async function saveProject() {
  manageError.value = null;
  const parsed = updateProjectSchema.safeParse(editForm);
  if (!parsed.success) {
    manageError.value = parsed.error.issues[0]?.message ?? 'Check the fields.';
    return;
  }
  saving.value = true;
  try {
    data.value = await api.patch<ProjectDetail>(`/api/projects/${projectId.value}`, parsed.data);
    panel.value = 'none';
  } catch (cause) {
    manageError.value = describeError(cause);
  } finally {
    saving.value = false;
  }
}

async function deleteProject() {
  manageError.value = null;
  deleting.value = true;
  try {
    await api.delete(`/api/projects/${projectId.value}`);
    // Lists elsewhere must not show the deleted project from cache.
    clearNuxtData();
    await navigateTo('/projects');
  } catch (cause) {
    manageError.value = describeError(cause);
    deleting.value = false;
  }
}

// --- Compare two versions ---------------------------------------------------

const compareBefore = ref('');
const compareAfter = ref('');
// Default: the previous version against the latest one.
watch(
  data,
  (project) => {
    const versions = project?.versions ?? [];
    if (versions.length >= 2) {
      compareAfter.value = versions[0]!.id;
      compareBefore.value = versions[1]!.id;
    }
  },
  { immediate: true },
);

function openComparison() {
  if (compareBefore.value === '' || compareAfter.value === '') return;
  return navigateTo(`/graphs/${compareBefore.value}/compare?with=${compareAfter.value}`);
}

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
    <UiNotice v-if="error" class="mt-8" tone="bad" title="Could not load this project">
      <p>{{ describeError(error) }}</p>
      <div class="mt-3 flex gap-2">
        <UiButton size="sm" @click="refresh()">Try again</UiButton>
        <UiButton size="sm" variant="ghost" to="/projects">Back to projects</UiButton>
      </div>
    </UiNotice>

    <PageLoading v-else-if="loading" />

    <template v-else-if="data">
      <PageHeader :title="data.name" :description="data.description || undefined">
        <template #breadcrumb>
          <NuxtLink to="/projects" class="hover:text-ink hover:underline">Projects</NuxtLink>
          <span class="mx-2 text-ink-faint" aria-hidden="true">/</span>
          <span aria-current="page">{{ data.name }}</span>
        </template>
        <template #actions>
          <!-- Delete sits apart from the everyday actions, so it is never hit by accident. -->
          <UiButton class="mr-4" variant="danger" @click="openPanel('delete')">
            <UiIcon name="trash" />
            Delete
          </UiButton>
          <UiButton @click="openPanel('edit')">
            <UiIcon name="pencil" />
            Edit
          </UiButton>
          <UiButton
            v-if="data.latestVersion"
            variant="primary"
            :to="`/graphs/${data.latestVersion.id}`"
          >
            Open current graph
          </UiButton>
        </template>
      </PageHeader>

      <UiCard v-if="panel === 'edit'" class="mb-6" title="Edit project">
        <form class="grid gap-4 sm:grid-cols-2" novalidate @submit.prevent="saveProject">
          <div>
            <label for="edit-project-name" class="text-xs font-medium text-ink-muted">Name</label>
            <input
              id="edit-project-name"
              v-model="editForm.name"
              type="text"
              maxlength="120"
              autocomplete="off"
              class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-canvas px-3 text-sm hover:border-ink-faint"
            />
          </div>
          <div>
            <label for="edit-project-description" class="text-xs font-medium text-ink-muted">
              Description <span class="text-ink-faint">(optional)</span>
            </label>
            <input
              id="edit-project-description"
              v-model="editForm.description"
              type="text"
              maxlength="2000"
              class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-canvas px-3 text-sm hover:border-ink-faint"
            />
          </div>
          <p v-if="manageError" class="text-xs text-bad sm:col-span-2" role="alert">
            {{ manageError }}
          </p>
          <div class="flex gap-2 sm:col-span-2">
            <UiButton type="submit" variant="primary" :loading="saving">Save changes</UiButton>
            <UiButton variant="ghost" @click="panel = 'none'">Cancel</UiButton>
          </div>
        </form>
      </UiCard>

      <UiNotice v-if="panel === 'delete'" class="mb-6" tone="bad" :title="`Delete “${data.name}”?`">
        <p>
          This removes the project and all
          {{ data.versionCount === 1 ? '1 graph version' : `${data.versionCount} graph versions` }}.
          It cannot be undone.
        </p>
        <p v-if="manageError" class="mt-2 text-xs" role="alert">{{ manageError }}</p>
        <div class="mt-3 flex gap-2">
          <UiButton size="sm" variant="danger" :loading="deleting" @click="deleteProject">
            Delete project
          </UiButton>
          <UiButton size="sm" variant="ghost" @click="panel = 'none'">Cancel</UiButton>
        </div>
      </UiNotice>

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
              v-for="(version, index) in data.versions"
              :key="version.id"
              class="flex items-center justify-between gap-4 border-b border-line px-5 py-3 last:border-b-0"
            >
              <div class="flex items-center gap-3">
                <UiBadge :tone="version.id === data.latestVersion?.id ? 'ok' : 'neutral'">
                  v{{ version.version }}
                </UiBadge>
                <div>
                  <p class="tabular text-sm">
                    {{ formatCount(version.nodeCount) }} nodes ·
                    {{ formatCount(version.edgeCount) }} edges
                  </p>
                  <p class="text-xs text-ink-faint">
                    {{ formatDateTime(version.createdAt)
                    }}<template v-if="version.id === data.latestVersion?.id">
                      · current version</template
                    >
                  </p>
                </div>
              </div>
              <div class="flex shrink-0 items-center gap-2">
                <!-- Versions are listed newest first, so the next row is the previous version. -->
                <UiButton
                  v-if="data.versions[index + 1]"
                  size="sm"
                  variant="ghost"
                  :to="`/graphs/${data.versions[index + 1]!.id}/compare?with=${version.id}`"
                >
                  Compare with v{{ data.versions[index + 1]!.version }}
                </UiButton>
                <UiButton size="sm" :to="`/graphs/${version.id}`">Open</UiButton>
              </div>
            </li>
          </ul>
        </UiCard>

        <UiCard
          v-if="data.versions.length >= 2"
          class="lg:col-span-2 lg:order-last"
          title="Compare two versions"
          description="See which tasks and dependencies changed, and how the critical path and build time moved."
        >
          <form class="flex flex-wrap items-end gap-3" @submit.prevent="openComparison">
            <label class="text-xs font-medium text-ink-muted">
              From
              <select
                v-model="compareBefore"
                class="mt-1.5 block h-10 rounded-md border border-line-strong bg-raised px-2 text-sm hover:border-ink-faint"
                data-test="compare-before"
              >
                <option v-for="version in data.versions" :key="version.id" :value="version.id">
                  v{{ version.version }}
                </option>
              </select>
            </label>
            <label class="text-xs font-medium text-ink-muted">
              To
              <select
                v-model="compareAfter"
                class="mt-1.5 block h-10 rounded-md border border-line-strong bg-raised px-2 text-sm hover:border-ink-faint"
                data-test="compare-after"
              >
                <option v-for="version in data.versions" :key="version.id" :value="version.id">
                  v{{ version.version }}
                </option>
              </select>
            </label>
            <UiButton type="submit" variant="primary">Compare</UiButton>
          </form>
        </UiCard>

        <UiCard
          title="Import a graph"
          description="Paste or load a JSON document. It is stored as a new version."
        >
          <div class="flex flex-wrap items-center gap-2">
            <label
              class="inline-flex h-10 cursor-pointer items-center rounded-md border border-line-strong bg-raised px-3 text-sm font-medium hover:border-ink-faint"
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
