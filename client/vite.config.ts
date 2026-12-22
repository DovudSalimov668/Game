import { defineConfig } from 'vite';

// These two numbers mirror DEFAULT_SERVER_PORT / DEV_CLIENT_PORT in
// shared/src/constants.ts. They are copied (not imported) because Vite loads
// this config file in plain Node before any TypeScript tooling is set up.
const SERVER_PORT = 3000;
const DEV_PORT = 5173;

export default defineConfig({
  server: {
    // `host: true` listens on all adapters, so a second laptop can open the
    // dev page at http://<your-ip>:5173. Default is localhost only.
    host: true,
    port: DEV_PORT,
    strictPort: true,
    proxy: {
      // The page talks to "/socket.io" on its OWN origin; Vite forwards that
      // to the game server. Same origin = no CORS setup needed, and the code
      // is identical in dev and production.
      '/socket.io': {
        // 127.0.0.1, not "localhost": on Windows, Node may resolve localhost to
        // the IPv6 address ::1, but our server listens on IPv4 only.
        target: `http://127.0.0.1:${SERVER_PORT}`,
        ws: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
    // Three.js alone is ~700 KB minified. That is expected for a 3D game and
    // loads fast on a LAN, so raise the warning threshold.
    chunkSizeWarningLimit: 1500,
  },
});
