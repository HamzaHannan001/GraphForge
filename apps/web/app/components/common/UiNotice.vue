<script setup lang="ts">
const props = withDefaults(
  defineProps<{ tone?: 'bad' | 'warn' | 'info' | 'ok'; title?: string }>(),
  { tone: 'info' },
);

const toneClass = computed(
  () =>
    ({
      bad: 'border-bad/40 bg-bad/5',
      warn: 'border-warn/40 bg-warn/5',
      info: 'border-info/40 bg-info/5',
      ok: 'border-ok/40 bg-ok/5',
    })[props.tone],
);

const titleClass = computed(
  () => ({ bad: 'text-bad', warn: 'text-warn', info: 'text-info', ok: 'text-ok' })[props.tone],
);
</script>

<template>
  <div
    class="rounded-md border px-4 py-3 text-sm"
    :class="toneClass"
    :role="tone === 'bad' ? 'alert' : 'status'"
  >
    <p v-if="title !== undefined" class="font-medium" :class="titleClass">{{ title }}</p>
    <div class="text-ink-muted" :class="{ 'mt-1': title !== undefined }">
      <slot />
    </div>
  </div>
</template>
