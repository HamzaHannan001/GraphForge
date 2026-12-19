<script setup lang="ts">
defineProps<{ title: string; description?: string }>();
</script>

<template>
  <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
    <div class="min-w-0">
      <div v-if="$slots.breadcrumb" class="mb-2 text-xs text-ink-faint">
        <slot name="breadcrumb" />
      </div>
      <h1 class="truncate text-xl font-semibold tracking-tight text-ink">{{ title }}</h1>
      <p v-if="description !== undefined" class="mt-1 text-sm text-ink-muted">{{ description }}</p>
    </div>
    <div v-if="$slots.actions" class="flex items-center gap-2">
      <slot name="actions" />
    </div>
  </div>
</template>
