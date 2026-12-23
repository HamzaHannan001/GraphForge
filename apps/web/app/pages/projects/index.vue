<script setup lang="ts">
import { createProjectSchema, type ProjectSummary } from '@graphforge/shared';

useHead({ title: 'Projects · GraphForge' });

const api = useApi();

/** Projects per request; "Load more" asks for the next page. */
const PAGE_SIZE = 50;
const pageOf = (offset: number) =>
  api.get<ProjectSummary[]>(`/api/projects?limit=${PAGE_SIZE}&offset=${offset}`);

const { data, error, status, refresh } = useAsyncData('projects', () => pageOf(0), {
  server: false,
  lazy: true,
});

// A full page means there may be more.
const lastPageFull = ref(true);
watch(data, (list) => {
  if (list) lastPageFull.value = list.length % PAGE_SIZE === 0 && list.length > 0;
});
const loadingMore = ref(false);
const loadMoreError = ref<string | null>(null);

async function loadMore() {
  if (!data.value) return;
  loadingMore.value = true;
  loadMoreError.value = null;
  try {
    const next = await pageOf(data.value.length);
    const known = new Set(data.value.map((project) => project.id));
    data.value = [...data.value, ...next.filter((project) => !known.has(project.id))];
    lastPageFull.value = next.length === PAGE_SIZE;
  } catch (cause) {
    loadMoreError.value = describeError(cause);
  } finally {
    loadingMore.value = false;
  }
}

const loading = computed(() => status.value === 'idle' || status.value === 'pending');

const form = reactive({ name: '', description: '' });
const formError = ref<string | null>(null);
const creating = ref(false);

async function createProject() {
  formError.value = null;
  // Same schema the API uses, so the user gets the message without a round trip.
  const parsed = createProjectSchema.safeParse(form);
  if (!parsed.success) {
    formError.value = parsed.error.issues[0]?.message ?? 'Invalid project';
    return;
  }
  creating.value = true;
  try {
    const project = await api.post<ProjectSummary>('/api/projects', parsed.data);
    await navigateTo(`/projects/${project.id}`);
  } catch (cause) {
    formError.value = describeError(cause);
  } finally {
    creating.value = false;
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Projects"
      description="A project holds the versions of one dependency graph."
    />

    <div class="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <UiCard title="All projects" flush>
        <UiNotice v-if="error" class="m-5" tone="bad" title="Could not load projects">
          <p>{{ describeError(error) }}</p>
          <UiButton class="mt-3" size="sm" @click="refresh()">Try again</UiButton>
        </UiNotice>
        <p v-else-if="loading" class="px-5 py-6 text-sm text-ink-muted">Loading…</p>
        <div v-else-if="data && data.length === 0" class="px-5 py-10 text-center">
          <p class="text-sm text-ink-muted">No projects yet.</p>
          <p class="mt-1 text-xs text-ink-faint">Create your first project with the form.</p>
        </div>
        <ul v-else-if="data">
          <li
            v-for="project in data"
            :key="project.id"
            class="border-b border-line last:border-b-0"
          >
            <NuxtLink
              :to="`/projects/${project.id}`"
              class="flex items-center justify-between gap-4 px-5 py-4 transition-colors hover:bg-raised"
            >
              <div class="min-w-0">
                <p class="truncate text-sm font-medium">{{ project.name }}</p>
                <p class="mt-0.5 truncate text-xs text-ink-muted">
                  {{ project.description || 'No description' }}
                </p>
              </div>
              <div class="flex shrink-0 items-center gap-2">
                <template v-if="project.latestVersion">
                  <UiBadge>v{{ project.latestVersion.version }}</UiBadge>
                  <span class="tabular text-xs text-ink-muted">
                    {{ formatCount(project.latestVersion.nodeCount) }} nodes ·
                    {{ formatCount(project.latestVersion.edgeCount) }} edges
                  </span>
                </template>
                <UiBadge v-else tone="warn">no graph</UiBadge>
              </div>
            </NuxtLink>
          </li>
        </ul>
        <div v-if="data && data.length > 0 && lastPageFull" class="border-t border-line px-5 py-3">
          <UiButton size="sm" :loading="loadingMore" @click="loadMore">Load more</UiButton>
          <span v-if="loadMoreError" class="ml-3 text-xs text-bad" role="alert">
            {{ loadMoreError }}
          </span>
        </div>
      </UiCard>

      <UiCard title="New project">
        <form class="space-y-4" novalidate @submit.prevent="createProject">
          <div>
            <label for="project-name" class="text-xs font-medium text-ink-muted">Name</label>
            <input
              id="project-name"
              v-model="form.name"
              type="text"
              maxlength="120"
              autocomplete="off"
              placeholder="e.g. Checkout service"
              class="mt-1.5 h-10 w-full rounded-md border border-line-strong bg-canvas px-3 text-sm placeholder:text-ink-faint hover:border-ink-faint"
            />
          </div>
          <div>
            <label for="project-description" class="text-xs font-medium text-ink-muted">
              Description <span class="text-ink-faint">(optional)</span>
            </label>
            <textarea
              id="project-description"
              v-model="form.description"
              rows="3"
              maxlength="2000"
              class="mt-1.5 w-full rounded-md border border-line-strong bg-canvas px-3 py-2 text-sm placeholder:text-ink-faint"
            />
          </div>
          <p v-if="formError" class="text-xs text-bad" role="alert">{{ formError }}</p>
          <UiButton type="submit" variant="primary" :loading="creating">Create project</UiButton>
        </form>
      </UiCard>
    </div>
  </div>
</template>
