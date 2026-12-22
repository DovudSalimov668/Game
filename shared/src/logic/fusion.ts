import affixesJson from '../data/affixes.json';
import fusionTablesJson from '../data/fusionTables.json';
import type { Rng } from '../rng';
import {
  BRANDS,
  CONSUMABLES,
  FUSED_BASES,
  FUSED_CATEGORIES,
  getItemDef,
  JACKPOTS,
  makePart,
  partStats,
  PARTS,
  rarityOf,
  weightedPick,
  type FusedCategory,
  type FusedData,
  type FusedDef,
  type FusedPart,
  type ItemInstance,
  type PartDef,
  type Tier,
} from './items';

/**
 * FULLY RANDOM FUSION (spec Section 8), as pure functions.
 *
 * `fuse(parts, rng)` takes 2-4 parts and an RNG and returns a brand-new item.
 * It never reads a clock, Math.random() or anything global, so:
 *  - tests pass a fixed-seed RNG and get the exact same item every time;
 *  - the SERVER creates a fresh RNG from a crypto-random seed for every real
 *    fusion. The browser never sees the seed, so a player can't predict a
 *    result or "reroll" by asking again: the result only exists once the
 *    server has rolled it.
 *
 * WHAT you get is random; HOW STRONG it is follows the power score of the
 * inputs (tier, quality and how many parts you put in).
 *
 * All the numbers live in fusionTables.json, affixes.json and jackpots.json;
 * `npm run fusion-sim` prints what they add up to over 10,000 fusions.
 */

// ------------------------------------------------------------ the data ---

export interface StatInfo {
  readonly label: string;
  readonly unit: string;
  readonly decimals: number;
  /** "lower" for heat, energy, cooldown: better items have less. */
  readonly better: 'higher' | 'lower';
}

export interface AffixDef {
  readonly id: string;
  readonly name: string;
  readonly position: 'prefix' | 'suffix';
  /** positive = only good, mixed = good and bad, cursed = mostly bad. */
  readonly kind: 'positive' | 'mixed' | 'cursed';
  readonly weight: number;
  /** Fused categories it can appear on, or ["any"]. */
  readonly categories: readonly string[];
  /** Percent changes, e.g. { damage: 15, heat: 10 }. "weight" changes the item's kg. */
  readonly mods: Readonly<Record<string, number>>;
  readonly text: string;
  /** Special behaviour that starts working with combat (Phase 5). */
  readonly effect?: string;
  readonly minTier: number;
}

export interface FusionConfig {
  readonly minParts: number;
  readonly maxParts: number;
  /** How much part tags pull the category roll (0.1 = +10% per matching tag). 0 = off. */
  readonly flavorBias: number;
  /** ± random spread on every stat (0.15 = ±15%). */
  readonly statSpread: number;
  /** Stat factor at power 0 and power 1. */
  readonly powerFactor: readonly [number, number];
  /** Output tier weights (tiers 1-5) at power 0 and at power 1; blended in between. */
  readonly tierWeights: {
    readonly lowPower: readonly number[];
    readonly highPower: readonly number[];
  };
  /** Per tier: weights for 0, 1, 2, 3 affixes. */
  readonly affixCount: Readonly<Record<string, readonly number[]>>;
  readonly jackpot: {
    readonly minChance: number;
    readonly maxChance: number;
    readonly curve: number;
  };
  readonly special: Readonly<
    Record<string, { readonly jackpotBonus?: number; readonly cursedWeightMultiplier?: number }>
  >;
  readonly channelSeconds: {
    readonly base: number;
    readonly perExtraPart: number;
    readonly highPowerBonus: number;
    readonly highPower: number;
  };
  readonly disassemble: {
    readonly minParts: number;
    readonly maxParts: number;
    readonly qualityFactor: readonly [number, number];
  };
  readonly categories: Readonly<
    Record<FusedCategory, { readonly weight: number; readonly tags: readonly string[] }>
  >;
  readonly stats: Readonly<Record<string, StatInfo>>;
}

export const FUSION_CONFIG = fusionTablesJson as unknown as FusionConfig;
export const AFFIXES: readonly AffixDef[] = (
  affixesJson.affixes as unknown as (Omit<AffixDef, 'minTier'> & { minTier?: number })[]
).map((a) => ({ ...a, minTier: a.minTier ?? 1 }));
const AFFIX_BY_ID = new Map(AFFIXES.map((a) => [a.id, a]));

export function getAffix(id: string): AffixDef | undefined {
  return AFFIX_BY_ID.get(id);
}

export function statInfo(id: string): StatInfo {
  return FUSION_CONFIG.stats[id] ?? { label: id, unit: '', decimals: 1, better: 'higher' as const };
}

// ----------------------------------------------------------- the input ---

export type FuseResult = { ok: true; item: ItemInstance } | { ok: false; error: string };

/** True for things that may go into the fusion slots: parts, and junk as a "booster". */
export function isFusionInput(item: ItemInstance): boolean {
  const def = getItemDef(item.defId);
  if (!def) return false;
  if (def.kind === 'part') return def.lootable;
  return def.kind === 'fused' && def.category === 'junk';
}

/**
 * Checks a list of inputs. Rejects 1 part, 5 parts, the same item twice,
 * unknown ids, food, finished fused items and the story keycard.
 */
export function validateFusionInput(items: readonly ItemInstance[]): string | null {
  const { minParts, maxParts } = FUSION_CONFIG;
  if (items.length < minParts) return `Put at least ${minParts} parts in.`;
  if (items.length > maxParts) return `At most ${maxParts} parts fit on the workbench.`;
  const uids = new Set<string>();
  for (const item of items) {
    if (uids.has(item.uid)) return 'The same part is in two slots.';
    uids.add(item.uid);
    const def = getItemDef(item.defId);
    if (!def) return `Unknown item "${item.defId}".`;
    if (item.count !== 1) return 'Fuse single parts, not stacks.';
    if (!isFusionInput(item)) {
      if (def.kind === 'consumable') return `${def.name} is food. Eat it instead.`;
      if (def.kind === 'part') return `${def.name} is too important to melt down.`;
      return 'Finished items can be disassembled or rerolled, not fused again.';
    }
  }
  return null;
}

/** One input's strength, 0..1: mostly its tier, a little its quality. Junk boosters are fixed. */
export function partPower(item: ItemInstance): number {
  const def = getItemDef(item.defId);
  if (def?.kind === 'fused') return def.boosterPower ?? 0.5;
  const tier = (item.tier - 1) / 4;
  const quality = (item.quality ?? 50) / 100;
  return 0.8 * tier + 0.2 * quality;
}

/**
 * Power score 0..1 (spec 8.2 step 1): 80% the average strength of the inputs,
 * 20% how many you used (4 parts beat 2). Two Refurbished quality-0 parts = 0,
 * four Quantum quality-100 parts = 1.
 */
export function powerScore(items: readonly ItemInstance[]): number {
  if (items.length === 0) return 0;
  let sum = 0;
  for (const item of items) sum += partPower(item);
  const average = sum / items.length;
  const { minParts, maxParts } = FUSION_CONFIG;
  const count = (items.length - minParts) / Math.max(1, maxParts - minParts);
  return clamp01(0.8 * average + 0.2 * clamp01(count));
}

/** 1..5 stars for the fusion screen. */
export function powerStars(power: number): number {
  return 1 + Math.round(clamp01(power) * 4);
}

/** The flavour text under the stars. Depends only on the inputs, so it doesn't leak the result. */
export function riskText(items: readonly ItemInstance[]): string {
  if (items.length === 0) return 'Put 2 to 4 parts on the workbench.';
  if (items.length < FUSION_CONFIG.minParts) return 'One more part and it might just work.';
  const ids = items.map((i) => i.defId);
  if (ids.includes('cursed_usb')) return 'Something in this mix is whispering. Bad idea? Probably.';
  if (ids.includes('golden_cable')) return 'The golden cable hums. Feeling lucky?';
  const defs = items.map((i) => getItemDef(i.defId));
  if (defs.some((d) => d?.kind === 'fused')) return 'Recycled junk as a booster. Bold.';
  const categories = new Set(defs.map((d) => (d?.kind === 'part' ? d.category : 'x')));
  const power = powerScore(items);
  if (power >= 0.8) return 'Top-shelf parts. If this goes wrong, it goes VERY wrong.';
  if (categories.size >= 4) return 'Unstable mix! Results unpredictable…';
  if (categories.size === 1) return 'All the same kind of part. The workbench is not impressed.';
  if (power < 0.25) return 'Cheap parts. Lower your expectations. Then lower them again.';
  return 'Sparks are likely. Results are not.';
}

/** Seconds the FUSE channel takes: 3 s for 2 parts, +1 s per extra part, +1 s for strong mixes. */
export function fusionChannelSeconds(items: readonly ItemInstance[]): number {
  const c = FUSION_CONFIG.channelSeconds;
  const extra = Math.max(0, items.length - FUSION_CONFIG.minParts);
  const strong = powerScore(items) >= c.highPower ? c.highPowerBonus : 0;
  return c.base + extra * c.perExtraPart + strong;
}

// ------------------------------------------------------------- the rolls ---

/** Output tier weights for a power score: blends the low-power and high-power rows. */
export function tierWeightsFor(power: number): number[] {
  const { lowPower, highPower } = FUSION_CONFIG.tierWeights;
  const p = clamp01(power);
  return lowPower.map((low, i) => low + ((highPower[i] ?? low) - low) * p);
}

/** Jackpot chance: 0.5% at power 0 up to 5% at power 1, plus a bonus for each golden cable. */
export function jackpotChance(power: number, items: readonly ItemInstance[] = []): number {
  const j = FUSION_CONFIG.jackpot;
  let chance = j.minChance + (j.maxChance - j.minChance) * clamp01(power) ** j.curve;
  for (const item of items) chance += FUSION_CONFIG.special[item.defId]?.jackpotBonus ?? 0;
  return Math.min(1, chance);
}

/**
 * Category weights (spec 8.2 step 3): near-equal base weights, plus a small
 * "flavour" pull from the part tags (optic parts lean a bit toward ranged).
 * With `bias` = 0 the tags are ignored completely.
 */
export function categoryWeights(
  items: readonly ItemInstance[],
  bias = FUSION_CONFIG.flavorBias,
): Record<FusedCategory, number> {
  const tags: string[] = [];
  for (const item of items) {
    const def = getItemDef(item.defId);
    if (def?.kind === 'part') tags.push(...def.tags);
  }
  const weights = {} as Record<FusedCategory, number>;
  for (const category of FUSED_CATEGORIES) {
    const c = FUSION_CONFIG.categories[category];
    const matches = tags.filter((t) => c.tags.includes(t)).length;
    weights[category] = c.weight * (1 + bias * matches);
  }
  return weights;
}

/** The fused item bases of one category. */
export function basesIn(category: FusedCategory): FusedDef[] {
  return FUSED_BASES.filter((b) => b.category === category);
}

function pickWeightedIndex(rng: Rng, weights: readonly number[]): number {
  const map: Record<string, number> = {};
  weights.forEach((w, i) => (map[String(i)] = w));
  return Number(weightedPick(rng, map) ?? 0);
}

/**
 * One stat value (spec 8.2 step 5): a roll inside the base's range, ±spread,
 * then scaled by tier and power. "Better" means bigger damage but SMALLER
 * heat/cooldown, and a smaller penalty for negative stats like speed.
 * A range like [45, 45] is a fixed value (the Golden Kazan's 45 s).
 */
function rollStat(
  id: string,
  range: readonly [number, number],
  tier: Tier,
  power: number,
  jackpot: boolean,
  rng: Rng,
): number {
  const [lo, hi] = range;
  if (lo === hi) return lo;
  const info = statInfo(id);
  const spread = 1 + (rng.next() * 2 - 1) * FUSION_CONFIG.statSpread;
  let value = (lo + (hi - lo) * rng.next()) * spread;
  const [pf0, pf1] = FUSION_CONFIG.powerFactor;
  const improve = (jackpot ? 1 : rarityOf(tier).statMultiplier) * (pf0 + (pf1 - pf0) * power);
  if ((info.better === 'higher') === value >= 0) value *= improve;
  else value /= improve;
  return roundTo(value, info.decimals);
}

/** Lowest and highest value `rollStat` can produce for a stat (used by the bounds test). */
export function baseStatBounds(def: FusedDef, id: string): [number, number] {
  const range = def.stats[id];
  if (!range) return [0, 0];
  const [lo, hi] = range;
  if (lo === hi) return [lo, hi];
  const s = FUSION_CONFIG.statSpread;
  const [pf0, pf1] = FUSION_CONFIG.powerFactor;
  const mults = def.jackpot ? [1] : [1, 2, 3, 4, 5].map((t) => rarityOf(t).statMultiplier);
  const candidates: number[] = [];
  for (const v of [lo * (1 - s), lo * (1 + s), hi * (1 - s), hi * (1 + s)]) {
    for (const m of mults) {
      for (const pf of [pf0, pf1]) candidates.push(v * m * pf, v / (m * pf));
    }
  }
  return [Math.min(...candidates) - 0.05, Math.max(...candidates) + 0.05];
}

/**
 * True if an affix would do something on an item with these stats: it changes
 * a stat the item has (or its weight), or has a special effect, or is pure
 * flavour (no mods at all, like RGB-Lit). "-30% heat" on a baton without heat
 * would be a lie in the tooltip, so such affixes are skipped.
 */
function affixFits(affix: AffixDef, statIds: readonly string[]): boolean {
  const mods = Object.keys(affix.mods);
  if (mods.length === 0 || affix.effect) return true;
  return mods.some((m) => m === 'weight' || statIds.includes(m));
}

function rollAffixes(
  category: FusedCategory,
  tier: Tier,
  cursedMultiplier: number,
  statIds: readonly string[],
  rng: Rng,
): string[] {
  const countWeights = FUSION_CONFIG.affixCount[String(tier)] ?? [100];
  const count = pickWeightedIndex(rng, countWeights);
  const chosen: string[] = [];
  for (let i = 0; i < count; i++) {
    const options: Record<string, number> = {};
    for (const a of AFFIXES) {
      if (chosen.includes(a.id) || a.minTier > tier) continue;
      if (!a.categories.includes('any') && !a.categories.includes(category)) continue;
      if (!affixFits(a, statIds)) continue;
      // Only one prefix and one suffix make it into the name, but more can be rolled.
      options[a.id] = a.weight * (a.kind === 'cursed' ? cursedMultiplier : 1);
    }
    const id = weightedPick(rng, options);
    if (!id) break;
    chosen.push(id);
  }
  return chosen;
}

/** Final stats and weight: the base stats with every affix's percent changes applied. */
export function applyAffixes(
  baseStats: Readonly<Record<string, number>>,
  baseWeight: number,
  affixes: readonly string[],
): { stats: Record<string, number>; weight: number } {
  const stats: Record<string, number> = { ...baseStats };
  let weight = baseWeight;
  for (const id of affixes) {
    const affix = AFFIX_BY_ID.get(id);
    if (!affix) continue;
    for (const [stat, pct] of Object.entries(affix.mods)) {
      if (stat === 'weight') {
        weight *= 1 + pct / 100;
        continue;
      }
      const value = stats[stat];
      if (value === undefined) continue; // an affix only changes stats the item has
      stats[stat] = roundTo(value * (1 + pct / 100), statInfo(stat).decimals);
    }
  }
  return { stats, weight: Math.max(0.05, roundTo(weight, 2)) };
}

/** "[Prefix] [Brand] [Base] [Suffix]" (spec 8.2 step 7). Jackpots keep their legendary name. */
export function fusedName(def: FusedDef, brand: string, affixes: readonly string[]): string {
  if (def.jackpot) return def.name;
  const list = affixes.map((id) => AFFIX_BY_ID.get(id)).filter((a): a is AffixDef => !!a);
  const prefix = list.find((a) => a.position === 'prefix');
  const suffix = list.find((a) => a.position === 'suffix');
  return [prefix?.name, brand, def.name, suffix?.name].filter(Boolean).join(' ');
}

function serialNumber(rng: Rng): string {
  const hex = () =>
    Math.floor(rng.next() * 0x10000)
      .toString(16)
      .toUpperCase()
      .padStart(4, '0');
  return `OC-${hex()}-${hex()}`;
}

function pickBrand(items: readonly ItemInstance[], rng: Rng): string {
  if (items.some((i) => i.defId === 'cursed_usb')) return 'Unknown Origin';
  const brands = BRANDS.filter((b) => b.name !== 'Unknown Origin');
  return rng.pick(brands).name;
}

/**
 * THE FUSION (spec 8.2). Steps, in order:
 *  1. power score from the inputs,
 *  2. jackpot? (rare, more likely with strong parts and golden cables),
 *  3. otherwise: output tier (weighted by power), category (near-equal,
 *     small tag bias), then a random base from that category,
 *  4. stats scaled by tier and power with random spread,
 *  5. 0-3 affixes depending on tier,
 *  6. name, serial number and the list of parts that went in.
 * The RNG is consumed in a fixed order, so the same seed + the same parts
 * always give the same item.
 */
export function fuse(parts: readonly ItemInstance[], rng: Rng, uid = 'fused'): FuseResult {
  const error = validateFusionInput(parts);
  if (error) return { ok: false, error };

  const power = powerScore(parts);
  const isJackpot = rng.chance(jackpotChance(power, parts));
  let def: FusedDef;
  let tier: Tier;
  if (isJackpot) {
    def = rng.pick(JACKPOTS);
    tier = 5;
  } else {
    tier = (pickWeightedIndex(rng, tierWeightsFor(power)) + 1) as Tier;
    const category = weightedPick(rng, categoryWeights(parts)) as FusedCategory;
    def = rng.pick(basesIn(category));
  }
  return { ok: true, item: buildFused(def, tier, power, parts, rng, uid) };
}

/** Rolls stats, affixes, brand and serial for a chosen base and tier. */
function buildFused(
  def: FusedDef,
  tier: Tier,
  power: number,
  parts: readonly ItemInstance[],
  rng: Rng,
  uid: string,
): ItemInstance {
  const baseStats: Record<string, number> = {};
  for (const [id, range] of Object.entries(def.stats)) {
    baseStats[id] = rollStat(id, range, tier, power, def.jackpot, rng);
  }
  let cursedMultiplier = 1;
  for (const p of parts) {
    cursedMultiplier *= FUSION_CONFIG.special[p.defId]?.cursedWeightMultiplier ?? 1;
  }
  const affixes =
    def.category === 'junk'
      ? []
      : rollAffixes(def.category, tier, cursedMultiplier, Object.keys(baseStats), rng);
  const { stats, weight } = applyAffixes(baseStats, def.weight, affixes);
  const brand = pickBrand(parts, rng);
  const produces = def.produces && def.produces.length > 0 ? rng.pick(def.produces) : undefined;
  const fused: FusedData = {
    name: fusedName(def, brand, affixes),
    category: def.category,
    ...(def.slot ? { slot: def.slot } : {}),
    brand,
    baseStats,
    stats,
    affixes,
    serial: serialNumber(rng),
    power: roundTo(power, 2),
    parts: parts.map((p): FusedPart => ({ defId: p.defId, tier: p.tier, quality: p.quality ?? 0 })),
    jackpot: def.jackpot,
    weight,
    ...(produces ? { produces } : {}),
  };
  return { uid, defId: def.id, tier, count: 1, fused };
}

/**
 * TEST CHEAT ONLY (/give beam_rifle 4): makes a fused item of a chosen base
 * and tier, as if two random parts of that tier had been fused. Real players
 * can only get fused items from fuse(), at a workbench.
 */
export function forgeFused(defId: string, tier: Tier, rng: Rng, uid: string): FuseResult {
  const def = getItemDef(defId);
  if (def?.kind !== 'fused') return { ok: false, error: `"${defId}" is not a fused item.` };
  const pool = PARTS.filter((p) => p.lootable && p.tierMin <= tier && tier <= p.tierMax);
  if (pool.length === 0) return { ok: false, error: `No parts exist at tier ${tier}.` };
  const parts = [0, 1].map((i) => makePart(rng.pick(pool), tier, rng, `forge${i}`));
  const t = def.jackpot ? 5 : tier;
  return { ok: true, item: buildFused(def, t, powerScore(parts), parts, rng, uid) };
}

// ------------------------------------------------- other item actions ---

export type ItemsResult = { ok: true; items: ItemInstance[] } | { ok: false; error: string };

/**
 * Disassemble (spec 8.5): a fused item breaks into 1-2 of the parts that went
 * into it, with lower quality. Junk boosters that went in don't come back.
 */
export function disassemble(item: ItemInstance, rng: Rng, newUid: () => string): ItemsResult {
  if (!item.fused) return { ok: false, error: 'Only fused items can be taken apart.' };
  const d = FUSION_CONFIG.disassemble;
  const real = item.fused.parts.filter((p) => getItemDef(p.defId)?.kind === 'part');
  const pool = [...real];
  const count = Math.min(rng.int(d.minParts, d.maxParts), Math.max(1, pool.length));
  const out: ItemInstance[] = [];
  for (let i = 0; i < count; i++) {
    let source: FusedPart;
    if (pool.length > 0) {
      source = pool.splice(rng.int(0, pool.length - 1), 1)[0]!;
    } else {
      // Only junk went in: you get one random Refurbished part.
      const lootable = PARTS.filter((p) => p.lootable && p.tierMin === 1);
      source = { defId: rng.pick(lootable).id, tier: 1, quality: 50 };
    }
    const def = getItemDef(source.defId) as PartDef;
    const [q0, q1] = d.qualityFactor;
    const quality = Math.floor(source.quality * (q0 + (q1 - q0) * rng.next()));
    const brands = BRANDS.filter((b) => b.categories.includes(def.category));
    out.push({
      uid: newUid(),
      defId: def.id,
      tier: source.tier,
      count: 1,
      quality,
      brand: brands.length > 0 ? rng.pick(brands).name : 'Generic',
      stats: partStats(def, source.tier, quality),
    });
  }
  return { ok: true, items: out };
}

/**
 * Re-roll affixes (spec 8.5): costs one part; the item keeps its base,
 * tier, base stats, brand and serial, and gets a fresh set of affixes.
 */
export function rerollAffixes(item: ItemInstance, part: ItemInstance, rng: Rng): FuseResult {
  if (!item.fused) return { ok: false, error: 'Only fused items have affixes.' };
  if (item.fused.category === 'junk') return { ok: false, error: 'Junk has no affixes to reroll.' };
  const partDef = getItemDef(part.defId);
  if (partDef?.kind !== 'part' || !partDef.lootable || part.count !== 1) {
    return { ok: false, error: 'Rerolling costs one part.' };
  }
  const def = getItemDef(item.defId);
  if (def?.kind !== 'fused') return { ok: false, error: 'Unknown item.' };
  const cursed = FUSION_CONFIG.special[part.defId]?.cursedWeightMultiplier ?? 1;
  const affixes = rollAffixes(
    def.category,
    item.tier,
    cursed,
    Object.keys(item.fused.baseStats),
    rng,
  );
  const { stats, weight } = applyAffixes(item.fused.baseStats, def.weight, affixes);
  return {
    ok: true,
    item: {
      ...item,
      fused: {
        ...item.fused,
        affixes,
        stats,
        weight,
        name: fusedName(def, item.fused.brand, affixes),
      },
    },
  };
}

// -------------------------------------------------------------- helpers ---

/** Every base and jackpot, for the collection log. */
export function collectionEntries(): readonly FusedDef[] {
  return [...FUSED_BASES, ...JACKPOTS];
}

/**
 * Without these a weapon would quietly fall back to default numbers. The usual
 * mistake: "range" on a melee weapon, where the length is called "reach".
 */
export function missingWeaponStats(
  id: string,
  category: string,
  stats: Readonly<Record<string, unknown>>,
): string[] {
  if (category !== 'ranged' && category !== 'melee') return [];
  const needed = ['damage', 'rate', category === 'melee' ? 'reach' : 'range'];
  return needed
    .filter((stat) => !(stat in stats))
    .map((stat) => `${id}: a ${category} weapon needs the stat "${stat}"`);
}

/**
 * Checks the fusion data like validateItemData() checks the loot data: the
 * minimum counts from the spec, known stats and categories, valid ranges.
 */
export function validateFusionData(): string[] {
  const problems: string[] = [];
  if (FUSED_BASES.length < 40) problems.push(`need 40+ item bases, have ${FUSED_BASES.length}`);
  if (AFFIXES.length < 25) problems.push(`need 25+ affixes, have ${AFFIXES.length}`);
  if (JACKPOTS.length < 12) problems.push(`need 12+ jackpots, have ${JACKPOTS.length}`);
  const foods = new Set(CONSUMABLES.map((c) => c.id));
  for (const category of FUSED_CATEGORIES) {
    if (!FUSION_CONFIG.categories[category]) problems.push(`category ${category} has no weight`);
    if (basesIn(category).length === 0) problems.push(`category ${category} has no bases`);
  }
  for (const def of [...FUSED_BASES, ...JACKPOTS]) {
    if (!(FUSED_CATEGORIES as readonly string[]).includes(def.category)) {
      problems.push(`${def.id}: unknown category ${def.category}`);
    }
    if (def.category === 'armor' && !def.slot) problems.push(`${def.id}: armor needs a slot`);
    for (const [id, [lo, hi]] of Object.entries(def.stats)) {
      if (!FUSION_CONFIG.stats[id]) problems.push(`${def.id}: unknown stat ${id}`);
      if (!(lo <= hi)) problems.push(`${def.id}: stat ${id} range ${lo}..${hi} is backwards`);
    }
    for (const food of def.produces ?? []) {
      if (!foods.has(food)) problems.push(`${def.id}: produces unknown food ${food}`);
    }
    if (def.produces && !def.stats.produceEvery) problems.push(`${def.id}: needs produceEvery`);
    problems.push(...missingWeaponStats(def.id, def.category, def.stats));
  }
  const seen = new Set<string>();
  for (const a of AFFIXES) {
    if (seen.has(a.id)) problems.push(`duplicate affix ${a.id}`);
    seen.add(a.id);
    for (const stat of Object.keys(a.mods)) {
      if (stat !== 'weight' && !FUSION_CONFIG.stats[stat]) {
        problems.push(`affix ${a.id}: unknown stat ${stat}`);
      }
    }
    for (const c of a.categories) {
      if (c !== 'any' && !(FUSED_CATEGORIES as readonly string[]).includes(c)) {
        problems.push(`affix ${a.id}: unknown category ${c}`);
      }
    }
  }
  for (const tier of ['1', '2', '3', '4', '5']) {
    const row = FUSION_CONFIG.affixCount[tier];
    if (!row || row.reduce((s, w) => s + w, 0) <= 0) problems.push(`affixCount ${tier} is empty`);
  }
  return problems;
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function roundTo(value: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
}
