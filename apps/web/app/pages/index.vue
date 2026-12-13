<script setup lang="ts">
import { APP_TAGLINE, type ApiResponse } from '@graphforge/shared';

interface HealthStatus {
  service: string;
  status: 'ok';
  uptimeSeconds: number;
  timestamp: string;
}

const config = useRuntimeConfig();

// Client-only: the page must still render when the API is not running.
const { data, status } = useFetch<ApiResponse<HealthStatus>>('/api/health', {
  baseURL: config.public.apiBase,
  server: false,
  lazy: true,
});

const apiState = computed<'checking' | 'online' | 'offline'>(() => {
  if (status.value === 'idle' || status.value === 'pending') return 'checking';
  return data.value?.success === true ? 'online' : 'offline';
});
</script>

<template>
  <section class="space-y-6">
    <div class="space-y-2">
      <h1 class="text-2xl font-semibold tracking-tight">Dependency intelligence for your builds</h1>
      <p class="text-sm text-zinc-400">{{ APP_TAGLINE }}</p>
    </div>

    <div class="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4">
      <div class="flex items-center justify-between gap-4">
        <div>
          <p class="text-sm font-medium">API connection</p>
          <p class="font-mono text-xs text-zinc-500">{{ config.public.apiBase }}</p>
        </div>
        <span
          class="rounded-full border px-2.5 py-0.5 font-mono text-xs"
          :class="{
            'border-zinc-700 text-zinc-400': apiState === 'checking',
            'border-emerald-800 text-emerald-400': apiState === 'online',
            'border-red-900 text-red-400': apiState === 'offline',
          }"
          data-testid="api-status"
        >
          {{ apiState }}
        </span>
      </div>
    </div>
  </section>
</template>
