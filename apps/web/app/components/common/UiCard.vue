<script setup lang="ts">
defineProps<{
  title?: string;
  description?: string;
  /** Removes the body padding, e.g. for a table that should touch the card edges. */
  flush?: boolean;
}>();
</script>

<template>
  <section class="rounded-lg border border-line bg-surface">
    <header
      v-if="title !== undefined || $slots.actions"
      class="flex items-start justify-between gap-4 border-b border-line px-5 py-4"
    >
      <div class="min-w-0">
        <h2 v-if="title !== undefined" class="text-sm font-semibold text-ink">{{ title }}</h2>
        <p v-if="description !== undefined" class="mt-1 text-xs text-ink-muted">
          {{ description }}
        </p>
      </div>
      <div v-if="$slots.actions" class="flex shrink-0 items-center gap-2">
        <slot name="actions" />
      </div>
    </header>
    <div :class="flush ? '' : 'p-5'">
      <slot />
    </div>
  </section>
</template>
