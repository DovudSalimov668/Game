// ESLint "flat config" (the only format ESLint 9+ understands).
// Layers, applied top to bottom:
//   1. ignore build output
//   2. ESLint's recommended JS rules
//   3. typescript-eslint's type-aware rules for our TypeScript (catches floating promises,
//      unsafe `any` flows and similar bugs that plain JS linting can't see)
//   4. security rules: ban innerHTML and friends everywhere
//   5. eslint-config-prettier last, so formatting is Prettier's job only
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import prettier from 'eslint-config-prettier/flat';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig(
  {
    ignores: ['**/dist/**', '**/node_modules/**', 'coverage/**'],
  },

  js.configs.recommended,

  {
    files: ['**/*.ts'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        // The project service finds the right tsconfig.json for each file automatically.
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // Spec rule: no `any` unless a comment justifies it (use an eslint-disable comment with a reason).
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' },
      ],
    },
  },

  {
    // Plain JS files (this config, build scripts) run in Node and aren't type-checked.
    files: ['**/*.{js,mjs}'],
    languageOptions: { globals: globals.node },
  },

  {
    // Security: user-controlled text (names, chat) must never be parsed as HTML.
    // Enforcing it in the linter means a slip is caught before it ships.
    files: ['**/*.{ts,js,mjs}'],
    rules: {
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-restricted-properties': [
        'error',
        { property: 'innerHTML', message: 'XSS risk: use textContent or DOM APIs instead.' },
        { property: 'outerHTML', message: 'XSS risk: use textContent or DOM APIs instead.' },
        {
          property: 'insertAdjacentHTML',
          message: 'XSS risk: use textContent or DOM APIs instead.',
        },
        { object: 'document', property: 'write', message: 'Never use document.write.' },
      ],
    },
  },

  prettier,
);
