<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router';

const props = withDefaults(
  defineProps<{
    variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
    size?: 'sm' | 'md';
    type?: 'button' | 'submit';
    disabled?: boolean;
    /** Shows a busy state and blocks clicks. */
    loading?: boolean;
    /** When set, the button renders as a link. */
    to?: RouteLocationRaw;
  }>(),
  { variant: 'secondary', size: 'md', type: 'button', disabled: false, loading: false },
);

const classes = computed(() => [
  'inline-flex items-center justify-center gap-2 rounded-md border font-medium transition-colors',
  'disabled:cursor-not-allowed disabled:opacity-50',
  props.size === 'sm' ? 'h-8 px-3 text-xs' : 'h-9 px-4 text-sm',
  {
    primary: 'border-accent bg-accent text-accent-ink hover:bg-accent-strong',
    secondary: 'border-line-strong bg-raised text-ink hover:border-ink-faint',
    ghost: 'border-transparent text-ink-muted hover:bg-raised hover:text-ink',
    danger: 'border-bad/40 bg-bad/10 text-bad hover:bg-bad/20',
  }[props.variant],
]);
</script>

<template>
  <NuxtLink v-if="to !== undefined" :to="to" :class="classes">
    <slot />
  </NuxtLink>
  <button v-else :type="type" :class="classes" :disabled="disabled || loading" :aria-busy="loading">
    <span
      v-if="loading"
      class="size-3 animate-spin rounded-full border-2 border-current border-t-transparent"
      aria-hidden="true"
    />
    <slot />
  </button>
</template>
