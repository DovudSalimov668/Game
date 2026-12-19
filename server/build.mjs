// Production build for the server.
//
// esbuild bundles our TypeScript (including the @overclock/shared workspace, which is
// TypeScript source with no build step of its own) into one JavaScript file:
// server/dist/index.js. Real npm packages (express, socket.io, ...) stay as normal imports,
// and Node loads them from node_modules at runtime.
//
// Why bundle instead of running `tsc`? Node can't import .ts files from node_modules, and
// @overclock/shared is linked into node_modules by npm workspaces. Bundling inlines it.
import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';

const pkg = JSON.parse(await readFile(new URL('./package.json', import.meta.url), 'utf8'));

const external = Object.keys(pkg.dependencies ?? {}).filter(
  (name) => !name.startsWith('@overclock/'),
);

await build({
  entryPoints: ['src/index.ts'],
  outfile: 'dist/index.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  external,
  logLevel: 'info',
});
