/**
 * The network protocol: every message the client and server exchange, as TypeScript types.
 *
 * Socket.IO accepts these interfaces as generics (`Server<ClientToServerEvents, ...>`), so
 * a typo in an event name or a wrong payload shape is a compile error on BOTH sides.
 *
 * Important: types only exist at compile time. A malicious client can send anything, so the
 * server still validates every payload at runtime (see server/src/validation.ts).
 *
 * Phase 0 contains only the "pipeline check" messages. Later phases add join, input,
 * snapshot, inventory, fusion and so on to these same interfaces.
 */
import type { RarityTier } from '../rarity';

// ---------------------------------------------------------------------------
// Payloads
// ---------------------------------------------------------------------------

/** First message a client sends after connecting. */
export interface HelloPayload {
  protocolVersion: number;
  /** Short human label for the device, e.g. "Edge on Windows". Sanitized by the server. */
  deviceLabel: string;
}

/** State of the Phase 0 demo cube. Only the server changes it. */
export interface CubeState {
  /** Rarity tier the server rolled last. */
  tier: RarityTier;
  /** Device label of whoever triggered the last roll, or null before the first roll. */
  rolledBy: string | null;
  /** Total rolls since the server started. */
  rollCount: number;
}

/** The server's answer to a valid `hello`. */
export interface WelcomePayload {
  /** Your socket id. Other devices see the same id in the presence list. */
  yourId: string;
  protocolVersion: number;
  /** Unix ms when the server started; helps tell a server restart from a reconnect. */
  serverStartedAt: number;
  cube: CubeState;
}

export interface PresenceEntry {
  id: string;
  label: string;
  /** Unix ms when this device's hello was accepted. */
  connectedAt: number;
}

/** Full list of devices that completed the hello, broadcast whenever it changes. */
export interface PresencePayload {
  devices: PresenceEntry[];
}

export type ServerErrorCode =
  'PROTOCOL_MISMATCH' | 'SERVER_FULL' | 'BAD_REQUEST' | 'RATE_LIMITED' | 'HELLO_TIMEOUT';

export interface ServerErrorPayload {
  code: ServerErrorCode;
  message: string;
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

/** Client → Server */
export interface ClientToServerEvents {
  hello: (payload: HelloPayload) => void;
  /**
   * Round-trip time measurement. The client sends its own clock value; the server answers
   * through Socket.IO's acknowledgement callback with the server clock.
   */
  pingCheck: (clientTime: number, ack: (serverTime: number) => void) => void;
  /** "Please roll the cube." A request only: the server decides the result. */
  cubeTap: () => void;
}

/** Server → Client */
export interface ServerToClientEvents {
  welcome: (payload: WelcomePayload) => void;
  presence: (payload: PresencePayload) => void;
  cubeState: (payload: CubeState) => void;
  /**
   * Called `serverError`, not `error`: Socket.IO reserved `error` for internal use in older
   * versions, and a distinct name keeps our errors separate from transport errors.
   */
  serverError: (payload: ServerErrorPayload) => void;
}

/** Every client event name. The server rejects any packet whose name isn't in this list. */
export const CLIENT_EVENT_NAMES = [
  'hello',
  'pingCheck',
  'cubeTap',
] as const satisfies readonly (keyof ClientToServerEvents)[];
