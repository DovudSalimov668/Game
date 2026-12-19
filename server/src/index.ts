/**
 * Command-line entry point of the game server.
 *
 *   npm run dev   → `tsx watch src/index.ts --dev`  (Vite serves the client on 5173)
 *   npm run host  → `node dist/index.js`            (this server serves client/dist on 3000)
 */
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DEFAULT_PORT, mulberry32 } from '@overclock/shared';
import { startGameServer } from './app';
import { printBanner } from './banner';
import { listLanAddresses } from './lan';
import { parsePort } from './validation';

const devMode = process.argv.includes('--dev');

// Both src/index.ts (dev) and dist/index.js (built) sit one folder below server/, so the
// same relative path reaches client/dist in either case.
const clientDistDir = fileURLToPath(new URL('../../client/dist', import.meta.url));

function timestamp(): string {
  return new Date().toLocaleTimeString('en-GB', { hour12: false });
}

async function main(): Promise<void> {
  const port = parsePort(process.env.PORT, DEFAULT_PORT);

  // Server randomness: the seed comes from the OS's cryptographic RNG, so clients can't
  // guess it. Game logic then uses the fast seeded mulberry32 generator from @overclock/shared.
  const rng = mulberry32(randomBytes(4).readUInt32LE(0));

  const server = await startGameServer({
    port,
    clientDistDir,
    devMode,
    rng,
    log: (line) => console.log(`${timestamp()} ${line}`),
  });

  await printBanner({
    serverPort: server.port,
    devMode,
    servesClient: server.servesClient,
    addresses: listLanAddresses(),
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n${timestamp()} ${signal} received, shutting down...`);
    server.close().then(
      () => process.exit(0),
      (err: unknown) => {
        console.error(err);
        process.exit(1);
      },
    );
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err: unknown) => {
  if (err instanceof Error && 'code' in err && err.code === 'EADDRINUSE') {
    console.error(
      `\nPort ${process.env.PORT ?? DEFAULT_PORT} is already in use. Is another server (or "npm run dev") still running?\n` +
        `Close it, or pick another port in PowerShell:  $env:PORT=3001; npm run host\n`,
    );
  } else {
    console.error(err);
  }
  process.exit(1);
});
