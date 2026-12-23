<script setup lang="ts">
withDefaults(defineProps<{ label?: string }>(), { label: 'Loading…' });
</script>

<!-- A placeholder in the shape of the page that is coming, so nothing jumps when it lands. -->
<template>
  <div role="status" aria-live="polite">
    <div
      class="-mx-5 mb-8 border-b-4 border-line-strong bg-signage px-5 pt-8 pb-6 md:-mx-10 md:px-10"
    >
      <div class="h-4 w-48 animate-pulse rounded bg-raised" />
      <div class="mt-4 h-9 w-96 max-w-full animate-pulse rounded bg-raised" />
      <p class="mt-5 text-sm text-ink-muted">{{ label }}</p>
    </div>
    <div class="grid gap-4 lg:grid-cols-[1fr_22rem]">
      <div class="h-96 animate-pulse rounded-lg border border-line bg-surface" />
      <div class="h-96 animate-pulse rounded-lg border border-line bg-surface" />
    </div>
  </div>
</template>
