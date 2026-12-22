// Production build of the server with esbuild.
//
// Why bundle instead of plain `tsc`? Our shared package is TypeScript source
// (no build step of its own). Node cannot run .ts from node_modules, so we let
// esbuild inline @overclock/shared into one JS file. Real npm packages
// (express, socket.io...) stay external and load from node_modules as usual.
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const external = Object.keys(pkg.dependencies ?? {}).filter((name) => name !== '@overclock/shared');

await build({
  entryPoints: [fileURLToPath(new URL('./src/index.ts', import.meta.url))],
  outfile: fileURLToPath(new URL('./dist/index.js', import.meta.url)),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external,
  sourcemap: true,
  logLevel: 'info',
});
