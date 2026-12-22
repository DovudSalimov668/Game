import type { Appearance } from './appearance';
import type { ItemInstance, Tier } from './items';
import { ROBOT_DEFS, type RobotKind } from './robots';

/**
 * Phase 8: Mall Mayhem scoring (spec 12). Pure rules, no state: the server's
 * ScoreSystem keeps the numbers, the browser only shows them.
 */
export const SCORING = {
  playerKill: 100,
  /** Ending the streak of someone who had at least `streakLength` kills in a row. */
  streakEnd: 50,
  streakLength: 3,
  fusion: 5,
  /** Extra points for the rarity of a fused item, tier 1 to 5. */
  fusionTier: [0, 5, 10, 25, 50],
  jackpot: 200,
  /** First time anyone picks up a Prototype / Quantum part. */
  pickup: { 4: 10, 5: 25 } as Readonly<Record<number, number>>,
} as const;

/** Comeback help for whoever is in last place (spec 12). */
export const COMEBACK = {
  /** You must be at least this far behind the leader. */
  minGap: 100,
  /** Chance that a rarity roll near you, for you, gets a second try. */
  luck: 0.35,
  /** Shelves within this distance restock with your luck, metres. */
  luckRadius: 25,
  /** Your free drink when you respawn. */
  gift: 'chocolate_milk',
} as const;

export function killPoints(victimStreak: number): number {
  return SCORING.playerKill + (victimStreak >= SCORING.streakLength ? SCORING.streakEnd : 0);
}

export function robotPoints(kind: RobotKind): number {
  return ROBOT_DEFS[kind].score;
}

export function fusionPoints(item: Pick<ItemInstance, 'tier' | 'fused'>): number {
  const bonus = SCORING.fusionTier[item.tier - 1] ?? 0;
  return SCORING.fusion + bonus + (item.fused?.jackpot ? SCORING.jackpot : 0);
}

export function pickupPoints(tier: Tier): number {
  return SCORING.pickup[tier] ?? 0;
}

/** One line of the live scoreboard. Names and colors come from the lobby state. */
export interface ScoreRow {
  id: string;
  score: number;
  kills: number;
  deaths: number;
  robots: number;
  fused: number;
  /** Kills since your last death. */
  streak: number;
}

/** A player's whole match, for the results screen. */
export interface ResultRow extends ScoreRow {
  name: string;
  color: string;
  appearance: Appearance;
  isBot: boolean;
  bestStreak: number;
  bosses: number;
  parts: number;
  jackpots: number;
  milks: number;
  samsas: number;
  boxes: number;
  /** The best thing they fused, with its full generated name. */
  bestItem: { name: string; tier: Tier; defId: string } | null;
}

/** Best first. Same score: more kills, then fewer deaths, then the id (so the order never flickers). */
export function compareScores(a: ScoreRow, b: ScoreRow): number {
  return b.score - a.score || b.kills - a.kills || a.deaths - b.deaths || (a.id < b.id ? -1 : 1);
}

/** 1 for the best. Equal scores share a place, like at the Olympics: 1, 2, 2, 4. */
export function placeOf(rows: readonly ScoreRow[], id: string): number {
  const mine = rows.find((r) => r.id === id);
  if (!mine) return rows.length;
  return 1 + rows.filter((r) => r.score > mine.score).length;
}

/**
 * Who gets the comeback help: everyone sharing the lowest score, if the leader
 * is far enough ahead. Alone in the mall, or a close game: nobody.
 */
export function isTrailing(rows: readonly ScoreRow[], id: string): boolean {
  if (rows.length < 2) return false;
  const mine = rows.find((r) => r.id === id);
  if (!mine) return false;
  const best = Math.max(...rows.map((r) => r.score));
  const worst = Math.min(...rows.map((r) => r.score));
  return mine.score === worst && best - mine.score >= COMEBACK.minGap;
}

/** What the mall PA says, and how many ms before closing. */
export const PA_CALLS: readonly { readonly at: number; readonly text: string }[] = [
  { at: 5 * 60_000, text: '5 minutes until closing!' },
  { at: 60_000, text: '1 minute until closing!' },
  { at: 10_000, text: 'The mall closes in 10 seconds!' },
];
