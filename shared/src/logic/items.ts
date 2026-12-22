import brandsJson from '../data/brands.json';
import consumablesJson from '../data/consumables.json';
import fusionTablesJson from '../data/fusionTables.json';
import jackpotsJson from '../data/jackpots.json';
import lootTablesJson from '../data/lootTables.json';
import partsJson from '../data/parts.json';
import rarityJson from '../data/rarity.json';
import { LOOT_BAG_ID } from '../constants';
import type { LootZoneId } from '../mallgen/types';
import type { Rng } from '../rng';

/**
 * Item definitions and item "rolls" (Phase 3).
 *
 * Two words to keep apart:
 *  - a DEFINITION (`PartDef`, `ConsumableDef`) is the template in the JSON
 *    files: "a GPU weighs 1.2 kg and has these base stats".
 *  - an INSTANCE (`ItemInstance`) is one actual item in the game: "this
 *    Overclocked Corecraft GPU, quality 73". Instances are plain JSON so they
 *    can be sent over the network as they are.
 *
 * Everything here is pure: give it the same RNG and you get the same items.
 * Only the server rolls items; clients just display what they are sent, so a
 * cheater can't invent a Quantum GPU by editing their browser.
 */

export const STAT_IDS = ['power', 'heat', 'efficiency', 'capacity', 'conductivity'] as const;
export type StatId = (typeof STAT_IDS)[number];
export type ItemStats = Partial<Record<StatId, number>>;

export type Tier = 1 | 2 | 3 | 4 | 5;
export const TIERS: readonly Tier[] = [1, 2, 3, 4, 5];

export interface ItemModel {
  /** Which procedural model the client builds (client/src/render/itemModels.ts). */
  readonly shape: string;
  readonly color: string;
  readonly accent: string;
  /** Scale factor, default 1. */
  readonly size?: number;
}

export interface PartDef {
  readonly kind: 'part';
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly tags: readonly string[];
  /** Kilograms. */
  readonly weight: number;
  readonly tierMin: Tier;
  readonly tierMax: Tier;
  /** Stats of an Overclocked (tier 3), quality-50 copy. Negative heat = cooling. */
  readonly stats: ItemStats;
  readonly model: ItemModel;
  readonly flavor: string;
  /** False for story items that never lie on a shelf (the keycard). */
  readonly lootable: boolean;
}

export type BuffStat =
  | 'damageResist'
  | 'staminaRegen'
  | 'damage'
  | 'speed'
  | 'cooldown'
  | 'energyRegen'
  /** Phase 5 debuffs from weapons and gadgets (Green Tea removes them). */
  | 'emp'
  | 'hudFreeze'
  | 'burn';

export type EffectDef =
  /** `duration` missing = instant; otherwise healed evenly over that many seconds. */
  | { readonly type: 'heal'; readonly amount: number; readonly duration?: number }
  | { readonly type: 'fullHeal' }
  | { readonly type: 'maxHp'; readonly amount: number; readonly duration: number }
  | {
      readonly type: 'buff';
      readonly stat: BuffStat;
      readonly amount: number;
      readonly duration: number;
    }
  | { readonly type: 'cleanse' }
  | { readonly type: 'clearHeat' }
  | { readonly type: 'energy'; readonly amount: number }
  | { readonly type: 'reviveCharge' };

export interface ConsumableDef {
  readonly kind: 'consumable';
  readonly id: string;
  readonly name: string;
  readonly tier: Tier;
  readonly weight: number;
  /** How many fit in one inventory stack. */
  readonly maxStack: number;
  /** Seconds to eat/drink. The effects happen when it's finished. */
  readonly useTime: number;
  /** Movement speed multiplier while eating (plov: 0.45 = very slow). */
  readonly useSlow: number;
  readonly effects: readonly EffectDef[];
  readonly model: ItemModel;
  readonly flavor: string;
}

/** What a fused item is (spec 8.2 step 3). */
export const FUSED_CATEGORIES = [
  'ranged',
  'melee',
  'armor',
  'back',
  'gadget',
  'maker',
  'junk',
] as const;
export type FusedCategory = (typeof FUSED_CATEGORIES)[number];
export type ArmorSlot = 'head' | 'chest' | 'legs';

/**
 * Phase 4: an item BASE that fusion can produce ("Beam Rifle", "Samovar"), or
 * one of the legendary jackpots. Like parts, this is a template: the actual
 * fused item (name, stats, affixes, serial) is an ItemInstance with `fused`.
 */
export interface FusedDef {
  readonly kind: 'fused';
  readonly id: string;
  readonly name: string;
  readonly category: FusedCategory;
  readonly slot?: ArmorSlot;
  /** Kilograms (affixes like Featherweight change the real item's weight). */
  readonly weight: number;
  /** [min, max] per stat. Bases: values at tier 3. Jackpots: final values. */
  readonly stats: Readonly<Record<string, readonly [number, number]>>;
  readonly model: ItemModel;
  readonly flavor: string;
  /** Makers: the food it can make (one is picked at fusion time). */
  readonly produces?: readonly string[];
  /** Junk: how much power it adds when fused again as a "booster" part (0..1). */
  readonly boosterPower?: number;
  readonly jackpot: boolean;
  /** Jackpots: the hand-designed special mechanic, in words. */
  readonly special?: string;
}

export type ItemDef = PartDef | ConsumableDef | FusedDef;

export interface RarityTier {
  readonly tier: Tier;
  readonly name: string;
  readonly color: string;
  readonly dropWeight: number;
  readonly statMultiplier: number;
  readonly respawnMultiplier: number;
}

export interface Brand {
  readonly name: string;
  readonly categories: readonly string[];
}

interface ZoneTable {
  readonly foodChance: number;
  /** Phase 8: chance (0..1) that a rarity roll here gets a second try. */
  readonly luck?: number;
  /** Phase 8: nothing below this rarity (the Server Room). */
  readonly minTier?: Tier;
  readonly parts: Readonly<Record<string, number>>;
  readonly food: Readonly<Record<string, number>>;
}

export interface LootConfig {
  /** Share of loot spots that hold an item when the match starts. */
  readonly fillRatio: number;
  readonly partRespawnSeconds: number;
  readonly foodRespawnSeconds: number;
  readonly droppedItemLifetimeSeconds: number;
  readonly special: { readonly chance: number; readonly items: Readonly<Record<string, number>> };
  readonly golden: {
    readonly chance: number;
    readonly item: string;
    readonly respawnSeconds: number;
  };
  readonly zones: Readonly<Record<LootZoneId, ZoneTable>>;
}

/**
 * One real item. `uid` is issued by the server and unique within a match:
 * the client only ever refers to items by uid ("use item i4f"), never by
 * describing them, so it can't lie about what it owns.
 */
export interface ItemInstance {
  uid: string;
  defId: string;
  tier: Tier;
  /** Stack size. Always 1 for parts. */
  count: number;
  /** Parts only: 0-100, random per drop. */
  quality?: number;
  /** Parts only: fictional manufacturer. */
  brand?: string;
  /** Parts only: final stats after tier and quality. */
  stats?: ItemStats;
  /** Fused items only (Phase 4): everything fusion rolled. */
  fused?: FusedData;
}

/** One input of a fusion, kept on the result for the tooltip and for disassembly. */
export interface FusedPart {
  defId: string;
  tier: Tier;
  quality: number;
}

export interface FusedData {
  /** Full generated name: "Overvolted Voltrix Beam Rifle of Thermal Throttling". */
  name: string;
  category: FusedCategory;
  slot?: ArmorSlot;
  brand: string;
  /** Stats before affixes (rerolling affixes starts again from these). */
  baseStats: Record<string, number>;
  /** Final stats, affixes included. */
  stats: Record<string, number>;
  /** Affix ids in the order they were rolled. */
  affixes: string[];
  /** e.g. "OC-7F3A-29C1". */
  serial: string;
  /** Power score of the inputs, 0..1. */
  power: number;
  parts: FusedPart[];
  jackpot: boolean;
  /** Real weight in kg (affixes can change it). */
  weight: number;
  /** Makers and the Golden Kazan: the food id it makes. */
  produces?: string;
}

// ------------------------------------------------------------ the data ---

type RawPart = Omit<PartDef, 'kind' | 'lootable' | 'tierMin' | 'tierMax'> & {
  tierMin: number;
  tierMax: number;
  lootable?: boolean;
};

export const PARTS: readonly PartDef[] = (partsJson as unknown as RawPart[]).map((p) => ({
  ...p,
  kind: 'part',
  tierMin: p.tierMin as Tier,
  tierMax: p.tierMax as Tier,
  lootable: p.lootable ?? true,
}));

export const CONSUMABLES: readonly ConsumableDef[] = (
  consumablesJson as unknown as Omit<ConsumableDef, 'kind'>[]
).map((c) => ({ ...c, kind: 'consumable' }));

type RawFused = Omit<FusedDef, 'kind' | 'jackpot' | 'stats'> & {
  stats: Record<string, number[]>;
};
const toFused = (raw: RawFused, jackpot: boolean): FusedDef => ({
  ...raw,
  kind: 'fused',
  jackpot,
  stats: Object.fromEntries(
    Object.entries(raw.stats).map(([k, v]) => [k, [v[0] ?? 0, v[1] ?? v[0] ?? 0] as const]),
  ),
});

/** The 44 item bases fusion can make. */
export const FUSED_BASES: readonly FusedDef[] = (
  fusionTablesJson.bases as unknown as RawFused[]
).map((b) => toFused(b, false));

/** The 12 legendary jackpots. */
export const JACKPOTS: readonly FusedDef[] = (jackpotsJson.jackpots as unknown as RawFused[]).map(
  (j) => toFused(j, true),
);

export const RARITY: readonly RarityTier[] = rarityJson.tiers as RarityTier[];
export const BRANDS: readonly Brand[] = brandsJson;
export const LOOT_CONFIG = lootTablesJson as unknown as LootConfig;

const DEFS = new Map<string, ItemDef>();
for (const def of [...PARTS, ...CONSUMABLES, ...FUSED_BASES, ...JACKPOTS]) DEFS.set(def.id, def);

export function getItemDef(defId: string): ItemDef | undefined {
  return DEFS.get(defId);
}

export function allItemDefs(): IterableIterator<ItemDef> {
  return DEFS.values();
}

export function rarityOf(tier: number): RarityTier {
  return RARITY[Math.min(5, Math.max(1, Math.round(tier))) - 1]!;
}

export function isTier(value: number): value is Tier {
  return Number.isInteger(value) && value >= 1 && value <= 5;
}

// ------------------------------------------------------------ rolling ---

/** Picks a key from `{ key: weight }`. Undefined if every weight is 0. */
export function weightedPick(
  rng: Rng,
  weights: Readonly<Record<string, number>>,
): string | undefined {
  let total = 0;
  for (const w of Object.values(weights)) total += Math.max(0, w);
  if (total <= 0) return undefined;
  let roll = rng.next() * total;
  let last: string | undefined;
  for (const [key, w] of Object.entries(weights)) {
    if (w <= 0) continue;
    last = key;
    roll -= w;
    if (roll < 0) return key;
  }
  return last;
}

/**
 * Rarity roll with the drop weights from rarity.json (50/30/14/5/1).
 * `luck` (0..1, Phase 8) is the chance to roll twice and keep the better one.
 */
export function rollTier(rng: Rng, luck = 0): Tier {
  const weights: Record<string, number> = {};
  for (const r of RARITY) weights[String(r.tier)] = r.dropWeight;
  const roll = () => Number(weightedPick(rng, weights) ?? 1) as Tier;
  const first = roll();
  // No luck = no extra random numbers, so older seeds keep their loot.
  if (luck > 0 && rng.chance(luck)) return Math.max(first, roll()) as Tier;
  return first;
}

export function clampTier(def: PartDef, tier: number): Tier {
  return Math.min(def.tierMax, Math.max(def.tierMin, Math.round(tier))) as Tier;
}

/**
 * Final stats of a part: base × tier multiplier × quality factor.
 * Quality 0 gives 75% of the tier's value, quality 100 gives 125%.
 */
export function partStats(def: PartDef, tier: Tier, quality: number): ItemStats {
  const factor = rarityOf(tier).statMultiplier * (0.75 + (0.5 * quality) / 100);
  const stats: ItemStats = {};
  for (const id of STAT_IDS) {
    const base = def.stats[id];
    if (base === undefined) continue;
    stats[id] = Math.round(base * factor * 10) / 10;
  }
  return stats;
}

export function makePart(def: PartDef, tier: number, rng: Rng, uid: string): ItemInstance {
  const t = clampTier(def, tier);
  const brands = BRANDS.filter((b) => b.categories.includes(def.category));
  const quality = rng.int(0, 100);
  return {
    uid,
    defId: def.id,
    tier: t,
    count: 1,
    quality,
    brand: brands.length > 0 ? rng.pick(brands).name : 'Generic',
    stats: partStats(def, t, quality),
  };
}

export function makeConsumable(def: ConsumableDef, uid: string, count = 1): ItemInstance {
  return { uid, defId: def.id, tier: def.tier, count: Math.max(1, Math.min(def.maxStack, count)) };
}

/** Makes any item by id (used by /give and tests). Undefined for unknown ids. */
export function makeItem(
  defId: string,
  rng: Rng,
  uid: string,
  tier?: number,
): ItemInstance | undefined {
  const def = DEFS.get(defId);
  if (!def || def.kind === 'fused') return undefined; // fused items only come out of fuse()
  if (def.kind === 'consumable') return makeConsumable(def, uid);
  return makePart(def, tier ?? rollTier(rng), rng, uid);
}

/**
 * Rolls what appears on a loot spot in `zone`:
 *  1. a tiny chance of Golden Chocolate Milk (anywhere),
 *  2. a small chance of a special part (golden cable, cursed USB),
 *  3. food with the zone's `foodChance`,
 *  4. otherwise a part: roll the rarity FIRST, then pick among the zone's
 *     parts that exist at that rarity. That's what keeps the Quantum Chip
 *     (tier 5 only) as rare as every other Quantum drop.
 * Phase 8: some zones have better luck (the warehouse) or a minimum rarity
 * (the Server Room), and `luck` helps whoever is in last place a little.
 */
export function rollLoot(zone: LootZoneId, rng: Rng, uid: string, luck = 0): ItemInstance {
  const config = LOOT_CONFIG;
  const golden = DEFS.get(config.golden.item);
  if (golden?.kind === 'consumable' && rng.chance(config.golden.chance)) {
    return makeConsumable(golden, uid);
  }
  if (rng.chance(config.special.chance)) {
    const id = weightedPick(rng, config.special.items);
    const def = id ? DEFS.get(id) : undefined;
    if (def?.kind === 'part') return makePart(def, rollTier(rng), rng, uid);
  }
  const table = config.zones[zone];
  const hasParts = Object.keys(table.parts).length > 0;
  if (!hasParts || rng.chance(table.foodChance)) {
    const id = weightedPick(rng, table.food);
    const def = id ? DEFS.get(id) : undefined;
    if (def?.kind === 'consumable') return makeConsumable(def, uid);
  }
  const rolled = rollTier(rng, Math.min(1, luck + (table.luck ?? 0)));
  const tier = Math.max(rolled, table.minTier ?? 1);
  const atTier: Record<string, number> = {};
  for (const [id, weight] of Object.entries(table.parts)) {
    const def = DEFS.get(id);
    if (def?.kind === 'part' && def.tierMin <= tier && tier <= def.tierMax) atTier[id] = weight;
  }
  const id = weightedPick(rng, atTier) ?? weightedPick(rng, table.parts);
  const def = id ? DEFS.get(id) : undefined;
  if (def?.kind === 'part') return makePart(def, tier, rng, uid);
  // Only reachable with broken data (validateItemData() reports it): fall back to bread.
  return makeConsumable(DEFS.get('non') as ConsumableDef, uid);
}

/** Seconds until a spot that held `item` gets a new item. Rarer = slower. */
export function respawnSecondsFor(item: ItemInstance): number {
  const def = DEFS.get(item.defId);
  if (item.defId === LOOT_CONFIG.golden.item) return LOOT_CONFIG.golden.respawnSeconds;
  if (def?.kind === 'consumable') return LOOT_CONFIG.foodRespawnSeconds;
  return LOOT_CONFIG.partRespawnSeconds * rarityOf(item.tier).respawnMultiplier;
}

// ------------------------------------------------------------ helpers ---

/** "Overclocked GPU" for parts, "Samsa" for food. */
export function itemDisplayName(item: Pick<ItemInstance, 'defId' | 'tier' | 'fused'>): string {
  if (item.fused) return item.fused.name;
  if (item.defId === LOOT_BAG_ID) return 'Loot bag';
  const def = DEFS.get(item.defId);
  if (!def) return 'Unknown item';
  if (def.kind === 'consumable') return def.name;
  return withRarity(item.tier, def.name);
}

/** "Prototype GPU", but "Quantum Chip" and not "Quantum Quantum Chip". */
export function withRarity(tier: number, name: string): string {
  const rarity = rarityOf(tier).name;
  return name.startsWith(`${rarity} `) ? name : `${rarity} ${name}`;
}

/** Total weight of an item stack in kg. */
export function itemWeight(item: Pick<ItemInstance, 'defId' | 'count' | 'fused'>): number {
  if (item.fused) return item.fused.weight * item.count;
  const def = DEFS.get(item.defId);
  return def ? def.weight * item.count : 0;
}

/**
 * Checks the JSON data for mistakes (unknown ids in loot tables, bad tiers,
 * duplicate ids...). Returns a list of problems; empty = all good. Runs in the
 * tests and when the server starts, so a typo in a JSON file is caught at once.
 */
export function validateItemData(): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const def of [...PARTS, ...CONSUMABLES, ...FUSED_BASES, ...JACKPOTS]) {
    if (seen.has(def.id)) problems.push(`duplicate item id "${def.id}"`);
    seen.add(def.id);
    if (!(def.weight > 0)) problems.push(`${def.id}: weight must be > 0`);
    if (!def.model?.shape) problems.push(`${def.id}: missing model shape`);
    if (def.kind === 'part') {
      if (!isTier(def.tierMin) || !isTier(def.tierMax) || def.tierMin > def.tierMax) {
        problems.push(`${def.id}: bad tier range ${def.tierMin}-${def.tierMax}`);
      }
      for (const key of Object.keys(def.stats)) {
        if (!(STAT_IDS as readonly string[]).includes(key))
          problems.push(`${def.id}: unknown stat ${key}`);
      }
      if (!BRANDS.some((b) => b.categories.includes(def.category))) {
        problems.push(`${def.id}: no brand makes category "${def.category}"`);
      }
    } else if (def.kind === 'consumable') {
      if (!isTier(def.tier)) problems.push(`${def.id}: bad tier ${def.tier}`);
      if (!(def.maxStack >= 1)) problems.push(`${def.id}: maxStack must be >= 1`);
      if (!(def.useTime > 0)) problems.push(`${def.id}: useTime must be > 0`);
      if (def.effects.length === 0) problems.push(`${def.id}: has no effects`);
    }
  }
  const config = LOOT_CONFIG;
  const checkRefs = (
    where: string,
    table: Readonly<Record<string, number>>,
    kind: ItemDef['kind'],
  ) => {
    for (const [id, weight] of Object.entries(table)) {
      const def = DEFS.get(id);
      if (!def) problems.push(`${where}: unknown item "${id}"`);
      else if (def.kind !== kind) problems.push(`${where}: "${id}" is not a ${kind}`);
      else if (def.kind === 'part' && !def.lootable)
        problems.push(`${where}: "${id}" is not lootable`);
      if (!(weight > 0)) problems.push(`${where}: weight of "${id}" must be > 0`);
    }
  };
  for (const [zone, table] of Object.entries(config.zones)) {
    checkRefs(`zone ${zone} parts`, table.parts, 'part');
    checkRefs(`zone ${zone} food`, table.food, 'consumable');
    if (Object.keys(table.parts).length === 0 && Object.keys(table.food).length === 0) {
      problems.push(`zone ${zone} has no loot`);
    }
  }
  checkRefs('special', config.special.items, 'part');
  if (DEFS.get(config.golden.item)?.kind !== 'consumable') problems.push('golden item is not food');
  if (RARITY.length !== 5 || RARITY.some((r, i) => r.tier !== i + 1)) {
    problems.push('rarity.json must list tiers 1-5 in order');
  }
  return problems;
}
