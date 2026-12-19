import { computed, ref } from 'vue';

// Nuxt makes Vue's reactivity functions available without imports. Outside
// Nuxt (in these unit tests) they are provided here.
Object.assign(globalThis, { ref, computed });
