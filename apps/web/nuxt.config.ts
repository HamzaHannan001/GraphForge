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
      // Overridden at runtime by NUXT_PUBLIC_API_BASE.
      apiBase: 'http://localhost:4000',
    },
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
