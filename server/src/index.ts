import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_SERVER_PORT,
  DEV_CLIENT_PORT,
  GAME_TITLE,
  PROTOCOL_VERSION,
  validateCombatData,
  validateFusionData,
  validateItemData,
  validateRobotData,
} from '@overclock/shared';
import express from 'express';
import qrcode from 'qrcode-terminal';
import { Room } from './Room';
import { describeKind, rankLanAddresses } from './lan';
import { parseMallSeed, parsePort } from './validation';

// `--dev` is passed by `npm run dev`. In dev, Vite serves the page on :5173 and
// this server only handles the game connection. In production (`npm run host`)
// this server also serves the built client from client/dist.
const isDev = process.argv.includes('--dev');
const port = parsePort(process.env.PORT, DEFAULT_SERVER_PORT);
const mallSeed = parseMallSeed(process.env.MALL_SEED);

// A typo in one of the JSON files should stop the server with a clear message,
// not cause strange bugs in the middle of a match (see docs/CONTENT.md).
const dataProblems = [
  ...validateItemData(),
  ...validateFusionData(),
  ...validateCombatData(),
  ...validateRobotData(),
];
if (dataProblems.length > 0) {
  console.error('The game data has problems (fix the JSON files in shared/src/data):');
  for (const problem of dataProblems) console.error(`  - ${problem}`);
  process.exit(1);
}

// Resolved relative to THIS file, so it works no matter which folder you start
// the server from (src/ in dev, dist/ in production: both are one level down).
const clientDist = fileURLToPath(new URL('../../client/dist/', import.meta.url));

const app = express();
// Don't advertise "X-Powered-By: Express": free information for attackers.
app.disable('x-powered-by');

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    game: GAME_TITLE,
    protocolVersion: PROTOCOL_VERSION,
    phase: room.phase,
    players: room.lobbyState().players.length,
  });
});

if (isDev) {
  app.get('/', (_req, res) => {
    res
      .type('text/plain')
      .send(
        `Dev mode: this port only handles the game connection.\nOpen the Vite page on port ${DEV_CLIENT_PORT} instead.`,
      );
  });
} else {
  if (!existsSync(`${clientDist}index.html`)) {
    console.error(
      `Built client not found in ${clientDist}\nRun "npm run host" (it builds first) instead of "npm start".`,
    );
    process.exit(1);
  }
  // Security headers for the page we serve (see docs/SECURITY.md).
  app.use((_req, res, next) => {
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self'",
        "img-src 'self' data: blob:",
        "connect-src 'self' ws: wss:",
        "object-src 'none'",
        "base-uri 'none'",
        "frame-ancestors 'none'",
      ].join('; '),
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });
  app.use(express.static(clientDist));
}

const httpServer = createServer(app);
// Host test cheats (/give, /hurt): always in dev, otherwise only when asked for.
const cheats = isDev || process.env.OVERCLOCK_CHEATS === '1';
const room = new Room(httpServer, { defaultSeed: mallSeed, cheats });

httpServer.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    console.error(
      `Port ${port} is already in use (is another copy of the server still running?).\n` +
        `Find it in PowerShell:  Get-NetTCPConnection -LocalPort ${port} | Select-Object OwningProcess\n` +
        'Then stop it:            Stop-Process -Id <OwningProcess>',
    );
    process.exit(1);
  }
  throw error;
});

// '0.0.0.0' = listen on EVERY network adapter. If we listened on 'localhost'
// only, the server would work on this laptop but be invisible to friends.
httpServer.listen(port, '0.0.0.0', () => {
  printBanner();
});

function printBanner(): void {
  const addresses = rankLanAddresses(networkInterfaces());
  const lines: string[] = [];
  lines.push('');
  lines.push('==============================================================');
  lines.push(
    `  ${GAME_TITLE.toUpperCase()} server running (${isDev ? 'DEV' : 'PRODUCTION'} mode, port ${port})`,
  );
  lines.push('==============================================================');

  if (isDev) {
    lines.push(`  Dev mode: players open the Vite "Network" URL (port ${DEV_CLIENT_PORT}),`);
    lines.push('  which Vite prints in this window. Use `npm run host` for real LAN games.');
  } else if (addresses.length === 0) {
    lines.push('  No network adapter found. Connect to Wi-Fi, then restart.');
    lines.push(`  On this laptop you can still play at http://localhost:${port}`);
  } else {
    lines.push('  Players join at:');
    for (const entry of addresses) {
      lines.push(
        `    http://${entry.address}:${port}   (${entry.interfaceName}: ${describeKind(entry.kind)})`,
      );
    }
    lines.push(`  On this laptop:  http://localhost:${port}`);
  }
  lines.push(`  Mall seed: ${mallSeed}   (default for the lobby; the host can change it there)`);
  if (cheats) lines.push('  Test cheats ON: the host can type /give and /hurt in chat.');
  console.log(lines.join('\n'));

  const best = addresses[0];
  if (!isDev && best) {
    console.log(`\n  Scan to join (${best.address}):`);
    qrcode.generate(`http://${best.address}:${port}`, { small: true });
  }
  console.log('  Press Ctrl+C to stop the server.\n');
}

// Ctrl+C: close sockets politely so browsers see "server stopped" right away.
process.on('SIGINT', () => {
  console.log('\nShutting down...');
  void room.close().then(() => process.exit(0));
  // If something hangs, don't wait forever.
  setTimeout(() => process.exit(0), 1000).unref();
});
