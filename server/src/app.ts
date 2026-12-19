/**
 * Builds and starts the game server: one HTTP server that does three jobs on one port.
 *   1. serves the built client (HTML/JS/CSS) so players need nothing but a browser
 *   2. answers GET /healthz, a quick "is the server reachable?" check
 *   3. carries Socket.IO (WebSocket) traffic for the game itself
 *
 * This lives apart from index.ts (the command-line entry point) so tests can start a real
 * server on a random port, connect real clients and shut it down again.
 */
import { existsSync } from 'node:fs';
import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import {
  DEV_CLIENT_PORT,
  GAME_TITLE,
  MAX_MESSAGE_BYTES,
  PROTOCOL_VERSION,
  type Rng,
} from '@overclock/shared';
import express, { type ErrorRequestHandler, type Response } from 'express';
import { Server } from 'socket.io';
import { Hub, type GameIoServer, type Logger } from './hub';
import { listLanAddresses } from './lan';

export interface GameServerOptions {
  /** 0 picks a free port (used by tests). */
  port: number;
  /** Folder holding the Vite build (client/dist). */
  clientDistDir: string;
  /** In dev mode Vite serves the client, so this server only shows a pointer page at "/". */
  devMode: boolean;
  rng: Rng;
  log: Logger;
  helloTimeoutMs?: number;
}

export interface RunningGameServer {
  port: number;
  hub: Hub;
  /** True when client/dist was found and is being served. */
  servesClient: boolean;
  close: () => Promise<void>;
}

/**
 * Content-Security-Policy for the game page: the browser may load scripts, styles and
 * network connections only from this same server. If an attacker ever got text injected into
 * the page, the browser would still refuse to run any script it didn't load from us.
 * ('self' also covers the ws:// WebSocket on the same host and port.)
 */
const GAME_PAGE_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

/** The info page has inline styles and no scripts at all. */
const INFO_PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Shown at "/" when there's no built client to serve: in dev mode (Vite serves it on 5173)
 * or in host mode before `npm run build`. Built only from server-known values (our own IPs),
 * never from request headers like Host, which an attacker controls.
 */
function sendInfoPage(res: Response, devMode: boolean, clientDistDir: string): void {
  const addresses = listLanAddresses().filter((a) => !a.likelyVirtual);
  const urls = [
    `http://localhost:${DEV_CLIENT_PORT}`,
    ...addresses.map((a) => `http://${a.address}:${DEV_CLIENT_PORT}`),
  ];
  const body = devMode
    ? `<p>The server is running in <b>dev mode</b>. The game client is served by Vite with hot reload:</p>
       <ul>${urls.map((u) => `<li><a href="${escapeHtml(u)}">${escapeHtml(u)}</a></li>`).join('')}</ul>`
    : `<p>The client hasn't been built yet, so there is nothing to serve from
       <code>${escapeHtml(clientDistDir)}</code>.</p>
       <p>Stop the server and run <code>npm run host</code> (it builds first).</p>`;

  res
    .status(devMode ? 200 : 503)
    .setHeader('Content-Security-Policy', INFO_PAGE_CSP)
    .type('html')
    .send(
      `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${GAME_TITLE} server</title>
      <style>body{font:16px/1.5 system-ui,sans-serif;background:#0b0f1a;color:#e6ecff;max-width:40rem;margin:3rem auto;padding:0 1rem}
      a{color:#4fd1ff}code{background:#1b2236;padding:.1rem .3rem;border-radius:4px}</style></head>
      <body><h1>${GAME_TITLE} server</h1>${body}<p><a href="/healthz">/healthz</a> shows server status.</p></body></html>`,
    );
}

function listen(server: HttpServer, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const onError = (err: Error) => reject(err);
    server.once('error', onError);
    // No host argument: listen on every interface (IPv4 and IPv6), so LAN devices AND
    // http://localhost both work.
    server.listen(port, () => {
      server.off('error', onError);
      resolve((server.address() as AddressInfo).port);
    });
  });
}

export async function startGameServer(options: GameServerOptions): Promise<RunningGameServer> {
  const app = express();
  // Don't advertise which framework we run (removes the "X-Powered-By: Express" header).
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', GAME_PAGE_CSP);
    next();
  });

  const httpServer = createServer(app);
  const io: GameIoServer = new Server(httpServer, {
    // We bundle the client library into our own JS, so Socket.IO doesn't need to serve it.
    serveClient: false,
    maxHttpBufferSize: MAX_MESSAGE_BYTES,
    // Heartbeat: notice a laptop that closed its lid within ~15 s instead of minutes.
    pingInterval: 10_000,
    pingTimeout: 5_000,
  });

  const hub = new Hub(io, {
    rng: options.rng,
    log: options.log,
    ...(options.helloTimeoutMs !== undefined && { helloTimeoutMs: options.helloTimeoutMs }),
  });

  app.get('/healthz', (_req, res) => {
    res.json({
      ok: true,
      game: GAME_TITLE,
      protocolVersion: PROTOCOL_VERSION,
      mode: options.devMode ? 'dev' : 'host',
      devicesOnline: hub.deviceCount,
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  const indexHtml = path.join(options.clientDistDir, 'index.html');
  const servesClient = !options.devMode && existsSync(indexHtml);

  if (servesClient) {
    // Vite puts a content hash in every asset filename (index-3f9a1c.js), so a changed file
    // gets a new name. Those can be cached "forever"; index.html must always be re-checked
    // so a rebuild reaches players on the next refresh.
    app.use(
      '/assets',
      express.static(path.join(options.clientDistDir, 'assets'), {
        immutable: true,
        maxAge: '365d',
      }),
    );
    app.use(express.static(options.clientDistDir, { maxAge: 0 }));
  } else {
    app.get('/', (_req, res) => sendInfoPage(res, options.devMode, options.clientDistDir));
  }

  // Last in the chain: turns any error (bad URL encoding, missing file...) into a plain
  // status message. Express's default handler would send the stack trace, which leaks file
  // paths and library versions: free reconnaissance for an attacker.
  // Express types `err` as `any`; declaring it `unknown` forces us to check before use.
  const errorHandler: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
    const status =
      typeof err === 'object' && err !== null && 'status' in err && typeof err.status === 'number'
        ? err.status
        : 500;
    if (status >= 500) options.log(`[http] ${String(err)}`);
    res
      .status(status)
      .type('text')
      .send(status === 404 ? 'Not found' : 'Request failed');
  };
  app.use(errorHandler);

  const port = await listen(httpServer, options.port);

  return {
    port,
    hub,
    servesClient,
    close: async () => {
      // io.close() disconnects every socket and also closes the HTTP server.
      httpServer.closeAllConnections();
      await io.close();
    },
  };
}
