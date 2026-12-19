import { defineConfig } from 'vite';
// A relative path on purpose, not '@overclock/shared'. Vite bundles this config file before
// running it in Node: relative imports get bundled (TypeScript included), but package
// imports are left for Node to load, and Node can't load our shared TypeScript source.
import { DEFAULT_PORT, DEV_CLIENT_PORT } from '../shared/src/constants.ts';

/**
 * Vite config for the browser client.
 *
 * Dev (`npm run dev`): Vite serves the page on port 5173 with hot reload and forwards
 * (proxies) Socket.IO traffic to the game server on port 3000. To the browser everything
 * comes from ONE origin, so the client code connects with a plain `io()` both in dev and in
 * host mode, with no URLs to configure and no cross-origin (CORS) setup.
 */
export default defineConfig({
  server: {
    // Listen on every network interface so other laptops on the Wi-Fi can open the dev
    // server. Vite prints the "Network:" URLs for you.
    host: true,
    port: DEV_CLIENT_PORT,
    strictPort: true,
    proxy: {
      '/socket.io': {
        // 127.0.0.1, not "localhost": on Windows "localhost" can resolve to the IPv6 address
        // ::1 first, and proxy errors from that are confusing.
        target: `http://127.0.0.1:${DEFAULT_PORT}`,
        ws: true,
      },
    },
  },
  preview: {
    host: true,
    port: DEV_CLIENT_PORT,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: true,
    // Three.js alone is ~700 kB minified (~180 kB gzipped). That's expected for a 3D game,
    // so raise the warning limit instead of being nagged on every build.
    chunkSizeWarningLimit: 1500,
  },
});
