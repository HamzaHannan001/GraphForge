<script setup lang="ts">
import { APP_NAME } from '@graphforge/shared';

/**
 * Each section keeps one route bullet, like a transit line: the same letter
 * and colour wherever the section is named.
 */
const navigation = [
  { label: 'Dashboard', to: '/', letter: 'D', bullet: 'bg-ink text-signage' },
  { label: 'Projects', to: '/projects', letter: 'P', bullet: 'bg-info text-signage' },
  { label: 'Benchmarks', to: '/benchmarks', letter: 'B', bullet: 'bg-ok text-signage' },
];

const route = useRoute();

function isActive(to: string): boolean {
  if (to === '/') return route.path === '/';
  // A graph belongs to a project, so the graph workspace keeps "Projects" active.
  return route.path.startsWith(to) || (to === '/projects' && route.path.startsWith('/graphs'));
}
</script>

<template>
  <div class="min-h-screen bg-canvas text-ink md:grid md:grid-cols-[15rem_1fr]">
    <a
      href="#main"
      class="sr-only z-50 rounded-md bg-accent px-4 py-2 font-semibold text-accent-ink focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
    >
      Skip to content
    </a>
    <aside class="bg-signage md:sticky md:top-0 md:h-screen md:border-r md:border-line">
      <div class="flex h-16 items-center px-5 md:h-20 md:px-6">
        <NuxtLink to="/" class="text-xl font-bold tracking-[-0.01em] text-ink">
          {{ APP_NAME }}
        </NuxtLink>
      </div>
      <nav
        class="flex gap-1 overflow-x-auto px-3 pr-8 pb-3 [mask-image:linear-gradient(to_right,#000_calc(100%-2rem),transparent)] md:flex-col md:overflow-visible md:pr-3 md:pb-6 md:[mask-image:none]"
        aria-label="Main"
      >
        <NuxtLink
          v-for="item in navigation"
          :key="item.to"
          :to="item.to"
          class="flex shrink-0 items-center gap-2 rounded-md px-2.5 py-2 text-sm transition-colors duration-150 md:gap-3 md:px-3 md:py-2.5 md:text-base"
          :class="
            isActive(item.to)
              ? 'bg-raised font-semibold text-ink'
              : 'text-ink-muted hover:bg-surface hover:text-ink'
          "
          :aria-current="isActive(item.to) ? 'page' : undefined"
        >
          <span
            class="grid size-6 place-items-center rounded-full text-xs font-bold"
            :class="item.bullet"
            aria-hidden="true"
          >
            {{ item.letter }}
          </span>
          {{ item.label }}
        </NuxtLink>
      </nav>
    </aside>

    <main id="main" tabindex="-1" class="min-w-0 px-5 pb-16 outline-none md:px-10">
      <div>
        <slot />
      </div>
    </main>
  </div>
</template>
