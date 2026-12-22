import { describe, expect, it } from 'vitest';
import { generateMall } from '../mallgen/generateMall';
import { CollisionWorld } from '../physics/collisionWorld';
import { createRng } from '../rng';
import {
  addHeat,
  aimDirection,
  attackInterval,
  canFireHeat,
  chooseLootDrop,
  COMBAT_RULES,
  createHeat,
  damageAfterArmor,
  damageReduction,
  equipError,
  equipSlotsFor,
  gearTotals,
  inMeleeArc,
  isSolarItem,
  LIGHT_LEVELS,
  lightLevel,
  lootDropCount,
  outgoingDamage,
  playerHitBox,
  rayHitsPlayer,
  solarCooldownRate,
  spreadDirection,
  startVent,
  stepHeat,
  validateCombatData,
  wearMultiplier,
  weaponProfile,
  type Equipment,
} from './combat';
import { forgeFused } from './fusion';
import {
  FUSED_BASES,
  JACKPOTS,
  makeConsumable,
  makePart,
  PARTS,
  type ConsumableDef,
  type ItemInstance,
  type PartDef,
} from './items';
import { createMoveState, BUTTON, stepMovement, MOVEMENT } from './movement';

const rng = createRng('combat-tests');
let n = 0;
function forge(defId: string, tier: 1 | 2 | 3 | 4 | 5 = 3): ItemInstance {
  const result = forgeFused(defId, tier, rng, `f${n++}`);
  if (!result.ok) throw new Error(result.error);
  return result.item;
}
const part = (id: string, tier = 3) =>
  makePart(PARTS.find((p) => p.id === id) as PartDef, tier, rng, `p${n++}`);

describe('combat.json', () => {
  it('has a behaviour for every weapon, gadget and back item fusion can make', () => {
    expect(validateCombatData()).toEqual([]);
  });
});

describe('equipment slots', () => {
  it('sends each category to the right slots', () => {
    expect(equipSlotsFor(forge('beam_rifle'))).toEqual(['weapon1', 'weapon2']);
    expect(equipSlotsFor(forge('keyboard_mace'))).toEqual(['weapon1', 'weapon2']);
    expect(equipSlotsFor(forge('pc_case_helmet'))).toEqual(['head']);
    expect(equipSlotsFor(forge('motherboard_plate'))).toEqual(['chest']);
    expect(equipSlotsFor(forge('copper_coil_greaves'))).toEqual(['legs']);
    expect(equipSlotsFor(forge('solar_wings'))).toEqual(['back']);
    expect(equipSlotsFor(forge('smoke_bomb'))).toEqual(['gadget1', 'gadget2']);
    expect(equipSlotsFor(forge('samovar'))).toEqual([]);
    expect(equipSlotsFor(forge('dead_pixel'))).toEqual([]);
    expect(equipSlotsFor(part('gpu'))).toEqual([]);
  });

  it('explains why something does not fit', () => {
    expect(equipError(forge('pc_case_helmet'), 'chest')).toMatch(/Head/);
    expect(equipError(part('gpu'), 'weapon1')).toMatch(/Only fused gear/);
    expect(equipError(forge('samovar'), 'back')).toMatch(/Makers/);
    expect(equipError(forge('e_waste_blob'), 'weapon1')).toMatch(/Junk/);
    expect(equipError(forge('railgun'), 'weapon2')).toBeNull();
    const food = makeConsumable({ id: 'samsa' } as ConsumableDef, 'x');
    expect(equipSlotsFor(food)).toEqual([]);
  });
});

describe('weapons', () => {
  it('uses fists when nothing is equipped', () => {
    const fists = weaponProfile(undefined);
    expect(fists.defId).toBe('fists');
    expect(fists.mode).toBe('melee');
    expect(fists.damage).toBeGreaterThan(0);
    expect(fists.heat).toBe(0);
  });

  it('reads the rolled stats of a fused weapon', () => {
    const rifle = forge('beam_rifle', 4);
    const profile = weaponProfile(rifle);
    expect(profile.mode).toBe('hitscan');
    expect(profile.damage).toBe(rifle.fused!.stats.damage);
    expect(profile.range).toBe(rifle.fused!.stats.range);
    const hammer = weaponProfile(forge('heatsink_hammer'));
    expect(hammer.mode).toBe('melee');
    expect(hammer.range).toBeGreaterThan(2); // reach
    expect(weaponProfile(forge('antenna_bow')).projectile?.gravity).toBeGreaterThan(0);
  });

  it('higher-tier weapons hit harder on average', () => {
    const avg = (tier: 1 | 5) => {
      let total = 0;
      for (let i = 0; i < 200; i++) total += weaponProfile(forge('laser_pistol', tier)).damage;
      return total / 200;
    };
    expect(avg(5)).toBeGreaterThan(avg(1) * 1.8);
  });

  it('Green Tea shortens the time between attacks', () => {
    expect(attackInterval(4, 0)).toBeCloseTo(0.25, 5);
    expect(attackInterval(4, 0.4)).toBeCloseTo(0.25 / 1.4, 5);
  });
});

describe('damage formula', () => {
  it('armor gives diminishing returns and is capped', () => {
    expect(damageReduction(0)).toBe(0);
    expect(damageReduction(25)).toBeCloseTo(0.2, 5);
    expect(damageReduction(100)).toBeCloseTo(0.5, 5);
    expect(damageReduction(100000)).toBe(COMBAT_RULES.maxDamageReduction);
    expect(damageAfterArmor(50, 100)).toBeCloseTo(25, 5);
    expect(damageAfterArmor(-5, 0)).toBe(0);
  });

  it('applies damage buffs, the dark bonus and wear', () => {
    expect(outgoingDamage(20)).toBe(20);
    expect(outgoingDamage(20, { damageBuff: 0.15 })).toBeCloseTo(23, 5);
    expect(outgoingDamage(20, { nightShift: true, dark: true })).toBeCloseTo(23, 5);
    expect(outgoingDamage(20, { nightShift: true, dark: false })).toBe(20);
    expect(outgoingDamage(20, { wear: 0.9 })).toBeCloseTo(18, 5);
  });

  it('Planned Obsolescence wears down 1% a minute, never below half', () => {
    expect(wearMultiplier(0)).toBe(1);
    expect(wearMultiplier(10)).toBeCloseTo(0.9, 5);
    expect(wearMultiplier(500)).toBe(COMBAT_RULES.decayFloor);
  });

  it('adds up armor, speed, carry and lift from gear', () => {
    const helmet = forge('pc_case_helmet');
    const plate = forge('motherboard_plate');
    const pack = forge('fan_jet_hover_pack');
    const equipment: Equipment = { head: helmet, chest: plate, back: pack };
    const totals = gearTotals(equipment);
    expect(totals.armor).toBeCloseTo(helmet.fused!.stats.armor! + plate.fused!.stats.armor!, 5);
    expect(totals.speed).toBeLessThan(0); // heavy plate
    expect(totals.thrust).toBe(pack.fused!.stats.thrust);
    expect(totals.hoverEnergy).toBe(pack.fused!.stats.energy);
    expect(gearTotals({ back: forge('case_frame_rucksack') }).carry).toBeGreaterThan(0);
    expect(gearTotals({}).armor).toBe(0);
  });
});

describe('heat', () => {
  it('overheats at 100, locks, then comes back cold', () => {
    const h = createHeat();
    let now = 0;
    for (let i = 0; i < 9; i++) expect(addHeat(h, 10, 0, (now += 10))).toBe(false);
    expect(addHeat(h, 10, 0, (now += 10))).toBe(true);
    expect(canFireHeat(h, now + 100)).toBe(false);
    stepHeat(h, 1 / 30, now + 1000);
    expect(h.heat).toBe(100); // still locked
    stepHeat(h, 1 / 30, now + COMBAT_RULES.overheatLockSeconds * 1000 + 1);
    expect(h.heat).toBe(0);
    expect(canFireHeat(h, now + COMBAT_RULES.overheatLockSeconds * 1000 + 1)).toBe(true);
  });

  it('heat resistance means less heat per shot', () => {
    const a = createHeat();
    const b = createHeat();
    addHeat(a, 20, 0, 0);
    addHeat(b, 20, 50, 0);
    expect(b.heat).toBeCloseTo(a.heat / 2, 5);
    const c = createHeat();
    addHeat(c, 20, 1000, 0); // capped at 60%
    expect(c.heat).toBeCloseTo(8, 5);
  });

  it('cools down after a short pause, and venting dumps it', () => {
    const h = createHeat();
    addHeat(h, 50, 0, 0);
    stepHeat(h, 0.1, 100); // too soon after the shot
    expect(h.heat).toBe(50);
    stepHeat(h, 1, 2000);
    expect(h.heat).toBeCloseTo(50 - COMBAT_RULES.heatCoolPerSecond, 5);
    expect(startVent(h, 2000)).toBe(true);
    expect(canFireHeat(h, 2100)).toBe(false);
    for (let t = 2000; t <= 2000 + COMBAT_RULES.ventSeconds * 1000; t += 33) stepHeat(h, 0.033, t);
    expect(h.heat).toBeLessThan(1);
    expect(startVent(createHeat(), 0)).toBe(false); // nothing to vent
  });
});

describe('hit tests', () => {
  it('a ray from the front hits the player box, a ray beside it misses', () => {
    const box = playerHitBox(0, 0, -10, false);
    const dir = aimDirection(0, 0); // looking along -Z
    expect(rayHitsPlayer(0, 1.5, 0, dir, box, 50)).toBeCloseTo(-box.maxZ, 5);
    expect(rayHitsPlayer(3, 1.5, 0, dir, box, 50)).toBeNull();
    expect(rayHitsPlayer(0, 1.5, 0, dir, box, 5)).toBeNull(); // out of range
    // Crouching makes you a smaller target: a ray at head height misses.
    expect(rayHitsPlayer(0, 1.6, 0, dir, playerHitBox(0, 0, -10, true), 50)).toBeNull();
  });

  it('spread stays inside the cone and is repeatable with the same seed', () => {
    const dir = aimDirection(0.3, 0.1);
    const a = spreadDirection(dir, 0.1, createRng(7));
    const b = spreadDirection(dir, 0.1, createRng(7));
    expect(a).toEqual(b);
    for (let i = 0; i < 200; i++) {
      const d = spreadDirection(dir, 0.1, rng);
      const dot = d[0] * dir[0] + d[1] * dir[1] + d[2] * dir[2];
      expect(Math.acos(Math.min(1, dot))).toBeLessThanOrEqual(0.1 + 1e-9);
      expect(Math.hypot(...d)).toBeCloseTo(1, 9);
    }
  });

  it('melee hits in front within reach, not behind', () => {
    expect(inMeleeArc(0, 0, 0, 0, 0, 0, -1.5, 1.7)).toBe(true);
    expect(inMeleeArc(0, 0, 0, 0, 0, 0, 1.5, 1.7)).toBe(false); // behind
    expect(inMeleeArc(0, 0, 0, 0, 0, 0, -3, 1.7)).toBe(false); // too far
    expect(inMeleeArc(0, 0, 0, 0, 1.5, 0, -0.3, 1.7)).toBe(false); // far to the side
    expect(inMeleeArc(0, 0, 0, 0, 0, 3, -1, 1.7)).toBe(false); // a floor above
  });
});

describe('death and loot bags', () => {
  it('drops 30% of the parts, rounded up', () => {
    expect(lootDropCount(0)).toBe(0);
    expect(lootDropCount(1)).toBe(1);
    expect(lootDropCount(3)).toBe(1);
    expect(lootDropCount(4)).toBe(2);
    expect(lootDropCount(10)).toBe(3);
    expect(lootDropCount(11)).toBe(4);
  });

  it('only parts go in the bag, never food or fused items', () => {
    const items: ItemInstance[] = [
      ...[0, 1, 2, 3, 4, 5, 6].map(() => part('gpu')),
      makeConsumable({ id: 'samsa', tier: 1, maxStack: 5 } as ConsumableDef, 'food'),
      forge('beam_rifle'),
    ];
    const chosen = chooseLootDrop(items, createRng(3));
    expect(chosen).toHaveLength(3);
    expect(new Set(chosen).size).toBe(3);
    for (const uid of chosen) expect(uid.startsWith('p')).toBe(true);
  });
});

describe('light and solar', () => {
  const layout = generateMall('light-test');
  const a = layout.atrium;
  const cx = (a.minX + a.maxX) / 2;
  const cz = (a.minZ + a.maxZ) / 2;

  it('the atrium is brightest, stores are lit, the concourse is dim', () => {
    const top = lightLevel(layout, cx, (layout.floors - 1) * layout.floorHeight, cz);
    const bottom = lightLevel(layout, cx, 0, cz);
    expect(top).toBe(LIGHT_LEVELS.atriumTop);
    expect(bottom).toBe(LIGHT_LEVELS.atriumBottom);
    const store = layout.stores[0]!;
    expect(
      lightLevel(
        layout,
        (store.minX + store.maxX) / 2,
        store.floor * layout.floorHeight,
        (store.minZ + store.maxZ) / 2,
      ),
    ).toBe(LIGHT_LEVELS.store);
    expect(lightLevel(layout, a.maxX + 1, 0, 0)).toBe(LIGHT_LEVELS.concourse);
    expect(lightLevel(layout, cx, -5, cz)).toBe(LIGHT_LEVELS.basement);
  });

  it('solar items recharge faster in the light', () => {
    expect(solarCooldownRate(1)).toBeGreaterThan(solarCooldownRate(0.15));
    expect(solarCooldownRate(0)).toBe(COMBAT_RULES.solarCooldownMin);
  });

  it('knows which items are solar', () => {
    const solar = PARTS.find((p) => p.tags.includes('solar'))!;
    const solarFused = forgeFused('beam_rifle', 3, rng, 'x');
    expect(solarFused.ok).toBe(true);
    if (!solarFused.ok) return;
    solarFused.item.fused!.parts = [{ defId: solar.id, tier: 3, quality: 50 }];
    solarFused.item.fused!.affixes = [];
    expect(isSolarItem(solarFused.item)).toBe(true);
    solarFused.item.fused!.parts = [{ defId: 'cpu', tier: 3, quality: 50 }];
    expect(isSolarItem(solarFused.item)).toBe(false);
    solarFused.item.fused!.affixes = ['solar_kissed'];
    expect(isSolarItem(solarFused.item)).toBe(true);
    expect(isSolarItem(part('pv_cell'))).toBe(false); // a plain part is not gear
  });
});

describe('forgeFused (test cheat)', () => {
  it('makes any base or jackpot, and refuses other ids', () => {
    for (const def of [...FUSED_BASES, ...JACKPOTS]) {
      const result = forgeFused(def.id, 2, rng, 'x');
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.item.defId).toBe(def.id);
    }
    expect(forgeFused('gpu', 3, rng, 'x').ok).toBe(false);
    const jackpot = forgeFused('golden_kazan', 1, rng, 'x');
    expect(jackpot.ok && jackpot.item.tier).toBe(5);
  });
});

describe('hover movement', () => {
  const world = new CollisionWorld([
    { minX: -50, maxX: 50, minY: -1, maxY: 0, minZ: -50, maxZ: 50 },
  ]);
  const fly = (thrust: number, steps: number) => {
    const s = createMoveState(0, 0, 0);
    s.thrust = thrust;
    stepMovement(s, { moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 }, 1 / 60, world);
    for (let i = 0; i < steps; i++) {
      stepMovement(
        s,
        { moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: BUTTON.JUMP },
        1 / 60,
        world,
      );
    }
    return s;
  };

  it('a hover pack climbs while Space is held', () => {
    const s = fly(8, 120);
    expect(s.y).toBeGreaterThan(4);
    expect(s.hovering).toBe(true);
  });

  it('wings glide: you fall, but slowly', () => {
    const drop = (thrust: number) => {
      const s = createMoveState(0, 10, 0);
      s.thrust = thrust;
      for (let i = 0; i < 60; i++) {
        stepMovement(
          s,
          { moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: BUTTON.JUMP },
          1 / 60,
          world,
        );
      }
      return s;
    };
    const glide = drop(3);
    const none = drop(0);
    expect(glide.vy).toBeGreaterThan(-2);
    expect(glide.y).toBeGreaterThan(none.y + 3);
    expect(none.hovering).toBe(false);
  });

  it('aiming slows you down', () => {
    const walk = createMoveState(0, 0, 0);
    const aim = createMoveState(0, 0, 0);
    for (let i = 0; i < 60; i++) {
      stepMovement(walk, { moveX: 0, moveZ: 1, yaw: 0, pitch: 0, buttons: 0 }, 1 / 60, world);
      stepMovement(
        aim,
        { moveX: 0, moveZ: 1, yaw: 0, pitch: 0, buttons: BUTTON.AIM },
        1 / 60,
        world,
      );
    }
    expect(Math.abs(aim.vz)).toBeCloseTo(MOVEMENT.WALK_SPEED * MOVEMENT.AIM_SPEED, 1);
    expect(Math.abs(walk.vz)).toBeCloseTo(MOVEMENT.WALK_SPEED, 1);
  });
});
