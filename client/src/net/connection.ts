/**
 * The client's Socket.IO connection.
 *
 * The client never decides game outcomes: it sends requests (hello, "roll the cube") and
 * renders whatever the server answers. Even if someone edits this file in DevTools, they
 * can only send requests, which the server validates and rate-limits.
 */
import {
  PROTOCOL_VERSION,
  type ClientToServerEvents,
  type CubeState,
  type PresencePayload,
  type ServerErrorPayload,
  type ServerToClientEvents,
  type WelcomePayload,
} from '@overclock/shared';
import { io, type Socket } from 'socket.io-client';

type GameClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export type ConnectionStatus =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  /** The server closed the connection on purpose (wrong version, server full...). */
  | 'rejected';

export interface ConnectionListener {
  onStatus(status: ConnectionStatus, transport: string | null): void;
  onWelcome(payload: WelcomePayload): void;
  onPresence(payload: PresencePayload): void;
  onCubeState(state: CubeState): void;
  onPing(roundTripMs: number): void;
  onServerError(payload: ServerErrorPayload): void;
}

const PING_INTERVAL_MS = 2000;

export class Connection {
  private readonly socket: GameClientSocket;
  private pingTimer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly deviceLabel: string,
    private readonly listener: ConnectionListener,
  ) {
    // No URL: connect to the same host and port the page came from. That's the game server
    // in host mode, and Vite's proxy (which forwards to the game server) in dev mode.
    this.socket = io({
      // Try a WebSocket straight away instead of starting with HTTP long-polling and
      // upgrading later. On a LAN WebSockets always work, and this saves a few round trips.
      // If a WebSocket is blocked anyway, `tryAllTransports` falls back to polling.
      transports: ['websocket', 'polling'],
      tryAllTransports: true,
      reconnectionDelay: 500,
      reconnectionDelayMax: 3000,
    });

    listener.onStatus('connecting', null);

    this.socket.on('connect', () => {
      // A reconnect is a brand-new socket on the server, so say hello again every time.
      this.socket.emit('hello', { protocolVersion: PROTOCOL_VERSION, deviceLabel });
      listener.onStatus('connected', this.transportName());
      this.startPinging();
    });

    this.socket.on('disconnect', (reason) => {
      this.stopPinging();
      // "io server disconnect" means the server kicked us on purpose; Socket.IO won't retry.
      listener.onStatus(reason === 'io server disconnect' ? 'rejected' : 'reconnecting', null);
    });

    this.socket.on('connect_error', () => {
      listener.onStatus('reconnecting', null);
    });

    this.socket.on('welcome', (payload) => listener.onWelcome(payload));
    this.socket.on('presence', (payload) => listener.onPresence(payload));
    this.socket.on('cubeState', (state) => listener.onCubeState(state));
    this.socket.on('serverError', (payload) => listener.onServerError(payload));
  }

  get id(): string | undefined {
    return this.socket.id;
  }

  /** Asks the server to roll the cube. The result arrives later as a `cubeState` event. */
  requestCubeRoll(): void {
    if (this.socket.connected) {
      this.socket.emit('cubeTap');
    }
  }

  private transportName(): string | null {
    return this.socket.io.engine?.transport.name ?? null;
  }

  private startPinging(): void {
    this.stopPinging();
    const ping = () => {
      const sentAt = performance.now();
      this.socket.emit('pingCheck', sentAt, () => {
        this.listener.onPing(performance.now() - sentAt);
      });
    };
    ping();
    this.pingTimer = setInterval(ping, PING_INTERVAL_MS);
  }

  private stopPinging(): void {
    if (this.pingTimer !== undefined) {
      clearInterval(this.pingTimer);
      this.pingTimer = undefined;
    }
  }
}
