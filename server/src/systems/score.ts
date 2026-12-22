import {
  compareScores,
  fusionPoints,
  getItemDef,
  isBoss,
  isTrailing,
  itemDisplayName,
  killPoints,
  pickupPoints,
  robotPoints,
  type Appearance,
  type ItemInstance,
  type ResultRow,
  type RobotKind,
  type ScoreRow,
} from '@overclock/shared';

/** How a player looks on the results screen. The Room knows this, not the Game. */
export interface PlayerProfile {
  name: string;
  color: string;
  appearance: Appearance;
  isBot: boolean;
}

type Stats = Omit<ResultRow, keyof PlayerProfile>;

/**
 * Phase 8: everyone's points and statistics for one match (rules in
 * shared/logic/score.ts). Only the server ever adds points; there is no
 * message a client could send to get some.
 *
 * Players who leave keep their line, so the results are complete, and someone
 * who reconnects gets a new one (a new connection is a new player to us).
 */
export class ScoreSystem {
  private readonly stats = new Map<string, Stats>();
  private readonly playing = new Set<string>();
  /**
   * Parts that already gave their pickup bonus. Without this, two friends
   * could pass one Quantum Chip back and forth all match.
   */
  private readonly counted = new Set<string>();
  /** Something changed since the last broadcast. */
  dirty = false;

  add(id: string): void {
    this.playing.add(id);
    this.dirty = true;
    if (this.stats.has(id)) return;
    this.stats.set(id, {
      id,
      score: 0,
      kills: 0,
      deaths: 0,
      robots: 0,
      fused: 0,
      streak: 0,
      bestStreak: 0,
      bosses: 0,
      parts: 0,
      jackpots: 0,
      milks: 0,
      samsas: 0,
      boxes: 0,
      bestItem: null,
    });
  }

  leave(id: string): void {
    this.playing.delete(id);
    this.dirty = true;
  }

  /** A death, and points for whoever caused it (null: a robot, the mall or gravity). */
  death(victimId: string, killerId: string | null): void {
    const victim = this.stats.get(victimId);
    const streak = victim?.streak ?? 0;
    if (victim) {
      victim.deaths++;
      victim.streak = 0;
    }
    const killer = killerId && killerId !== victimId ? this.stats.get(killerId) : undefined;
    if (killer) {
      killer.kills++;
      killer.streak++;
      killer.bestStreak = Math.max(killer.bestStreak, killer.streak);
      killer.score += killPoints(streak);
    }
    this.dirty = true;
  }

  robot(killerId: string, kind: RobotKind): void {
    const s = this.stats.get(killerId);
    if (!s) return;
    s.robots++;
    if (isBoss(kind)) s.bosses++;
    s.score += robotPoints(kind);
    this.dirty = true;
  }

  fused(id: string, item: ItemInstance): void {
    const s = this.stats.get(id);
    if (!s) return;
    s.fused++;
    if (item.fused?.jackpot) s.jackpots++;
    s.score += fusionPoints(item);
    // Best = a jackpot, else the highest rarity; the newer one wins a tie.
    const rank = item.tier + (item.fused?.jackpot ? 10 : 0);
    if (!s.bestItem || rank >= this.bestRank(s)) {
      s.bestItem = { name: itemDisplayName(item), tier: item.tier, defId: item.defId };
      this.bestRanks.set(id, rank);
    }
    this.dirty = true;
  }
  private readonly bestRanks = new Map<string, number>();
  private bestRank(s: Stats): number {
    return this.bestRanks.get(s.id) ?? 0;
  }

  /** Someone picked something up. Each part counts once per match, for the first one who takes it. */
  pickup(id: string, item: ItemInstance): void {
    const s = this.stats.get(id);
    if (!s || getItemDef(item.defId)?.kind !== 'part' || this.counted.has(item.uid)) return;
    this.counted.add(item.uid);
    s.parts++;
    s.score += pickupPoints(item.tier);
    this.dirty = true;
  }

  /** Parts that come out of a player's own fused item don't count as found. */
  ignore(items: readonly ItemInstance[]): void {
    for (const item of items) this.counted.add(item.uid);
  }

  ate(id: string, defId: string): void {
    const s = this.stats.get(id);
    if (!s) return;
    if (defId === 'chocolate_milk' || defId === 'golden_chocolate_milk') s.milks++;
    else if (defId === 'samsa') s.samsas++;
  }

  openedBox(id: string): void {
    const s = this.stats.get(id);
    if (s) s.boxes++;
  }

  /** The live scoreboard: players in the match now, best first. */
  rows(): ScoreRow[] {
    const rows: ScoreRow[] = [];
    for (const id of this.playing) {
      const s = this.stats.get(id);
      if (!s) continue;
      const { score, kills, deaths, robots, fused, streak } = s;
      rows.push({ id, score, kills, deaths, robots, fused, streak });
    }
    return rows.sort(compareScores);
  }

  /** In last place, far enough behind to get the comeback help. */
  isTrailing(id: string): boolean {
    return isTrailing(this.rows(), id);
  }

  /** Everyone's match, best first. People who left with nothing to show are skipped. */
  results(profileOf: (id: string) => PlayerProfile | undefined): ResultRow[] {
    const rows: ResultRow[] = [];
    for (const s of this.stats.values()) {
      if (!this.playing.has(s.id) && s.score === 0) continue;
      const profile = profileOf(s.id);
      if (profile) rows.push({ ...s, ...profile });
    }
    return rows.sort(compareScores);
  }
}
