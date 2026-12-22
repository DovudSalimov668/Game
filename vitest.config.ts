import { defineConfig } from 'vitest/config';

// One test runner for the whole monorepo. Tests live next to the code they test
// as `*.test.ts`, which keeps them easy to find.
export default defineConfig({
  test: {
    include: ['{shared,server,client}/src/**/*.test.ts'],
    environment: 'node',
  },
});
