import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';

export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',

  // Opt in to the Nuxt 4 directory layout (source lives in `app/`), as the project structure requires.
  future: { compatibilityVersion: 4 },

  devtools: { enabled: true },

  modules: ['@pinia/nuxt'],

  // Components are referenced by file name (UiButton), not by folder path (CommonUiButton).
  components: [{ path: '~/components', pathPrefix: false }],

  css: ['~/assets/css/main.css'],

  vite: {
    plugins: [tailwindcss()],
  },

  runtimeConfig: {
    public: {
      // Overridden at runtime by NUXT_PUBLIC_API_BASE. On Vercel the API is
      // served by this app itself (server/api/[...path].ts), so the browser
      // calls it on the same origin.
      apiBase: process.env.VERCEL ? '' : 'http://localhost:4000',
    },
  },

  nitro: {
    // The published benchmark report, bundled so the deployed API can serve it.
    serverAssets: [
      {
        baseName: 'benchmarks',
        dir: fileURLToPath(new URL('../../benchmarks/results', import.meta.url)),
      },
    ],
  },

  app: {
    head: {
      title: 'GraphForge',
      htmlAttrs: { lang: 'en', class: 'dark' },
      meta: [
        {
          name: 'description',
          content: 'Dependency Intelligence & Build Optimization Platform',
        },
      ],
    },
  },

  typescript: { strict: true },
});
