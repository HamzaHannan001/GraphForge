<script setup lang="ts">
const props = withDefaults(
  defineProps<{ tone?: 'neutral' | 'ok' | 'warn' | 'bad' | 'info' | 'accent' }>(),
  { tone: 'neutral' },
);

const toneClass = computed(
  () =>
    ({
      neutral: 'border-line-strong text-ink-muted',
      ok: 'border-ok/40 text-ok',
      warn: 'border-warn/40 text-warn',
      bad: 'border-bad/40 text-bad',
      info: 'border-info/40 text-info',
      accent: 'border-accent/40 text-accent',
    })[props.tone],
);
</script>

<template>
  <span
    class="inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[11px] leading-4"
    :class="toneClass"
  >
    <slot />
  </span>
</template>
