import combatJson from '../data/combat.json';
import type { MallLayout } from '../mallgen/types';
import type { Box } from '../physics/geometry';
import { rayBox } from '../physics/raycast';
import type { Rng } from '../rng';
import { getAffix } from './fusion';
import { allItemDefs as allDefs, getItemDef, type FusedDef, type ItemInstance } from './items';
import { MOVEMENT } from './movement';

/**
 * COMBAT RULES (Phase 5), as pure functions shared by server and client.
 *
 * The server uses them to decide what really happens (damage, heat, who got
 * hit). The client uses the SAME functions only to draw things: the heat bar,
 * "Overheated!", the armor number in the tooltip. A cheater who edits these
 * in their browser changes their own screen and nothing else.
 *
 * The data lives in combat.json: fusion decides an item's NUMBERS (damage,
 * rate, heat...), combat.json decides its BEHAVIOUR (hitscan or projectile,
 * what a hit does, what a gadget does). docs/COMBAT.md explains every rule.
 */

// ------------------------------------------------------------ the data ---

export type OnHit =
  | { readonly type: 'slow'; readonly amount: number; readonly seconds: number }
  | { readonly type: 'emp'; readonly seconds: number }
  | {
      readonly type: 'burn';
      readonly dps: number;
      readonly seconds: number;
      readonly slow?: number;
    };

export interface ProjectileSpec {
  /** How the client draws it. */
  readonly shape: 'orb' | 'drone' | 'disk' | 'arrow' | 'samsa';
  /** m/s when it leaves you. */
  readonly speed: number;
  /** Downward pull in m/s² (0 = flies straight). */
  readonly gravity: number;
  /** Seconds before it disappears (or goes off, for grenades). */
  readonly lifetime: number;
  /** Turn rate toward the nearest enemy, radians per second (drones). */
  readonly homing?: number;
  /** Explodes on impact, hurting everyone within the weapon's radius. */
  readonly explode?: boolean;
}

export type WeaponMode = 'hitscan' | 'pellets' | 'projectile' | 'melee' | 'charge';

export interface WeaponBehavior {
  readonly mode: WeaponMode;
  readonly color: string;
  readonly sound: string;
  /** Random aim wobble, radians (half-angle). */
  readonly spread?: number;
  /** Shotgun: this many hitscan pellets share the damage. */
  readonly pellets?: number;
  /** Twin beams: each beam deals damage / beams. */
  readonly beams?: number;
  /** Goes through every player on the line until it hits a wall. */
  readonly pierce?: boolean;
  /** Charge weapons: seconds to full power, and the power of an instant tap. */
  readonly chargeSeconds?: number;
  readonly minCharge?: number;
  readonly projectile?: ProjectileSpec;
  readonly onHit?: OnHit;
}

export type GadgetAction =
  | 'throw'
  | 'scan'
  | 'decoy'
  | 'turret'
  | 'blink'
  | 'vacuum'
  | 'heal'
  | 'speed'
  | 'portal'
  | 'lob'
  | 'rewind';

export interface GadgetBehavior {
  readonly action: GadgetAction;
  readonly color: string;
  readonly projectile?: ProjectileSpec;
  /** Grenades that leave a lasting area: a slowing puddle or smoke. */
  readonly zone?: {
    readonly kind: 'leak' | 'smoke';
    readonly slow?: number;
    readonly grow?: number;
  };
  /** Grenades that go off once: an EMP pulse. */
  readonly burst?: { readonly kind: 'emp'; readonly freezeHud?: boolean };
  readonly hp?: number;
  readonly range?: number;
  readonly count?: number;
  readonly speed?: number;
  readonly healSeconds?: number;
}

export interface BackBehavior {
  /** Hold Space in the air to fly (pack) or glide (wings). */
  readonly hover?: boolean;
  /** Punches the nearest enemy by itself (the Spare Arm). */
  readonly autoAttack?: boolean;
  readonly reach?: number;
}

export interface CombatRules {
  readonly armorConstant: number;
  readonly maxDamageReduction: number;
  readonly heatMax: number;
  readonly heatCoolPerSecond: number;
  readonly heatCoolDelaySeconds: number;
  readonly overheatLockSeconds: number;
  readonly ventSeconds: number;
  readonly heatResistCap: number;
  readonly respawnSeconds: number;
  readonly spawnProtectionSeconds: number;
  readonly lootDropFraction: number;
  readonly lootBagLifetimeSeconds: number;
  readonly killCreditSeconds: number;
  readonly selfReviveHpFraction: number;
  readonly selfReviveProtectionSeconds: number;
  readonly aimSpreadMultiplier: number;
  readonly aimSpeedMultiplier: number;
  readonly meleeArcDegrees: number;
  readonly meleeMaxTargets: number;
  readonly playerHitPadding: number;
  readonly darkThreshold: number;
  readonly darkBonus: number;
  readonly solarEnergyPerSecond: number;
  readonly solarCooldownMin: number;
  readonly solarCooldownMax: number;
  readonly hoverTargetOffset: number;
  readonly hoverAccel: number;
  readonly decayPerMinute: number;
  readonly decayFloor: number;
  readonly restHealPerSecond: number;
  readonly restMaxSpeed: number;
  readonly chainRange: number;
  readonly chainFactor: number;
  readonly blinkChance: number;
  readonly blinkDistance: number;
  readonly refuseChance: number;
  readonly confettiChance: number;
  readonly jingleEverySeconds: number;
  readonly hudFreezeSeconds: number;
  readonly lagSeconds: number;
  readonly doubleFoodChance: number;
  readonly shuffleAmount: number;
  readonly rewindSeconds: number;
  readonly portalCooldownSeconds: number;
  readonly portalRadius: number;
  readonly maxDeployablesPerPlayer: number;
  readonly maxProjectiles: number;
}

export interface LightLevels {
  readonly atriumTop: number;
  readonly atriumBottom: number;
  readonly store: number;
  readonly concourse: number;
  readonly basement: number;
}

interface CombatData {
  readonly rules: CombatRules;
  readonly light: LightLevels;
  readonly fists: WeaponBehavior & {
    readonly name: string;
    readonly stats: Readonly<Record<string, number>>;
  };
  readonly weapons: Readonly<Record<string, WeaponBehavior>>;
  readonly gadgets: Readonly<Record<string, GadgetBehavior>>;
  readonly back: Readonly<Record<string, BackBehavior>>;
}

const DATA = combatJson as unknown as CombatData;
export const COMBAT_RULES: CombatRules = DATA.rules;
export const LIGHT_LEVELS: LightLevels = DATA.light;

// ------------------------------------------------------------- slots ---

/** Equipment slots (spec 7.4): Head, Chest, Legs, Back, Weapon 1-2, Gadget 1-2. */
export const EQUIP_SLOTS = [
  'head',
  'chest',
  'legs',
  'back',
  'weapon1',
  'weapon2',
  'gadget1',
  'gadget2',
] as const;
export type EquipSlot = (typeof EQUIP_SLOTS)[number];
export type Equipment = Partial<Record<EquipSlot, ItemInstance>>;

export const SLOT_LABELS: Readonly<Record<EquipSlot, string>> = {
  head: 'Head',
  chest: 'Chest',
  legs: 'Legs',
  back: 'Back',
  weapon1: 'Weapon 1',
  weapon2: 'Weapon 2',
  gadget1: 'Gadget 1 (G)',
  gadget2: 'Gadget 2 (T)',
};

export function isEquipSlot(value: string): value is EquipSlot {
  return (EQUIP_SLOTS as readonly string[]).includes(value);
}

/** Which slots an item may go in. Empty = it can't be equipped (parts, food, junk, makers). */
export function equipSlotsFor(item: ItemInstance): EquipSlot[] {
  const fused = item.fused;
  if (!fused) return [];
  switch (fused.category) {
    case 'ranged':
    case 'melee':
      return ['weapon1', 'weapon2'];
    case 'armor':
      return fused.slot ? [fused.slot] : [];
    case 'back':
      return ['back'];
    case 'gadget':
      return ['gadget1', 'gadget2'];
    default:
      return [];
  }
}

/** null if `item` may go in `slot`, otherwise the reason it can't (shown to the player). */
export function equipError(item: ItemInstance, slot: EquipSlot): string | null {
  const slots = equipSlotsFor(item);
  if (slots.length === 0) {
    if (!item.fused) return 'Only fused gear can be equipped. Fuse parts at a workbench (F).';
    if (item.fused.category === 'maker') return 'Makers work from your backpack; no need to equip.';
    return "Junk can't be equipped. Fuse it again: it boosts the next fusion.";
  }
  if (!slots.includes(slot)) {
    return `That goes in the ${slots.map((s) => SLOT_LABELS[s]).join(' or ')} slot.`;
  }
  return null;
}

/** The best free slot for an item (double-click to equip). Undefined = can't equip. */
export function autoSlotFor(item: ItemInstance, equipment: Equipment): EquipSlot | undefined {
  const slots = equipSlotsFor(item);
  return slots.find((s) => !equipment[s]) ?? slots[0];
}

// ----------------------------------------------------------- weapons ---

/** Everything the server needs to fire a weapon: its behaviour plus its rolled stats. */
export interface WeaponProfile extends WeaponBehavior {
  /** Item id, or "fists". */
  readonly defId: string;
  readonly name: string;
  readonly damage: number;
  /** Attacks per second. */
  readonly rate: number;
  /** Hitscan/projectile range, or melee reach (metres). */
  readonly range: number;
  readonly heat: number;
  readonly energy: number;
  readonly radius: number;
  /** The item's affix effects ("chain_hit", "delay"...). */
  readonly effects: readonly string[];
}

export const FISTS_ID = 'fists';

/** How the weapon in your hand works. No weapon = fists, so everyone can fight from the start. */
export function weaponProfile(item: ItemInstance | undefined): WeaponProfile {
  const fused = item?.fused;
  const behavior = item ? DATA.weapons[item.defId] : undefined;
  if (!item || !fused || !behavior) {
    const f = DATA.fists;
    return {
      ...f,
      defId: FISTS_ID,
      name: f.name,
      damage: f.stats.damage ?? 8,
      rate: f.stats.rate ?? 1.5,
      range: f.stats.reach ?? 1.7,
      heat: 0,
      energy: 0,
      radius: 0,
      effects: [],
    };
  }
  const s = fused.stats;
  return {
    ...behavior,
    defId: item.defId,
    name: fused.name,
    damage: s.damage ?? 0,
    rate: Math.max(0.1, s.rate ?? 1),
    range: behavior.mode === 'melee' ? (s.reach ?? 2) : (s.range ?? 30),
    heat: Math.max(0, s.heat ?? 0),
    energy: Math.max(0, s.energy ?? 0),
    radius: Math.max(0, s.radius ?? 0),
    effects: affixEffects(item),
  };
}

export function weaponBehavior(defId: string): WeaponBehavior | undefined {
  return defId === FISTS_ID ? DATA.fists : DATA.weapons[defId];
}

export function gadgetBehavior(defId: string): GadgetBehavior | undefined {
  return DATA.gadgets[defId];
}

export function backBehavior(defId: string): BackBehavior | undefined {
  return DATA.back[defId];
}

/** Seconds between attacks. Green Tea's "+40% faster cooldowns" makes it shorter. */
export function attackInterval(rate: number, cooldownBuff: number): number {
  return 1 / (Math.max(0.1, rate) * Math.max(0.2, 1 + cooldownBuff));
}

/** Gadget cooldown after a use, in seconds. */
export function gadgetCooldown(item: ItemInstance, cooldownBuff: number): number {
  const base = item.fused?.stats.cooldown ?? 20;
  return Math.max(0.5, base / Math.max(0.2, 1 + cooldownBuff));
}

/** Affix effects on an item ("solar_recharge", "chain_hit"...). */
export function affixEffects(item: ItemInstance | undefined): string[] {
  const out: string[] = [];
  for (const id of item?.fused?.affixes ?? []) {
    const effect = getAffix(id)?.effect;
    if (effect) out.push(effect);
  }
  return out;
}

export function hasEffect(item: ItemInstance | undefined, effect: string): boolean {
  return affixEffects(item).includes(effect);
}

/**
 * A solar item: made with at least one solar part (PV cell, panel, inverter...),
 * or carrying the Solar-Kissed affix, or the Helios Aegis. Spec 7.4: these
 * recharge faster in bright places and slower in the dark.
 */
export function isSolarItem(item: ItemInstance | undefined): boolean {
  const fused = item?.fused;
  if (!fused) return false;
  if (item.defId === 'helios_aegis' || hasEffect(item, 'solar_recharge')) return true;
  return fused.parts.some((p) => {
    const def = getItemDef(p.defId);
    return def?.kind === 'part' && def.tags.includes('solar');
  });
}

// -------------------------------------------------------- gear totals ---

export interface GearTotals {
  /** Sum of armor on every equipped item. */
  armor: number;
  /** Heat resistance %, capped (less weapon heat, less burn damage). */
  heatResist: number;
  /** Move speed % (negative for heavy plates). */
  speed: number;
  /** Extra max energy. */
  capacity: number;
  /** Extra backpack kg. */
  carry: number;
  /** Lift of the equipped back item (0 = can't fly). */
  thrust: number;
  /** Energy per second while hovering. */
  hoverEnergy: number;
}

/**
 * Adds up what your equipment gives you. `multiplier(item)` lets the server
 * scale an item (Planned Obsolescence wears it down); default 1.
 */
export function gearTotals(
  equipment: Equipment,
  multiplier: (item: ItemInstance) => number = () => 1,
): GearTotals {
  const totals: GearTotals = {
    armor: 0,
    heatResist: 0,
    speed: 0,
    capacity: 0,
    carry: 0,
    thrust: 0,
    hoverEnergy: 0,
  };
  for (const slot of EQUIP_SLOTS) {
    const item = equipment[slot];
    const s = item?.fused?.stats;
    if (!item || !s) continue;
    const m = multiplier(item);
    totals.armor += (s.armor ?? 0) * m;
    totals.heatResist += s.heatResist ?? 0;
    totals.speed += s.speed ?? 0;
    totals.capacity += s.capacity ?? 0;
    totals.carry += s.carry ?? 0;
    if (slot === 'back' && backBehavior(item.defId)?.hover) {
      totals.thrust = s.thrust ?? 0;
      totals.hoverEnergy = s.energy ?? 0;
    }
  }
  totals.heatResist = Math.min(COMBAT_RULES.heatResistCap, Math.max(0, totals.heatResist));
  totals.armor = Math.max(0, totals.armor);
  return totals;
}

// ------------------------------------------------------------ damage ---

/**
 * Armor formula: reduction = armor / (armor + 100), capped at 80%.
 *  armor 25 → 20% less damage, 50 → 33%, 100 → 50%, 200 → 67%.
 * Each extra point helps a bit less than the one before ("diminishing
 * returns"), so stacking armor never makes you immortal.
 */
export function damageReduction(armor: number): number {
  if (!(armor > 0)) return 0;
  const k = COMBAT_RULES.armorConstant;
  return Math.min(COMBAT_RULES.maxDamageReduction, armor / (armor + k));
}

export function damageAfterArmor(raw: number, armor: number): number {
  if (!(raw > 0)) return 0;
  return raw * (1 - damageReduction(armor));
}

/**
 * Outgoing damage before the target's armor: weapon damage × (1 + Shashlik
 * buff) × (Night Shift bonus in the dark) × wear (Planned Obsolescence).
 */
export function outgoingDamage(
  base: number,
  options: { damageBuff?: number; dark?: boolean; nightShift?: boolean; wear?: number } = {},
): number {
  let damage = base * Math.max(0, 1 + (options.damageBuff ?? 0));
  if (options.nightShift && options.dark) damage *= 1 + COMBAT_RULES.darkBonus;
  return damage * (options.wear ?? 1);
}

/** Planned Obsolescence: -1% per minute carried, never below 50%. */
export function wearMultiplier(minutesCarried: number): number {
  const r = COMBAT_RULES;
  return Math.max(r.decayFloor, 1 - r.decayPerMinute * Math.max(0, minutesCarried));
}

// -------------------------------------------------------------- heat ---

/** Heat of one weapon. Times are server ms. */
export interface WeaponHeat {
  heat: number;
  /** Locked (can't fire) until this time after overheating. */
  overheatedUntil: number;
  /** Venting (R): heat drops fast, can't fire, until this time. */
  ventingUntil: number;
  /** Last time it fired (heat only cools after a short pause). */
  lastShotAt: number;
}

export function createHeat(): WeaponHeat {
  return { heat: 0, overheatedUntil: 0, ventingUntil: 0, lastShotAt: -Infinity };
}

export function canFireHeat(h: WeaponHeat, now: number): boolean {
  return now >= h.overheatedUntil && now >= h.ventingUntil;
}

/**
 * Adds the heat of one shot. Heat resistance (thermal armor) reduces it.
 * Reaching 100 overheats the weapon: locked for 3 s, then back to 0.
 * Returns true if this shot overheated it.
 */
export function addHeat(
  h: WeaponHeat,
  amount: number,
  resistPercent: number,
  now: number,
): boolean {
  h.lastShotAt = now;
  if (!(amount > 0)) return false;
  const resist = Math.min(COMBAT_RULES.heatResistCap, Math.max(0, resistPercent)) / 100;
  h.heat += amount * (1 - resist);
  if (h.heat >= COMBAT_RULES.heatMax) {
    h.heat = COMBAT_RULES.heatMax;
    h.overheatedUntil = now + COMBAT_RULES.overheatLockSeconds * 1000;
    return true;
  }
  return false;
}

/** Cools a weapon. Called every server tick for both weapon slots. */
export function stepHeat(h: WeaponHeat, dt: number, now: number): void {
  const r = COMBAT_RULES;
  if (h.overheatedUntil > 0 && now >= h.overheatedUntil && h.heat >= r.heatMax) {
    h.heat = 0; // the lock is over: it comes back cold
    return;
  }
  if (now < h.overheatedUntil) return; // locked: stays full so the bar shows red
  if (now < h.ventingUntil) {
    const left = (h.ventingUntil - now) / 1000;
    h.heat = Math.max(0, h.heat - (h.heat / Math.max(left, dt)) * dt);
    return;
  }
  if (now - h.lastShotAt < r.heatCoolDelaySeconds * 1000) return;
  h.heat = Math.max(0, h.heat - r.heatCoolPerSecond * dt);
}

/** R: dump all heat over 1.2 s; you can't fire meanwhile. False if there is nothing to vent. */
export function startVent(h: WeaponHeat, now: number): boolean {
  if (h.heat <= 0.5 || now < h.overheatedUntil || now < h.ventingUntil) return false;
  h.ventingUntil = now + COMBAT_RULES.ventSeconds * 1000;
  return true;
}

// -------------------------------------------------------- hit tests ---

/** The box a player's body fills, a little bigger than the collision cylinder. */
export function playerHitBox(x: number, y: number, z: number, crouching: boolean): Box {
  const r = MOVEMENT.RADIUS + COMBAT_RULES.playerHitPadding;
  const h = crouching ? MOVEMENT.CROUCH_HEIGHT : MOVEMENT.STAND_HEIGHT;
  return { minX: x - r, maxX: x + r, minY: y, maxY: y + h, minZ: z - r, maxZ: z + r };
}

/** Unit vector you look along (yaw 0 = -Z, the same convention as movement). */
export function aimDirection(yaw: number, pitch: number): [number, number, number] {
  const cp = Math.cos(pitch);
  return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
}

/**
 * Tilts a direction randomly by up to `spread` radians (a cone). Used for
 * shotguns and the minigun. The RNG is the server's, so the client can't pick
 * "lucky" spread.
 */
export function spreadDirection(
  dir: readonly [number, number, number],
  spread: number,
  rng: Pick<Rng, 'next'>,
): [number, number, number] {
  if (!(spread > 0)) return [dir[0], dir[1], dir[2]];
  // Two axes perpendicular to dir.
  const [dx, dy, dz] = dir;
  const ux = Math.abs(dy) < 0.99 ? 0 : 1;
  const uy = Math.abs(dy) < 0.99 ? 1 : 0;
  let ax = uy * dz - 0 * dy;
  let ay = 0 * dx - ux * dz;
  let az = ux * dy - uy * dx;
  const al = Math.hypot(ax, ay, az) || 1;
  ax /= al;
  ay /= al;
  az /= al;
  const bx = dy * az - dz * ay;
  const by = dz * ax - dx * az;
  const bz = dx * ay - dy * ax;
  const angle = rng.next() * Math.PI * 2;
  const amount = Math.sqrt(rng.next()) * spread;
  const ca = Math.cos(angle) * amount;
  const sa = Math.sin(angle) * amount;
  const x = dx + ax * ca + bx * sa;
  const y = dy + ay * ca + by * sa;
  const z = dz + az * ca + bz * sa;
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

/** Distance along a unit ray to a player's hit box, or null if it misses (or is beyond `max`). */
export function rayHitsPlayer(
  ox: number,
  oy: number,
  oz: number,
  dir: readonly [number, number, number],
  box: Box,
  max: number,
): number | null {
  const t = rayBox(ox, oy, oz, dir[0], dir[1], dir[2], box);
  return t !== null && t <= max ? t : null;
}

/**
 * Melee: is the target in front of you and within reach? The arc is ±35°
 * around where you look (flat), and the height difference must be small.
 */
export function inMeleeArc(
  ax: number,
  ay: number,
  az: number,
  yaw: number,
  tx: number,
  ty: number,
  tz: number,
  reach: number,
): boolean {
  const dx = tx - ax;
  const dz = tz - az;
  const flat = Math.hypot(dx, dz);
  if (Math.abs(ty - ay) > 1.6) return false;
  // Reach is measured to the edge of the target's body, not its center.
  if (flat - MOVEMENT.RADIUS > reach) return false;
  if (flat < 0.4) return true; // standing inside each other: always hits
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const cos = (dx * fx + dz * fz) / flat;
  return cos >= Math.cos(((COMBAT_RULES.meleeArcDegrees / 2) * Math.PI) / 180);
}

// ------------------------------------------------------------- light ---

/**
 * How bright it is at a point (0..1): the atrium under the skylight is the
 * brightest (more so on the top floors), stores have their lights, the
 * concourse is dimmer, the basement (Phase 8) is dark.
 */
export function lightLevel(layout: MallLayout, x: number, y: number, z: number): number {
  const L = LIGHT_LEVELS;
  if (y < -1) return L.basement;
  const floor = Math.max(0, Math.floor((y + 0.5) / layout.floorHeight));
  const a = layout.atrium;
  if (x >= a.minX && x <= a.maxX && z >= a.minZ && z <= a.maxZ) {
    const t = layout.floors > 1 ? floor / (layout.floors - 1) : 1;
    return L.atriumBottom + (L.atriumTop - L.atriumBottom) * Math.min(1, t);
  }
  for (const st of layout.stores) {
    if (st.floor === floor && x >= st.minX && x <= st.maxX && z >= st.minZ && z <= st.maxZ) {
      return L.store;
    }
  }
  return L.concourse;
}

/** Solar items: cooldowns tick at 0.6x in the dark, up to 1.4x in full light. */
export function solarCooldownRate(light: number): number {
  const r = COMBAT_RULES;
  return r.solarCooldownMin + (r.solarCooldownMax - r.solarCooldownMin) * clamp01(light);
}

/** Extra energy per second from solar items, scaled by light. */
export function solarEnergyRegen(solarItems: number, light: number): number {
  return COMBAT_RULES.solarEnergyPerSecond * solarItems * clamp01(light);
}

// ------------------------------------------------------------- death ---

/** Spec 12: you drop ~30% of your backpack parts, rounded up. 0 parts = 0. */
export function lootDropCount(partCount: number): number {
  if (partCount <= 0) return 0;
  return Math.min(partCount, Math.ceil(partCount * COMBAT_RULES.lootDropFraction));
}

/**
 * Picks which parts go into the loot bag: a random `lootDropCount` of the
 * PARTS. Food, unequipped fused items and equipped gear are kept.
 */
export function chooseLootDrop(items: readonly ItemInstance[], rng: Pick<Rng, 'next'>): string[] {
  const parts = items.filter((i) => getItemDef(i.defId)?.kind === 'part').map((i) => i.uid);
  const count = lootDropCount(parts.length);
  // Partial Fisher-Yates shuffle: an unbiased random pick of `count` uids.
  for (let i = 0; i < count; i++) {
    const j = i + Math.floor(rng.next() * (parts.length - i));
    [parts[i], parts[j]] = [parts[j]!, parts[i]!];
  }
  return parts.slice(0, count);
}

/** Validates combat.json against the item data. Empty list = all good. */
export function validateCombatData(): string[] {
  const problems: string[] = [];
  for (const [id, behavior] of Object.entries(DATA.weapons)) {
    const def = getItemDef(id);
    if (def?.kind !== 'fused') problems.push(`weapons.${id}: not a fused item`);
    if (behavior.mode === 'projectile' && !behavior.projectile)
      problems.push(`weapons.${id}: projectile mode needs "projectile"`);
  }
  for (const [id, behavior] of Object.entries(DATA.gadgets)) {
    const def = getItemDef(id);
    if (def?.kind !== 'fused' || def.category !== 'gadget')
      problems.push(`gadgets.${id}: not a fused gadget`);
    if ((behavior.action === 'throw' || behavior.action === 'lob') && !behavior.projectile)
      problems.push(`gadgets.${id}: ${behavior.action} needs "projectile"`);
  }
  for (const id of Object.keys(DATA.back)) {
    const def = getItemDef(id);
    if (def?.kind !== 'fused' || def.category !== 'back')
      problems.push(`back.${id}: not a fused back item`);
  }
  // Every weapon, gadget and back item fusion can make must have a behaviour.
  for (const def of allFusedDefs()) {
    if ((def.category === 'ranged' || def.category === 'melee') && !DATA.weapons[def.id])
      problems.push(`${def.id}: weapon without a behaviour in combat.json`);
    if (def.category === 'gadget' && !DATA.gadgets[def.id])
      problems.push(`${def.id}: gadget without a behaviour in combat.json`);
    if (def.category === 'back' && !DATA.back[def.id])
      problems.push(`${def.id}: back item without a behaviour in combat.json`);
  }
  return problems;
}

function allFusedDefs(): FusedDef[] {
  const out: FusedDef[] = [];
  for (const def of allDefs()) if (def.kind === 'fused') out.push(def);
  return out;
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}
