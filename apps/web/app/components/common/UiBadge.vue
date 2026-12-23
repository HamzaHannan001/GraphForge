<script setup lang="ts">
const props = withDefaults(
  defineProps<{ tone?: 'neutral' | 'ok' | 'warn' | 'bad' | 'info' | 'accent' }>(),
  { tone: 'neutral' },
);

/** A small solid dot carries the colour, like a route bullet; the words stay ink. */
const dotClass = computed(
  () =>
    ({
      neutral: 'bg-ink-faint',
      ok: 'bg-ok',
      warn: 'bg-warn',
      bad: 'bg-bad',
      info: 'bg-info',
      accent: 'bg-route',
    })[props.tone],
);
</script>

<template>
  <span
    class="inline-flex h-7 items-center gap-2 rounded-full border border-line-strong bg-signage px-3 text-xs font-medium whitespace-nowrap text-ink"
  >
    <span class="size-2 rounded-full" :class="dotClass" aria-hidden="true" />
    <slot />
  </span>
</template>
