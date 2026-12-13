<script setup lang="ts">
import { APP_NAME } from '@graphforge/shared';
</script>

<template>
  <div class="min-h-screen bg-zinc-950 text-zinc-100 antialiased">
    <header class="border-b border-zinc-800">
      <div class="mx-auto flex h-14 max-w-6xl items-center px-6">
        <span class="font-mono text-sm font-semibold tracking-tight">{{ APP_NAME }}</span>
      </div>
    </header>
    <main class="mx-auto max-w-6xl px-6 py-10">
      <slot />
    </main>
  </div>
</template>
