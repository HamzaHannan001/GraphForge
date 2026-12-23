<script setup lang="ts">
defineProps<{
  label: string;
  /** Already formatted for display; `null` shows a dash (no data). */
  value: string | null;
  hint?: string;
  tone?: 'neutral' | 'bad' | 'ok';
}>();
</script>

<template>
  <div
    class="rounded-xl border border-line bg-surface bg-gradient-to-b from-white/[0.025] to-transparent px-5 py-4 shadow-[inset_0_1px_0_rgb(255_255_255/0.04)]"
  >
    <p class="text-xs font-medium text-ink-muted">{{ label }}</p>
    <p
      class="tabular mt-1.5 text-[1.75rem] leading-9 font-semibold tracking-tight"
      :class="{
        'text-bad': tone === 'bad' && value !== null,
        'text-ok': tone === 'ok' && value !== null,
        'text-ink-faint': value === null,
      }"
    >
      {{ value ?? '–' }}
    </p>
    <p v-if="hint !== undefined" class="mt-0.5 text-xs text-ink-faint">{{ hint }}</p>
  </div>
</template>
