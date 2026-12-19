/**
 * Integration test: starts the REAL server on a random port and connects REAL Socket.IO
 * clients, exactly like browsers would. This proves the connection pipeline
 * (hello → welcome → presence → ping) and its security guards without opening a browser.
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  MAX_PLAYERS,
  PROTOCOL_VERSION,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@overclock/shared';
import { io as connect, type Socket } from 'socket.io-client';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { startGameServer, type RunningGameServer } from './app';

type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let server: RunningGameServer;
let baseUrl: string;
let distDir: string;
const logLines: string[] = [];
const openSockets: ClientSocket[] = [];

beforeAll(async () => {
  // A fake client build, so the static file serving path is exercised too.
  distDir = mkdtempSync(path.join(tmpdir(), 'overclock-dist-'));
  mkdirSync(path.join(distDir, 'assets'));
  writeFileSync(path.join(distDir, 'index.html'), '<!DOCTYPE html><title>test build</title>');
  writeFileSync(path.join(distDir, 'assets', 'app-abc123.js'), 'console.log("hi")');

  server = await startGameServer({
    port: 0,
    clientDistDir: distDir,
    devMode: false,
    log: (line) => logLines.push(line),
    helloTimeoutMs: 300,
  });
  baseUrl = `http://127.0.0.1:${server.port}`;
});

afterEach(async () => {
  for (const socket of openSockets.splice(0)) socket.disconnect();
  // The server notices disconnects asynchronously; wait until it's empty so tests stay
  // independent (the "server full" test needs every slot free).
  const deadline = Date.now() + 2000;
  while (server.hub.deviceCount > 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
});

afterAll(async () => {
  await server.close();
  rmSync(distDir, { recursive: true, force: true });
});

function openSocket(): ClientSocket {
  const socket: ClientSocket = connect(baseUrl, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
  });
  openSockets.push(socket);
  return socket;
}

/** Resolves with the first payload of `event`. */
function next<E extends keyof ServerToClientEvents>(
  socket: ClientSocket,
  event: E,
): Promise<Parameters<ServerToClientEvents[E]>[0]> {
  return new Promise((resolve) => {
    // The cast bridges Socket.IO's generic listener type and our narrowed resolve.
    socket.once(event, resolve as never);
  });
}

/** Resolves on the first `presence` broadcast that lists exactly `count` devices. */
function presenceWithCount(socket: ClientSocket, count: number) {
  return new Promise<Parameters<ServerToClientEvents['presence']>[0]>((resolve) => {
    const handler: ServerToClientEvents['presence'] = (payload) => {
      if (payload.devices.length === count) {
        socket.off('presence', handler);
        resolve(payload);
      }
    };
    socket.on('presence', handler);
  });
}

function waitForDisconnect(socket: ClientSocket): Promise<string> {
  return new Promise((resolve) => socket.once('disconnect', (reason) => resolve(reason)));
}

/** Sends a ping check and resolves with the server time, or null if no answer comes in time. */
function pingOnce(socket: ClientSocket, timeoutMs = 300): Promise<number | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), timeoutMs);
    socket.emit('pingCheck', Date.now(), (serverTime) => {
      clearTimeout(timer);
      resolve(serverTime);
    });
  });
}

async function joinAs(label: string) {
  const socket = openSocket();
  const welcome = next(socket, 'welcome');
  socket.emit('hello', { protocolVersion: PROTOCOL_VERSION, deviceLabel: label });
  return { socket, welcome: await welcome };
}

describe('HTTP', () => {
  it('GET /healthz reports status', async () => {
    const res = await fetch(`${baseUrl}/healthz`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ ok: true, protocolVersion: PROTOCOL_VERSION, mode: 'host' });
  });

  it('serves the built client with security headers', async () => {
    const res = await fetch(`${baseUrl}/`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('test build');
    expect(res.headers.get('content-security-policy')).toContain("script-src 'self'");
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-powered-by')).toBeNull();
  });

  it('caches hashed assets long-term', async () => {
    const res = await fetch(`${baseUrl}/assets/app-abc123.js`);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('immutable');
  });

  it('answers unknown paths and bad URLs without leaking a stack trace', async () => {
    const missing = await fetch(`${baseUrl}/assets/nope.js`);
    expect(missing.status).toBe(404);
    const bad = await fetch(`${baseUrl}/%E0%A4%A`);
    const text = await bad.text();
    expect(bad.status).toBeGreaterThanOrEqual(400);
    expect(text).not.toMatch(/at .*\(.*:\d+:\d+\)/); // no "at fn (file:line:col)" frames
    expect(text).not.toContain('node_modules');
  });
});

describe('Socket.IO pipeline', () => {
  it('welcomes a device and lists it in presence', async () => {
    const socket = openSocket();
    const welcome = next(socket, 'welcome');
    const presence = presenceWithCount(socket, 1);
    socket.emit('hello', { protocolVersion: PROTOCOL_VERSION, deviceLabel: 'Test Laptop A' });

    const w = await welcome;
    expect(w.yourId).toBe(socket.id);
    expect(w.protocolVersion).toBe(PROTOCOL_VERSION);
    expect(w.serverStartedAt).toBeLessThanOrEqual(Date.now());

    const p = await presence;
    expect(p.devices[0]?.label).toBe('Test Laptop A');
  });

  it('shows two devices to each other', async () => {
    const a = await joinAs('Laptop A');
    const aSeesTwo = presenceWithCount(a.socket, 2);
    const b = await joinAs('Laptop B');
    const presence = await aSeesTwo;
    expect(presence.devices.map((d) => d.label).sort()).toEqual(['Laptop A', 'Laptop B']);
    expect(presence.devices.map((d) => d.id)).toContain(b.welcome.yourId);
  });

  it('removes a device from presence when it disconnects', async () => {
    const a = await joinAs('Stayer');
    const aSeesTwo = presenceWithCount(a.socket, 2);
    const b = await joinAs('Leaver');
    await aSeesTwo;
    const aSeesOne = presenceWithCount(a.socket, 1);
    b.socket.disconnect();
    const p = await aSeesOne;
    expect(p.devices[0]?.label).toBe('Stayer');
  });

  it('answers ping checks with the server time', async () => {
    const { socket } = await joinAs('Pinger');
    const serverTime = await pingOnce(socket, 2000);
    expect(serverTime).not.toBeNull();
    expect(Math.abs(serverTime! - Date.now())).toBeLessThan(5000);
  });

  it('sanitizes the device label before showing it to others', async () => {
    const socket = openSocket();
    // Listen before sending hello: the presence broadcast follows the welcome immediately.
    const presence = presenceWithCount(socket, 1);
    socket.emit('hello', {
      protocolVersion: PROTOCOL_VERSION,
      deviceLabel: '<img src=x onerror=alert(1)>Evil\u202E Device',
    });
    expect((await presence).devices[0]?.label).toBe('Evil Device');
  });
});

describe('Socket.IO security', () => {
  it('rejects a client with the wrong protocol version', async () => {
    const socket = openSocket();
    const error = next(socket, 'serverError');
    const disconnected = waitForDisconnect(socket);
    socket.emit('hello', { protocolVersion: PROTOCOL_VERSION + 1, deviceLabel: 'Old tab' });
    expect((await error).code).toBe('PROTOCOL_MISMATCH');
    expect(await disconnected).toBe('io server disconnect');
  });

  it('rejects a malformed hello', async () => {
    const socket = openSocket();
    const error = next(socket, 'serverError');
    // Deliberately wrong payload, as a hand-crafted packet would send it.
    socket.emit('hello', { protocolVersion: 'one', deviceLabel: 7 } as never);
    expect((await error).code).toBe('BAD_REQUEST');
  });

  it('disconnects a socket that never says hello', async () => {
    const socket = openSocket();
    const error = next(socket, 'serverError');
    expect((await error).code).toBe('HELLO_TIMEOUT');
  });

  it('ignores events sent before hello', async () => {
    const sneaky = openSocket();
    await new Promise<void>((resolve) => sneaky.once('connect', () => resolve()));
    // The guard drops the packet before any handler runs, so the ack never comes back.
    expect(await pingOnce(sneaky)).toBeNull();
    expect(logLines.some((l) => l.includes('ignored: event before hello'))).toBe(true);
  });

  it('rate-limits packets from one device', async () => {
    const { socket } = await joinAs('Spammer');
    let answered = 0;
    for (let i = 0; i < 180; i++) socket.emit('pingCheck', i, () => answered++);
    await new Promise((resolve) => setTimeout(resolve, 300));
    // The bucket holds 120 tokens and the hello already used one, so 119 pings get through,
    // plus a few tokens refilled while sending. Never all 180.
    expect(answered).toBeGreaterThanOrEqual(119);
    expect(answered).toBeLessThan(160);
    expect(socket.connected).toBe(true); // a short burst is not punished with a kick
  });

  it('disconnects a device that keeps flooding', async () => {
    const { socket } = await joinAs('Flooder');
    const error = next(socket, 'serverError');
    const disconnected = waitForDisconnect(socket);
    for (let i = 0; i < 1000; i++) socket.emit('pingCheck', i, () => undefined);
    expect((await error).code).toBe('RATE_LIMITED');
    expect(await disconnected).toBe('io server disconnect');
  });

  it(`refuses device number ${MAX_PLAYERS + 1}`, async () => {
    for (let i = 0; i < MAX_PLAYERS; i++) await joinAs(`Player ${i + 1}`);
    const extra = openSocket();
    const error = next(extra, 'serverError');
    extra.emit('hello', { protocolVersion: PROTOCOL_VERSION, deviceLabel: 'One too many' });
    expect((await error).code).toBe('SERVER_FULL');
  });

  it('logs dropped unknown events', async () => {
    const { socket } = await joinAs('Prober');
    // Bypass the typed API to send an event the protocol doesn't have.
    (socket as unknown as { emit: (event: string) => void }).emit('giveMeAllTheLoot');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(logLines.some((l) => l.includes('unknown event "giveMeAllTheLoot"'))).toBe(true);
  });
});
