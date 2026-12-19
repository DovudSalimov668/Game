/**
 * Game-wide constants shared by client and server.
 * Keeping them in one place means the two sides can never disagree about a limit.
 */

export const GAME_TITLE = 'OVERCLOCK MALL';

/**
 * Bump this whenever a network message changes shape. A browser tab that still runs an old
 * build then gets a clear "please refresh" error instead of strange bugs.
 * History: 1 = Phase 0 (demo cube), 2 = Phase 1 (cube removed).
 */
export const PROTOCOL_VERSION = 2;

/** Port of the game server (also serves the built client in `npm run host`). */
export const DEFAULT_PORT = 3000;

/** Port of the Vite dev server used by `npm run dev` (hot reload). */
export const DEV_CLIENT_PORT = 5173;

/** Hard cap on connected players. The design targets 2–4 but must hold up with 8. */
export const MAX_PLAYERS = 8;

/** Server simulation rate (Section 5.2). Used from Phase 2, when the game loop arrives. */
export const SERVER_TICK_HZ = 30;

/** Server → client snapshot rate (Section 5.2). Used from Phase 2. */
export const SNAPSHOT_HZ = 20;

/** Client → server input rate (Section 5.2). Used from Phase 2. */
export const INPUT_SEND_HZ = 30;

/** Player names are capped at 16 characters (Section 5.5). */
export const MAX_NAME_LENGTH = 16;

/** Device labels like "Edge on Windows" shown in the Phase 0 device list. */
export const MAX_DEVICE_LABEL_LENGTH = 32;

/** A socket that doesn't say `hello` within this time is disconnected. */
export const HELLO_TIMEOUT_MS = 10_000;

/**
 * Largest single message the server accepts. Socket.IO's default is 1 MB, far more than any
 * real game message, so lowering it shrinks what a malicious client can make us parse.
 */
export const MAX_MESSAGE_BYTES = 16 * 1024;
