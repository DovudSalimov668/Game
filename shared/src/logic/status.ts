import { PLAYER_MAX_HP } from '../constants';
import type { BuffStat, ConsumableDef, EffectDef } from './items';

/**
 * Health, energy, buffs and eating (Phase 3).
 *
 * All times are SERVER times in milliseconds. The server sends `endsAt`
 * values to the client, which shows "12 s left" by comparing with its synced
 * copy of the server clock (client/src/net/clock.ts). Sending end times
 * instead of "seconds left" means the client never has to be told the timer
 * went down by one.
 */

export const ENERGY_MAX = 100;
export const ENERGY_START = 50;
/** Energy per second without buffs. Energy is used by gadgets/weapons from Phase 5. */
export const ENERGY_REGEN_PER_S = 1;
/** You can hold at most this many self-revives (Golden Chocolate Milk). */
export const MAX_REVIVE_CHARGES = 1;

export interface ActiveBuff {
  /** Item that gave it ("kompot"): the HUD shows that item's icon. */
  source: string;
  stat: BuffStat;
  amount: number;
  endsAt: number;
  /** Debuffs (slow, burn, EMP: Phase 5-6) are removed by Green Tea. */
  negative: boolean;
}

export interface HealOverTime {
  source: string;
  perSecond: number;
  /** HP still to give. */
  remaining: number;
}

export interface MaxHpBonus {
  source: string;
  amount: number;
  endsAt: number;
}

export interface UseAction {
  /** The stack being eaten from. */
  uid: string;
  defId: string;
  startedAt: number;
  endsAt: number;
}

export interface PlayerStatus {
  /** A float internally (heal-over-time adds fractions); shown rounded. */
  hp: number;
  energy: number;
  buffs: ActiveBuff[];
  hots: HealOverTime[];
  maxHpBonuses: MaxHpBonus[];
  using: UseAction | null;
  reviveCharges: number;
  /** Phase 5: extra max energy from gear (Battery Backpack...). Set by the server. */
  maxEnergyBonus: number;
  /** Phase 5: Ayran asked to clear weapon heat; the server does it and resets this. */
  clearHeat: boolean;
}

export function createStatus(): PlayerStatus {
  return {
    hp: PLAYER_MAX_HP,
    energy: ENERGY_START,
    buffs: [],
    hots: [],
    maxHpBonuses: [],
    using: null,
    reviveCharges: 0,
    maxEnergyBonus: 0,
    clearHeat: false,
  };
}

export function maxEnergyOf(status: PlayerStatus): number {
  return ENERGY_MAX + Math.max(0, status.maxEnergyBonus);
}

export function maxHpOf(status: PlayerStatus): number {
  let bonus = 0;
  for (const b of status.maxHpBonuses) bonus += b.amount;
  return PLAYER_MAX_HP + bonus;
}

/** Sum of all active buffs of one kind (two different sources stack). */
export function buffTotal(status: PlayerStatus, stat: BuffStat): number {
  let total = 0;
  for (const b of status.buffs) if (b.stat === stat) total += b.amount;
  return total;
}

/** Movement speed multiplier: buffs, times the slow while eating. */
export function speedMultiplier(status: PlayerStatus, useSlow: number): number {
  const eating = status.using ? useSlow : 1;
  return Math.max(0.1, (1 + buffTotal(status, 'speed')) * eating);
}

export function staminaRegenMultiplier(status: PlayerStatus): number {
  return Math.max(0, 1 + buffTotal(status, 'staminaRegen'));
}

function addBuff(status: PlayerStatus, buff: ActiveBuff): void {
  // The same item again refreshes its buff instead of stacking it:
  // three kompots in a row = 30% faster for longer, not 90% faster.
  const existing = status.buffs.find((b) => b.source === buff.source && b.stat === buff.stat);
  if (existing) {
    existing.amount = buff.amount;
    existing.endsAt = Math.max(existing.endsAt, buff.endsAt);
  } else {
    status.buffs.push(buff);
  }
}

/** Applies one food's effects, in the order listed in consumables.json. */
export function applyEffects(status: PlayerStatus, def: ConsumableDef, now: number): void {
  for (const effect of def.effects) applyEffect(status, def.id, effect, now);
  status.hp = Math.min(status.hp, maxHpOf(status));
}

function applyEffect(status: PlayerStatus, source: string, effect: EffectDef, now: number): void {
  switch (effect.type) {
    case 'heal':
      if (effect.duration && effect.duration > 0) {
        status.hots.push({
          source,
          perSecond: effect.amount / effect.duration,
          remaining: effect.amount,
        });
      } else {
        status.hp = Math.min(maxHpOf(status), status.hp + effect.amount);
      }
      return;
    case 'fullHeal':
      status.hp = maxHpOf(status);
      return;
    case 'maxHp': {
      const existing = status.maxHpBonuses.find((b) => b.source === source);
      const endsAt = now + effect.duration * 1000;
      if (existing) existing.endsAt = Math.max(existing.endsAt, endsAt);
      else status.maxHpBonuses.push({ source, amount: effect.amount, endsAt });
      return;
    }
    case 'buff':
      addBuff(status, {
        source,
        stat: effect.stat,
        amount: effect.amount,
        endsAt: now + effect.duration * 1000,
        negative: false,
      });
      return;
    case 'cleanse':
      status.buffs = status.buffs.filter((b) => !b.negative);
      return;
    case 'clearHeat':
      // Weapon heat lives on the server's weapon state; it clears it next tick.
      status.clearHeat = true;
      return;
    case 'energy':
      status.energy = Math.min(maxEnergyOf(status), status.energy + effect.amount);
      return;
    case 'reviveCharge':
      status.reviveCharges = Math.min(MAX_REVIVE_CHARGES, status.reviveCharges + 1);
      return;
  }
}

/**
 * Advances timers by `dt` seconds: heal-over-time, energy regen, buffs and
 * max-HP bonuses running out. Called every server tick.
 */
export function stepStatus(status: PlayerStatus, dt: number, now: number): void {
  for (const hot of status.hots) {
    const amount = Math.min(hot.remaining, hot.perSecond * dt);
    hot.remaining -= amount;
    status.hp += amount;
  }
  status.hots = status.hots.filter((h) => h.remaining > 1e-6);
  status.buffs = status.buffs.filter((b) => b.endsAt > now);
  status.maxHpBonuses = status.maxHpBonuses.filter((b) => b.endsAt > now);
  // Burning (Thermal Throttle Hammer): damage over time. Armor doesn't stop
  // fire, but heat resistance does (the server folds that into the amount).
  const burn = buffTotal(status, 'burn');
  if (burn > 0) status.hp = Math.max(0, status.hp - burn * dt);
  status.hp = Math.min(status.hp, maxHpOf(status));
  const regen = ENERGY_REGEN_PER_S + buffTotal(status, 'energyRegen');
  status.energy = Math.min(maxEnergyOf(status), status.energy + regen * dt);
}

/**
 * Phase 5: a debuff from a weapon or gadget (slow, burn, EMP, blue screen).
 * The same source refreshes instead of stacking, like food buffs.
 */
export function addDebuff(
  status: PlayerStatus,
  source: string,
  stat: BuffStat,
  amount: number,
  seconds: number,
  now: number,
): void {
  addBuff(status, { source, stat, amount, endsAt: now + seconds * 1000, negative: true });
}

/** True while an EMP is active: no gadgets, no energy weapons, no hover pack. */
export function isEmpd(status: PlayerStatus): boolean {
  return buffTotal(status, 'emp') > 0;
}

/**
 * Takes damage, reduced by damage resistance (Plov). Taking damage interrupts
 * eating: you lose the time, but keep the food. Returns the damage dealt.
 */
export function applyDamage(status: PlayerStatus, amount: number): number {
  if (!(amount > 0)) return 0;
  const resist = Math.min(0.9, Math.max(0, buffTotal(status, 'damageResist')));
  const dealt = amount * (1 - resist);
  status.hp = Math.max(0, status.hp - dealt);
  status.using = null;
  return dealt;
}

/** Starts eating/drinking. Starting a new item cancels the current one. */
export function startUse(status: PlayerStatus, uid: string, def: ConsumableDef, now: number): void {
  status.using = { uid, defId: def.id, startedAt: now, endsAt: now + def.useTime * 1000 };
}

const BUFF_LABELS: Record<BuffStat, (amount: number) => string> = {
  speed: (a) => `${signedPercent(a)} speed`,
  damageResist: (a) => `${signedPercent(-a)} damage taken`,
  staminaRegen: (a) => `${signedPercent(a)} stamina regen`,
  damage: (a) => `${signedPercent(a)} damage`,
  cooldown: (a) => `${signedPercent(a)} faster cooldowns`,
  energyRegen: (a) => `${a >= 0 ? '+' : ''}${a} energy/s`,
  emp: () => 'EMP: gadgets offline',
  hudFreeze: () => 'Blue screen!',
  burn: (a) => `Burning ${Math.round(a * 10) / 10} HP/s`,
};

function signedPercent(fraction: number): string {
  const percent = Math.round(fraction * 100);
  return `${percent >= 0 ? '+' : ''}${percent}%`;
}

export function describeBuff(stat: BuffStat, amount: number): string {
  return BUFF_LABELS[stat](amount);
}

/** Human text for one effect, for tooltips: "Heals 40 HP over 4 s". */
export function describeEffect(effect: EffectDef): string {
  switch (effect.type) {
    case 'heal':
      return effect.duration
        ? `Heals ${effect.amount} HP over ${effect.duration} s`
        : `Heals ${effect.amount} HP`;
    case 'fullHeal':
      return 'Full heal';
    case 'maxHp':
      return `+${effect.amount} max HP for ${effect.duration} s`;
    case 'buff':
      return `${describeBuff(effect.stat, effect.amount)} for ${effect.duration} s`;
    case 'cleanse':
      return 'Removes slow, burn and EMP';
    case 'clearHeat':
      return 'Clears all weapon heat';
    case 'energy':
      return `+${effect.amount} energy`;
    case 'reviveCharge':
      return 'One self-revive charge';
  }
}
