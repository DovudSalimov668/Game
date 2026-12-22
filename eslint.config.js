import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import prettier from 'eslint-config-prettier/flat';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig(
  { ignores: ['**/dist/**', '**/node_modules/**'] },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    rules: {
      // The spec says: no `any` unless a comment justifies it. Making it an
      // error forces an `// eslint-disable-next-line ... -- reason` comment.
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      eqeqeq: ['error', 'always'],
    },
  },
  {
    // Browser code: window, document, etc. exist here.
    files: ['client/**/*.ts'],
    languageOptions: { globals: globals.browser },
  },
  {
    // Node code: process, Buffer, etc. exist here.
    files: ['server/**/*.{ts,mjs}', 'tools/**/*.mjs', '*.{js,ts,mjs}', 'client/vite.config.ts'],
    languageOptions: { globals: globals.node },
  },
  // Must be last: turns off style rules that would fight with Prettier.
  prettier,
);
