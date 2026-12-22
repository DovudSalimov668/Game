/**
 * Game-wide constants shared by client and server.
 * Keeping them in one place means the two sides can never disagree about,
 * for example, how often the server ticks.
 */

export const GAME_TITLE = 'Overclock Mall';

/**
 * Bump this whenever the message format changes. An old browser tab that is
 * still open after you update the server then gets a clear "please refresh"
 * error instead of strange bugs caused by mismatched messages. The same goes for
 * the mall generator: both sides must build the identical mall from a seed.
 */
export const PROTOCOL_VERSION = 11;

/** Mall seed used when the host doesn't choose one (Phase 2 adds a lobby picker). */
export const DEFAULT_MALL_SEED = 'overclock';

/** Longest allowed mall seed text. */
export const MALL_SEED_MAX_LENGTH = 32;

/** Port the game server listens on (and the port friends type in the URL). */
export const DEFAULT_SERVER_PORT = 3000;

/** Port of the Vite dev server during `npm run dev` only. */
export const DEV_CLIENT_PORT = 5173;

/** Server simulation rate (Section 5.2). Used from Phase 2 on. */
export const SERVER_TICK_HZ = 30;

/** How often the server sends world snapshots to each client (Phase 2+). */
export const SNAPSHOT_HZ = 20;

/** How often a client sends its batched inputs (Phase 2+). */
export const INPUT_SEND_HZ = 30;

/** Hard limit on players in one match. Usually 2 to 4 play, 8 must still work. */
export const MAX_PLAYERS = 8;

/** Longest allowed player name, counted in visible characters. */
export const NAME_MAX_LENGTH = 16;

/**
 * Rate limits use a "token bucket": you may burst up to `capacity` actions,
 * then you get `refillPerSecond` new actions each second.
 */
export interface RateLimit {
  readonly capacity: number;
  readonly refillPerSecond: number;
}

/** Latency pings: the client sends one every 2 s, so 10 burst / 2 per s is generous. */
export const PING_RATE_LIMIT: RateLimit = { capacity: 10, refillPerSecond: 2 };

/** How often the client measures its round-trip time to the server. */
export const PING_INTERVAL_MS = 2000;

/**
 * Largest single message the server accepts, in bytes. Socket.IO's default
 * is 1 MB; nothing in this game is anywhere near that, and a small limit stops
 * a malicious client from making the server parse huge payloads.
 */
export const MAX_MESSAGE_BYTES = 16 * 1024;

/** Phase 2: lobby actions (ready, profile, settings), a burst of 10, then 3 per second. */
export const LOBBY_RATE_LIMIT: RateLimit = { capacity: 10, refillPerSecond: 3 };

/**
 * Input messages: clients send ~30 per second. The bucket allows bursts after a
 * hiccup (Wi-Fi stall), but the server ALSO limits how much simulated time a
 * player gets (see INPUT_TIME_BUDGET_S), so sending more inputs never makes
 * you faster.
 */
export const INPUT_RATE_LIMIT: RateLimit = { capacity: 60, refillPerSecond: 40 };

/** Chat: a burst of 4 messages, then one per second. */
export const CHAT_RATE_LIMIT: RateLimit = { capacity: 4, refillPerSecond: 1 };

export const CHAT_MAX_LENGTH = 200;

/** Most input commands accepted in one `input` message. */
export const MAX_INPUTS_PER_MESSAGE = 16;

/** Most unprocessed inputs the server keeps per player (1 s worth at 60 Hz). */
export const MAX_QUEUED_INPUTS = 60;

/**
 * Most simulated time a player can "save up" while their inputs are delayed,
 * in seconds. Caps catch-up after a lag spike, and stops speed hacks.
 */
export const INPUT_TIME_BUDGET_S = 0.25;

/** Other players are only sent to you within this distance (interest management). */
export const INTEREST_RADIUS = 90;

/** Remote players are drawn this far in the past, so there are always two snapshots to blend. */
export const INTERPOLATION_DELAY_MS = 100;

/** Match lengths the host can pick (spec: 10 or 15 minutes). */
export const MATCH_MINUTES_OPTIONS = [10, 15] as const;
export type MatchMinutes = (typeof MATCH_MINUTES_OPTIONS)[number];

export const DIFFICULTIES = ['easy', 'normal', 'hard'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

/** Accent colors players can pick from. The server only accepts these. */
export const PLAYER_COLORS = [
  '#4dabff',
  '#ff6b6b',
  '#ffd43b',
  '#51cf66',
  '#cc5de8',
  '#ff922b',
  '#22d3ee',
  '#f783ac',
] as const;

/** Starting (and normal maximum) health. Protein Bars raise the maximum for a while. */
export const PLAYER_MAX_HP = 100;

/** Phase 3: how far from your eyes you can grab an item (metres). */
export const PICKUP_RANGE = 3;

/** Pickups, drops and eating: a burst of 8, then 6 per second. */
export const ITEM_RATE_LIMIT: RateLimit = { capacity: 8, refillPerSecond: 6 };

/** Most items lying in the world at once (shelf loot + dropped items). */
export const MAX_WORLD_ITEMS = 1000;

/** Most dropped items (oldest disappear first), so dropping can't flood the mall. */
export const MAX_DROPPED_ITEMS = 120;

/** Phase 4: fusing, disassembling and rerolling. A burst of 4, then 2 per second. */
export const FUSION_RATE_LIMIT: RateLimit = { capacity: 4, refillPerSecond: 2 };

/** How long the golden jackpot beam stays over a workbench (ms). */
export const JACKPOT_BEAM_MS = 20_000;

/** Phase 5: equip, unequip, weapon switch, vent. A burst of 10, then 5 per second. */
export const GEAR_RATE_LIMIT: RateLimit = { capacity: 10, refillPerSecond: 5 };

/** Phase 5: gadget uses. The real limit is each gadget's cooldown; this stops floods. */
export const GADGET_RATE_LIMIT: RateLimit = { capacity: 4, refillPerSecond: 2 };

/** Phase 8: starting and stopping to open boxes. A burst of 6, then 4 per second. */
export const INTERACT_RATE_LIMIT: RateLimit = { capacity: 6, refillPerSecond: 4 };

/** Phase 9: pings. A burst of 3, then one every 2 seconds: enough to point, too few to annoy. */
export const MARK_RATE_LIMIT: RateLimit = { capacity: 3, refillPerSecond: 0.5 };

/** Phase 8: the live scoreboard is sent at most this often (ms). */
export const SCORE_INTERVAL_MS = 500;

/** Stand-in item id for a dropped loot bag (Phase 5). */
export const LOOT_BAG_ID = 'loot_bag';
