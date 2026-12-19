import { defineConfig } from 'vitest/config';

// One Vitest run covers every workspace. Tests live next to the code they test
// as `*.test.ts` files.
export default defineConfig({
  test: {
    include: ['{shared,server,client}/src/**/*.test.ts'],
    environment: 'node',
    // The server integration test opens real sockets; give it a little headroom on slow laptops.
    testTimeout: 10_000,
  },
});
