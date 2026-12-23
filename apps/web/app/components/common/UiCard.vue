<script setup lang="ts">
defineProps<{
  title?: string;
  description?: string;
  /** Removes the body padding, e.g. for a table that should touch the panel edges. */
  flush?: boolean;
}>();
</script>

<template>
  <section
    class="rounded-xl border border-line bg-surface bg-gradient-to-b from-white/[0.025] to-transparent shadow-[inset_0_1px_0_rgb(255_255_255/0.04),0_10px_30px_-18px_rgb(0_0_0/0.8)]"
  >
    <header
      v-if="title !== undefined || $slots.actions"
      class="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-line px-5 py-4"
    >
      <div class="min-w-0">
        <h2 v-if="title !== undefined" class="text-base font-semibold text-ink">{{ title }}</h2>
        <p v-if="description !== undefined" class="mt-0.5 text-xs text-ink-muted">
          {{ description }}
        </p>
      </div>
      <div v-if="$slots.actions" class="flex shrink-0 flex-wrap items-center gap-2">
        <slot name="actions" />
      </div>
    </header>
    <div :class="flush ? '' : 'p-5'">
      <slot />
    </div>
  </section>
</template>
