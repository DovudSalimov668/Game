import type { Tier } from './items';
import type { RobotKind } from './robots';

/**
 * Phase 9: pings (middle mouse): "look, a Quantum chip!" or "Mech here!".
 *
 * The code calls them MARKS, because "ping" is already the message that
 * measures latency.
 *
 * The browser only says WHAT it points at. The server checks that you could
 * see it and answers with the real position and item, so a mark can never lie
 * ("free Quantum chip over here!") or carry text of its own.
 */
export const MARK = {
  /** Farthest thing you can ping, from your eyes, metres. */
  RANGE: 70,
  /** Something this close to the end of the line of sight still counts as visible. */
  SIGHT_SLACK: 0.9,
  /** How long a ping stays, seconds. */
  SECONDS: 10,
  /** Pings one player can have at once. The oldest one disappears. */
  PER_PLAYER: 2,
} as const;

export type MarkTarget =
  | { readonly kind: 'item'; readonly id: number }
  | { readonly kind: 'robot'; readonly id: number }
  | { readonly kind: 'player'; readonly id: string }
  /** A spot on a wall or floor. */
  | { readonly kind: 'spot'; readonly x: number; readonly y: number; readonly z: number };

/** S→C to everyone in the match: someone pinged something. */
export interface MarkPayload {
  id: number;
  /** Who did it (their name and color come from the lobby state). */
  by: string;
  kind: MarkTarget['kind'];
  x: number;
  y: number;
  z: number;
  /** Item id for items, robot kind for robots, player id for players. */
  what?: string;
  /** Rarity of a pinged item: gives the marker its color. */
  tier?: Tier;
  /** Server time (ms) when it disappears. */
  until: number;
}

/** Narrow a mark's `what` for robots without trusting it blindly. */
export function markRobotKind(mark: MarkPayload): RobotKind | null {
  return mark.kind === 'robot' ? ((mark.what as RobotKind | undefined) ?? null) : null;
}

/**
 * Adds a mark to a list: drops the ones that are over and keeps at most
 * PER_PLAYER of each player. Client side, so it's a pure function to test.
 */
export function addMark(
  marks: readonly MarkPayload[],
  added: MarkPayload,
  now: number,
): MarkPayload[] {
  const alive = marks.filter((m) => m.until > now && m.id !== added.id);
  const mine = alive.filter((m) => m.by === added.by);
  const drop = new Set(mine.slice(0, Math.max(0, mine.length - MARK.PER_PLAYER + 1)));
  return [...alive.filter((m) => !drop.has(m)), added];
}
