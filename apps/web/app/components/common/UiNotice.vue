<script setup lang="ts">
const props = withDefaults(
  defineProps<{ tone?: 'bad' | 'warn' | 'info' | 'ok'; title?: string }>(),
  { tone: 'info' },
);

const toneClass = computed(
  () =>
    ({
      bad: 'border-bad/55 bg-bad/8',
      warn: 'border-warn/55 bg-warn/8',
      info: 'border-info/50 bg-info/8',
      ok: 'border-ok/50 bg-ok/8',
    })[props.tone],
);

const iconClass = computed(
  () => ({ bad: 'text-bad', warn: 'text-warn', info: 'text-info', ok: 'text-ok' })[props.tone],
);
</script>

<template>
  <div
    class="flex gap-3 rounded-md border px-4 py-3 text-sm"
    :class="toneClass"
    :role="tone === 'bad' ? 'alert' : 'status'"
  >
    <UiIcon :name="tone" :size="18" class="mt-0.5" :class="iconClass" />
    <div class="min-w-0 flex-1">
      <p v-if="title !== undefined" class="font-semibold text-ink">{{ title }}</p>
      <div class="text-ink-muted" :class="{ 'mt-1': title !== undefined }">
        <slot />
      </div>
    </div>
  </div>
</template>
