import { describe, expect, it } from 'vitest';
import { PLAYER_MAX_HP } from '../constants';
import { getItemDef, type ConsumableDef } from './items';
import {
  applyDamage,
  applyEffects,
  buffTotal,
  createStatus,
  ENERGY_MAX,
  ENERGY_START,
  maxHpOf,
  speedMultiplier,
  staminaRegenMultiplier,
  startUse,
  stepStatus,
} from './status';

const food = (id: string) => getItemDef(id) as ConsumableDef;

/** Runs the status for `seconds` in 30 Hz ticks starting at `start` ms. Returns the end time. */
function run(status: ReturnType<typeof createStatus>, start: number, seconds: number): number {
  let now = start;
  const dt = 1 / 30;
  for (let i = 0; i < Math.round(seconds * 30); i++) {
    now += dt * 1000;
    stepStatus(status, dt, now);
  }
  return now;
}

describe('consumables', () => {
  it('chocolate milk heals 40 HP over 4 seconds, not instantly', () => {
    const s = createStatus();
    s.hp = 30;
    applyEffects(s, food('chocolate_milk'), 0);
    expect(s.hp).toBe(30);
    run(s, 0, 2);
    expect(s.hp).toBeCloseTo(50, 0);
    run(s, 2000, 3);
    expect(s.hp).toBeCloseTo(70, 5);
  });

  it('never heals above max HP', () => {
    const s = createStatus();
    s.hp = 95;
    applyEffects(s, food('samsa'), 0);
    expect(s.hp).toBe(PLAYER_MAX_HP);
  });

  it('protein bar raises max HP by 25 for 90 s and heals 20', () => {
    const s = createStatus();
    applyEffects(s, food('protein_bar'), 0);
    expect(maxHpOf(s)).toBe(125);
    expect(s.hp).toBe(120);
    run(s, 0, 91);
    expect(maxHpOf(s)).toBe(100);
    expect(s.hp).toBe(100);
  });

  it('kompot gives +30% speed for 20 s, and a second kompot refreshes instead of stacking', () => {
    const s = createStatus();
    applyEffects(s, food('kompot'), 0);
    applyEffects(s, food('kompot'), 5000);
    expect(speedMultiplier(s, 1)).toBeCloseTo(1.3, 5);
    const end = run(s, 5000, 19);
    expect(speedMultiplier(s, 1)).toBeCloseTo(1.3, 5);
    run(s, end, 2);
    expect(speedMultiplier(s, 1)).toBe(1);
  });

  it('plov heals 80 and gives 15% damage resistance', () => {
    const s = createStatus();
    s.hp = 10;
    applyEffects(s, food('plov'), 0);
    expect(s.hp).toBe(90);
    applyDamage(s, 40);
    expect(s.hp).toBeCloseTo(56, 5);
  });

  it('lagman boosts stamina regen by 20%', () => {
    const s = createStatus();
    applyEffects(s, food('lagman'), 0);
    expect(staminaRegenMultiplier(s)).toBeCloseTo(1.2, 5);
  });

  it('shashlik gives +15% damage, green tea removes debuffs and speeds cooldowns', () => {
    const s = createStatus();
    applyEffects(s, food('shashlik'), 0);
    expect(buffTotal(s, 'damage')).toBeCloseTo(0.15, 5);
    s.buffs.push({ source: 'emp', stat: 'speed', amount: -0.5, endsAt: 99_000, negative: true });
    applyEffects(s, food('green_tea'), 0);
    expect(s.buffs.some((b) => b.negative)).toBe(false);
    expect(buffTotal(s, 'cooldown')).toBeCloseTo(0.4, 5);
    expect(buffTotal(s, 'damage')).toBeCloseTo(0.15, 5);
  });

  it('halva refills 50 energy, navvot boosts energy regen', () => {
    const s = createStatus();
    applyEffects(s, food('halva'), 0);
    expect(s.energy).toBe(Math.min(ENERGY_MAX, ENERGY_START + 50));
    const t = createStatus();
    t.energy = 0;
    applyEffects(t, food('navvot'), 0);
    run(t, 0, 10);
    expect(t.energy).toBeCloseTo(40, 0); // (1 base + 3 navvot) × 10 s
  });

  it('golden chocolate milk: full heal, regeneration and one revive charge (max 1)', () => {
    const s = createStatus();
    s.hp = 5;
    applyEffects(s, food('golden_chocolate_milk'), 0);
    expect(s.hp).toBe(100);
    expect(s.hots).toHaveLength(1);
    expect(s.reviveCharges).toBe(1);
    applyEffects(s, food('golden_chocolate_milk'), 0);
    expect(s.reviveCharges).toBe(1);
  });

  it('eating slows you down and damage interrupts it', () => {
    const s = createStatus();
    startUse(s, 'u1', food('plov'), 0);
    expect(speedMultiplier(s, food('plov').useSlow)).toBeCloseTo(0.45, 5);
    applyDamage(s, 5);
    expect(s.using).toBeNull();
    expect(speedMultiplier(s, food('plov').useSlow)).toBe(1);
  });

  it('ignores zero, negative and NaN damage', () => {
    const s = createStatus();
    for (const amount of [0, -10, Number.NaN]) expect(applyDamage(s, amount)).toBe(0);
    expect(s.hp).toBe(100);
  });
});
