<script setup lang="ts">
import { APP_NAME } from '@graphforge/shared';

const navigation = [
  { label: 'Dashboard', to: '/' },
  { label: 'Projects', to: '/projects' },
  { label: 'Benchmarks', to: '/benchmarks' },
];

const route = useRoute();

function isActive(to: string): boolean {
  if (to === '/') return route.path === '/';
  // A graph belongs to a project, so the graph workspace keeps "Projects" active.
  return route.path.startsWith(to) || (to === '/projects' && route.path.startsWith('/graphs'));
}
</script>

<template>
  <div class="min-h-screen bg-canvas text-ink md:grid md:grid-cols-[14rem_1fr]">
    <aside class="border-b border-line bg-surface md:min-h-screen md:border-r md:border-b-0">
      <div class="flex h-14 items-center gap-2 border-line px-5 md:border-b">
        <span class="size-2 rounded-full bg-accent" aria-hidden="true" />
        <NuxtLink to="/" class="font-mono text-sm font-semibold tracking-tight">
          {{ APP_NAME }}
        </NuxtLink>
      </div>
      <nav class="flex gap-1 px-3 pb-3 md:flex-col md:py-4" aria-label="Main">
        <NuxtLink
          v-for="item in navigation"
          :key="item.to"
          :to="item.to"
          class="rounded-md px-3 py-2 text-sm transition-colors"
          :class="
            isActive(item.to)
              ? 'bg-raised font-medium text-ink'
              : 'text-ink-muted hover:bg-raised hover:text-ink'
          "
          :aria-current="isActive(item.to) ? 'page' : undefined"
        >
          {{ item.label }}
        </NuxtLink>
      </nav>
    </aside>

    <main class="min-w-0 px-5 py-8 md:px-10">
      <div class="mx-auto max-w-6xl">
        <slot />
      </div>
    </main>
  </div>
</template>
