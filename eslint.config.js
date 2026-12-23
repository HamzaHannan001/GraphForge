import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import vue from 'eslint-plugin-vue';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.nuxt/**',
      '**/.output/**',
      '**/coverage/**',
      'extra/**',
      'benchmarks/results/**',
      '**/.impeccable/**',
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...vue.configs['flat/recommended'],

  {
    languageOptions: {
      globals: { ...globals.node },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      eqeqeq: ['error', 'always'],
    },
  },

  // Vue single-file components: parse <script lang="ts"> with the TypeScript parser.
  {
    files: ['**/*.vue'],
    languageOptions: {
      parserOptions: { parser: tseslint.parser },
      globals: { ...globals.browser },
    },
    rules: {
      // Nuxt auto-imports (useFetch, computed, ...) are checked by `nuxt typecheck`, not ESLint.
      'no-undef': 'off',
      // Nuxt pages/layouts are named by file path (index.vue, default.vue).
      'vue/multi-word-component-names': 'off',
      // Optional props are typed with TypeScript; `undefined` is their intended default.
      'vue/require-default-prop': 'off',
    },
  },

  // The algorithm engine must stay independent of every other part of the system.
  {
    files: ['packages/algorithms/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@graphforge/*',
                'fastify',
                'fastify/*',
                'drizzle-orm',
                'drizzle-orm/*',
                'vue',
                'nuxt',
              ],
              message:
                'packages/algorithms must not depend on the API, database, UI or other workspace packages.',
            },
          ],
        },
      ],
    },
  },

  // Must be last: turns off stylistic rules that would fight Prettier.
  prettier,
);
