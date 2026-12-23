<script setup lang="ts">
defineProps<{ title: string; description?: string }>();
</script>

<!--
  The signage band: black, full width of the work area, a large white title.
  `figures` holds the page's headline numbers in one row under the title;
  `actions` holds the page's commands, the primary one last.
-->
<template>
  <header
    class="-mx-5 mb-8 border-b-4 border-ink bg-signage px-5 pt-6 pb-6 md:-mx-10 md:px-10 md:pt-8"
  >
    <nav v-if="$slots.breadcrumb" class="mb-2 text-sm text-ink-muted" aria-label="Breadcrumb">
      <slot name="breadcrumb" />
    </nav>
    <div class="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
      <div class="min-w-0">
        <h1
          class="text-3xl leading-tight font-bold tracking-[-0.02em] break-words text-ink md:text-4xl"
        >
          {{ title }}
        </h1>
        <p v-if="description !== undefined" class="mt-2 max-w-[70ch] text-base text-ink-muted">
          {{ description }}
        </p>
      </div>
      <div v-if="$slots.actions" class="flex flex-wrap items-center gap-2">
        <slot name="actions" />
      </div>
    </div>
    <div
      v-if="$slots.figures"
      class="tabular mt-5 flex flex-wrap gap-x-8 gap-y-2 text-base text-ink-muted"
    >
      <slot name="figures" />
    </div>
  </header>
</template>
