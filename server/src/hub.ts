/**
 * Hub: everything that happens over Socket.IO in Phase 0.
 *
 * - accepts or rejects each device's `hello` (version check, server-full check, validation)
 * - keeps the list of connected devices ("presence") and broadcasts it on every change
 * - owns the demo cube: clients may only ASK for a roll; the server rolls and tells everyone
 * - answers ping checks so the client can show its round-trip time
 * - guards every incoming packet: unknown events, events before hello, and floods are dropped
 *
 * From Phase 2, Room.ts and Game.ts take over game state, but this connection-guard
 * pattern stays the same.
 */
import {
  CLIENT_EVENT_NAMES,
  HELLO_TIMEOUT_MS,
  MAX_DEVICE_LABEL_LENGTH,
  MAX_PLAYERS,
  PROTOCOL_VERSION,
  rollRarity,
  sanitizeDisplayText,
  type ClientToServerEvents,
  type CubeState,
  type PresenceEntry,
  type Rng,
  type ServerErrorCode,
  type ServerToClientEvents,
} from '@overclock/shared';
import type { Server, Socket } from 'socket.io';
import { TokenBucket } from './rateLimit';
import { helloSchema, isAckCallback, isFiniteNumber } from './validation';

export type GameIoServer = Server<ClientToServerEvents, ServerToClientEvents>;
type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

export type Logger = (line: string) => void;

export interface HubOptions {
  rng: Rng;
  log: Logger;
  /** Overridable so tests don't wait 10 seconds. */
  helloTimeoutMs?: number;
}

/** Room that only devices with an accepted hello join. Broadcasts go here, not to everyone. */
const ROOM_DEVICES = 'devices';

const KNOWN_EVENTS: ReadonlySet<string> = new Set(CLIENT_EVENT_NAMES);

/**
 * Packet budget per socket. Real game input later runs at 30 msg/s, so 60/s with a burst
 * of 120 never limits a legit client but cuts a flood down to size.
 */
const PACKET_BUCKET_CAPACITY = 120;
const PACKET_REFILL_PER_SECOND = 60;
/** A client whose packets are refused this many times in a row is clearly flooding. */
const FLOOD_DISCONNECT_STRIKES = 200;

/** Cube rolls: a fast clicker gets a few, a script doesn't get thousands. */
const CUBE_BUCKET_CAPACITY = 5;
const CUBE_REFILL_PER_SECOND = 3;

export class Hub {
  private readonly devices = new Map<string, PresenceEntry>();
  private cube: CubeState;
  private readonly helloTimeoutMs: number;
  /** When this server started. Lets a client tell a server restart from a plain reconnect. */
  private readonly startedAt = Date.now();

  constructor(
    private readonly io: GameIoServer,
    private readonly options: HubOptions,
  ) {
    this.helloTimeoutMs = options.helloTimeoutMs ?? HELLO_TIMEOUT_MS;
    this.cube = { tier: rollRarity(options.rng), rolledBy: null, rollCount: 0 };
    io.on('connection', (socket) => this.handleConnection(socket));
  }

  get deviceCount(): number {
    return this.devices.size;
  }

  private handleConnection(socket: GameSocket): void {
    // Per-connection state lives in this closure, so it's freed automatically on disconnect.
    let label: string | null = null;
    let floodStrikes = 0;
    const packetBucket = new TokenBucket(PACKET_BUCKET_CAPACITY, PACKET_REFILL_PER_SECOND);
    const cubeBucket = new TokenBucket(CUBE_BUCKET_CAPACITY, CUBE_REFILL_PER_SECOND);

    // Socket middleware runs for EVERY incoming packet before any `socket.on` handler.
    // Calling next(err) drops the packet; the handler never sees it.
    socket.use(([eventName], next) => {
      if (!KNOWN_EVENTS.has(eventName)) {
        next(new Error(`unknown event "${String(eventName).slice(0, 32)}"`));
        return;
      }
      if (label === null && eventName !== 'hello') {
        next(new Error('ignored: event before hello'));
        return;
      }
      if (!packetBucket.tryTake()) {
        floodStrikes++;
        if (floodStrikes >= FLOOD_DISCONNECT_STRIKES) {
          this.reject(socket, 'RATE_LIMITED', 'Too many messages. Disconnected.');
        }
        next(new Error('rate limited'));
        return;
      }
      floodStrikes = 0;
      next();
    });

    // Dropped packets surface here. Rate-limit drops are expected during a flood and would
    // spam the console, so only the other reasons are logged.
    socket.on('error', (err) => {
      if (err.message !== 'rate limited') {
        this.options.log(`[drop] ${socket.id}: ${err.message}`);
      }
    });

    const helloTimer = setTimeout(() => {
      if (label === null) {
        this.reject(socket, 'HELLO_TIMEOUT', 'No hello received in time.');
      }
    }, this.helloTimeoutMs);

    // The parameter is `unknown` on purpose: the declared type is what an honest client
    // sends, but we must assume nothing until the schema says otherwise.
    socket.on('hello', (raw: unknown) => {
      if (label !== null) return; // one hello per connection; repeats are ignored

      const parsed = helloSchema.safeParse(raw);
      if (!parsed.success) {
        this.reject(socket, 'BAD_REQUEST', 'Malformed hello message.');
        return;
      }
      if (parsed.data.protocolVersion !== PROTOCOL_VERSION) {
        this.reject(
          socket,
          'PROTOCOL_MISMATCH',
          `Version mismatch (you: ${parsed.data.protocolVersion}, server: ${PROTOCOL_VERSION}). Refresh the page with Ctrl+F5.`,
        );
        return;
      }
      if (this.devices.size >= MAX_PLAYERS) {
        this.reject(socket, 'SERVER_FULL', `The server is full (${MAX_PLAYERS} players max).`);
        return;
      }

      clearTimeout(helloTimer);
      label =
        sanitizeDisplayText(parsed.data.deviceLabel, MAX_DEVICE_LABEL_LENGTH) || 'Unknown device';
      this.devices.set(socket.id, { id: socket.id, label, connectedAt: Date.now() });
      void socket.join(ROOM_DEVICES);

      socket.emit('welcome', {
        yourId: socket.id,
        protocolVersion: PROTOCOL_VERSION,
        serverStartedAt: this.startedAt,
        cube: this.cube,
      });
      this.broadcastPresence();
      this.options.log(`[join] ${label} (${socket.id}). ${this.devices.size} online`);
    });

    socket.on('pingCheck', (clientTime: unknown, ack: unknown) => {
      if (!isFiniteNumber(clientTime) || !isAckCallback(ack)) return;
      (ack as (serverTime: number) => void)(Date.now());
    });

    socket.on('cubeTap', () => {
      if (label === null || !cubeBucket.tryTake()) return;
      // The server alone rolls, using the shared pure function and its own RNG.
      this.cube = {
        tier: rollRarity(this.options.rng),
        rolledBy: label,
        rollCount: this.cube.rollCount + 1,
      };
      this.io.to(ROOM_DEVICES).emit('cubeState', this.cube);
    });

    socket.on('disconnect', (reason) => {
      clearTimeout(helloTimer);
      if (this.devices.delete(socket.id)) {
        this.broadcastPresence();
        this.options.log(`[leave] ${label ?? socket.id} (${reason}). ${this.devices.size} online`);
      }
    });
  }

  private broadcastPresence(): void {
    this.io.to(ROOM_DEVICES).emit('presence', { devices: [...this.devices.values()] });
  }

  /**
   * Tells the client why, then disconnects it. A server-side disconnect also stops the
   * client from auto-reconnecting, which is right for "server full" or "wrong version".
   */
  private reject(socket: GameSocket, code: ServerErrorCode, message: string): void {
    if (!socket.connected) return;
    socket.emit('serverError', { code, message });
    socket.disconnect();
  }
}
