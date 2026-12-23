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
  'inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-md border font-semibold',
  'transition-[background-color,border-color,color,transform] duration-150 ease-(--ease-out)',
  'active:scale-[0.97] disabled:pointer-events-none disabled:opacity-45',
  props.size === 'sm' ? 'h-9 px-3.5 text-xs' : 'h-10 px-4 text-sm',
  {
    primary: 'border-accent bg-accent text-accent-ink hover:bg-accent-strong',
    secondary: 'border-line-strong bg-raised text-ink hover:border-ink-faint hover:bg-[#2b3033]',
    ghost: 'border-transparent text-ink-muted hover:bg-raised hover:text-ink',
    danger: 'border-bad/60 bg-transparent text-bad hover:border-bad hover:bg-bad/12',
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
      class="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
      aria-hidden="true"
    />
    <slot />
  </button>
</template>
