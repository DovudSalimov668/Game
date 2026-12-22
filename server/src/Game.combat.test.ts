import {
  BUTTON,
  COMBAT_RULES,
  getItemDef,
  LOOT_BAG_ID,
  mulberry32,
  raycastBoxes,
  type InputCommand,
} from '@overclock/shared';
import { describe, expect, it } from 'vitest';
import { Game } from './Game';

const SETTINGS = { seed: 'overclock', matchMinutes: 10, difficulty: 'normal' } as const;
const STEP = 1 / 60;

function newGame(): Game {
  let n = 1;
  return new Game(SETTINGS, 0, mulberry32(7), {
    fusionSeed: () => n++,
    nameOf: (id) => (id === 'p1' ? 'Dovud' : 'Akbar'),
    colorOf: () => '#4dabff',
    robots: false,
  });
}

/**
 * Two players in the atrium (mall "overclock"), 8 m apart on a clear line
 * along +X, protection switched off so they can fight right away.
 */
function arena(distance = 8): { game: Game; seq: Map<string, number> } {
  const game = newGame();
  game.addPlayer('p1');
  game.addPlayer('p2');
  place(game, 'p1', -20, -4);
  place(game, 'p2', -20 + distance, -4);
  for (const id of ['p1', 'p2']) game.getPlayer(id)!.combat.protectedUntil = 0;
  game.drainEvents();
  return { game, seq: new Map() };
}

function place(game: Game, id: string, x: number, z: number, y = 0): void {
  const p = game.getPlayer(id)!;
  Object.assign(p.state, { x, y, z, vx: 0, vy: 0, vz: 0, grounded: true });
}

/** Yaw that looks from `from` toward `to` (yaw 0 = -Z). */
function yawToward(game: Game, from: string, to: string): number {
  const a = game.getPlayer(from)!.state;
  const b = game.getPlayer(to)!.state;
  return Math.atan2(-(b.x - a.x), -(b.z - a.z));
}

/** Queues `steps` input steps for `id` (fire held by default) and simulates them. */
function act(
  game: Game,
  seqs: Map<string, number>,
  id: string,
  steps: number,
  buttons: number = BUTTON.FIRE,
  yaw = yawToward(game, id, id === 'p1' ? 'p2' : 'p1'),
  pitch = 0,
): void {
  let left = steps;
  while (left > 0) {
    const batch: InputCommand[] = [];
    // Two steps per server tick, like a real client at 30 messages/s.
    for (let i = 0; i < 2 && left > 0; i++, left--) {
      const seq = (seqs.get(id) ?? 0) + 1;
      seqs.set(id, seq);
      batch.push({ seq, moveX: 0, moveZ: 0, yaw, pitch, buttons });
    }
    game.queueInputs(id, batch);
    game.tick(batch.length * STEP);
  }
}

function forge(game: Game, id: string, defId: string, tier = 3): string {
  expect(game.give(id, defId, tier, 1)).toEqual({ ok: true });
  const items = game.getPlayer(id)!.inventory.items;
  return items[items.length - 1]!.uid;
}

function runFor(game: Game, seconds: number): void {
  for (let t = 0; t < seconds; t += 0.1) game.tick(0.1);
}

const hp = (game: Game, id: string) => game.getPlayer(id)!.status.hp;

describe('equipment', () => {
  it('equips fused gear out of the backpack and back', () => {
    const { game } = arena();
    const rifle = forge(game, 'p1', 'beam_rifle');
    expect(game.equip('p1', rifle, 'head').ok).toBe(false); // wrong slot
    expect(game.equip('p1', rifle, 'weapon1')).toEqual({ ok: true });
    const p1 = game.getPlayer('p1')!;
    expect(p1.combat.equipment.weapon1?.uid).toBe(rifle);
    expect(p1.inventory.items.some((i) => i.uid === rifle)).toBe(false);
    const events = game.drainEvents();
    expect(events.combat.gearChanged).toEqual(['p1']);
    expect(game.inventoryPayload('p1')!.equipment.weapon1?.uid).toBe(rifle);
    expect(game.gearOf('p1')!.gear.weapon1?.defId).toBe('beam_rifle');

    // A second weapon in the same slot swaps: the old one returns to the backpack.
    const pistol = forge(game, 'p1', 'laser_pistol');
    expect(game.equip('p1', pistol, 'weapon1')).toEqual({ ok: true });
    expect(p1.inventory.items.some((i) => i.uid === rifle)).toBe(true);
    expect(game.unequip('p1', 'weapon1')).toEqual({ ok: true });
    expect(p1.combat.equipment.weapon1).toBeUndefined();
  });

  it("refuses parts, food, junk and other people's items", () => {
    const { game } = arena();
    game.give('p1', 'gpu', 3, 1);
    const gpu = game.getPlayer('p1')!.inventory.items[0]!.uid;
    expect(game.equip('p1', gpu, 'weapon1').ok).toBe(false);
    const theirs = forge(game, 'p2', 'beam_rifle');
    expect(game.equip('p1', theirs, 'weapon1').ok).toBe(false);
    const junk = forge(game, 'p1', 'dead_pixel');
    expect(game.equip('p1', junk, 'weapon1').ok).toBe(false);
  });

  it('armor, carry and lift from gear change your stats', () => {
    const { game } = arena();
    const p1 = game.getPlayer('p1')!;
    game.equip('p1', forge(game, 'p1', 'case_frame_rucksack'), 'back');
    game.tick(0.05);
    expect(game.inventoryPayload('p1')!.maxWeight).toBeGreaterThan(30);
    game.equip('p1', forge(game, 'p1', 'motherboard_plate'), 'chest');
    game.tick(0.05);
    expect(game.snapshotFor('p1', 0, 0).you!.combat.armor).toBeGreaterThan(0);
    expect(p1.state.speedMul).toBeLessThan(1); // heavy plate
    game.equip('p1', forge(game, 'p1', 'fan_jet_hover_pack'), 'back');
    game.tick(0.05);
    expect(p1.state.thrust).toBeGreaterThan(0);
  });
});

describe('weapons', () => {
  it('fists work with nothing equipped', () => {
    const { game, seq } = arena(1.2);
    act(game, seq, 'p1', 2);
    expect(hp(game, 'p2')).toBeCloseTo(100 - 8, 5);
    const events = game.drainEvents();
    expect(events.combat.fx.some((f) => f.k === 'swing')).toBe(true);
    expect(events.combat.feedback.get('p1')!.hits[0]!.dmg).toBeCloseTo(8, 1);
    expect(events.combat.feedback.get('p2')!.hurts[0]!.from).not.toBeNull();
  });

  it('a hitscan rifle hits across the atrium, at the fire rate the server allows', () => {
    const { game, seq } = arena(8);
    const rifle = forge(game, 'p1', 'beam_rifle');
    game.equip('p1', rifle, 'weapon1');
    const profile = game.getPlayer('p1')!.combat.equipment.weapon1!.fused!.stats;
    act(game, seq, 'p1', 60); // 1 second of holding fire
    const shots = 100 - hp(game, 'p2');
    // At most rate+1 shots fit in one second (the first fires at once).
    const perShot = profile.damage!;
    expect(shots / perShot).toBeLessThanOrEqual(Math.ceil(profile.rate!) + 1 + 1e-6);
    expect(shots).toBeGreaterThan(0);
  });

  it('missing: aiming the other way hits nothing', () => {
    const { game, seq } = arena(8);
    game.equip('p1', forge(game, 'p1', 'beam_rifle'), 'weapon1');
    act(game, seq, 'p1', 20, BUTTON.FIRE, yawToward(game, 'p1', 'p2') + Math.PI);
    expect(hp(game, 'p2')).toBe(100);
  });

  it('walls block shots', () => {
    const game = newGame();
    game.addPlayer('p1');
    game.addPlayer('p2');
    // The fountain's column stands between them.
    place(game, 'p1', -9, 0);
    place(game, 'p2', 3, 0);
    for (const id of ['p1', 'p2']) game.getPlayer(id)!.combat.protectedUntil = 0;
    expect(raycastBoxes(game.world, -9, 1.6, 0, 1, 0, 0, 12)).toBeLessThan(12);
    game.equip('p1', forge(game, 'p1', 'railgun'), 'weapon1');
    act(game, new Map(), 'p1', 30);
    expect(hp(game, 'p2')).toBe(100);
  });

  it('armor reduces damage by armor / (armor + 100)', () => {
    const { game, seq } = arena(1.2);
    const helmet = forge(game, 'p2', 'pc_case_helmet');
    game.equip('p2', helmet, 'head');
    const armor = game.getPlayer('p2')!.combat.equipment.head!.fused!.stats.armor!;
    game.tick(0.05);
    act(game, seq, 'p1', 2);
    expect(100 - hp(game, 'p2')).toBeCloseTo(8 * (1 - armor / (armor + 100)), 3);
  });

  it('heat builds up, overheats and locks the weapon', () => {
    const { game, seq } = arena(8);
    game.equip('p1', forge(game, 'p1', 'spark_minigun', 1), 'weapon1');
    const p1 = game.getPlayer('p1')!;
    p1.status.hp = 1000; // irrelevant here, keeps p2 alive below
    game.getPlayer('p2')!.status.hp = 100000;
    let overheated = false;
    for (let i = 0; i < 40 && !overheated; i++) {
      act(game, seq, 'p1', 30);
      overheated = game.snapshotFor('p1', game.now, 0).you!.combat.weapons[0].overheatedUntil > 0;
    }
    expect(overheated).toBe(true);
    const before = hp(game, 'p2');
    act(game, seq, 'p1', 60); // locked: no damage
    expect(hp(game, 'p2')).toBe(before);
    expect(game.drainEvents().combat.fx.some((f) => f.k === 'overheat')).toBe(true);
  });

  it('venting (R) and Ayran clear heat', () => {
    const { game, seq } = arena(8);
    game.equip('p1', forge(game, 'p1', 'beam_rifle'), 'weapon1');
    game.getPlayer('p2')!.status.hp = 100000;
    act(game, seq, 'p1', 20);
    const heat = () => game.snapshotFor('p1', game.now, 0).you!.combat.weapons[0].heat;
    expect(heat()).toBeGreaterThan(0);
    expect(game.vent('p1')).toEqual({ ok: true });
    runFor(game, COMBAT_RULES.ventSeconds + 0.2);
    expect(heat()).toBe(0);
    act(game, seq, 'p1', 20);
    expect(heat()).toBeGreaterThan(0);
    game.getPlayer('p1')!.status.clearHeat = true; // what drinking Ayran sets
    game.tick(0.05);
    expect(heat()).toBe(0);
  });

  it('energy weapons need energy, and EMP switches them off', () => {
    const { game, seq } = arena(5);
    game.equip('p1', forge(game, 'p1', 'taser_whip'), 'weapon1');
    const p1 = game.getPlayer('p1')!;
    p1.status.energy = 0;
    act(game, seq, 'p1', 10);
    expect(hp(game, 'p2')).toBe(100);
    p1.status.energy = 100;
    act(game, seq, 'p1', 2);
    expect(hp(game, 'p2')).toBeLessThan(100);
    // The taser slows: a negative speed debuff that Green Tea would remove.
    expect(game.getPlayer('p2')!.status.buffs.some((b) => b.stat === 'speed' && b.negative)).toBe(
      true,
    );
  });

  it('projectiles fly: an arrow hits a moment later, not instantly', () => {
    const { game, seq } = arena(12);
    game.equip('p1', forge(game, 'p1', 'antenna_bow'), 'weapon1');
    // Aim a little up: arrows drop.
    act(game, seq, 'p1', 1, BUTTON.FIRE, yawToward(game, 'p1', 'p2'), 0.03);
    expect(hp(game, 'p2')).toBe(100);
    expect(game.combat.counts.projectiles).toBe(1);
    expect(game.snapshotFor('p2', game.now, 0).projectiles[0]?.s).toBe('arrow');
    runFor(game, 1);
    expect(hp(game, 'p2')).toBeLessThan(100);
    expect(game.combat.counts.projectiles).toBe(0);
  });

  it('melee only hits in front of you', () => {
    const { game, seq } = arena(1.5);
    game.equip('p1', forge(game, 'p1', 'keyboard_mace'), 'weapon1');
    act(game, seq, 'p1', 2, BUTTON.FIRE, yawToward(game, 'p1', 'p2') + Math.PI);
    expect(hp(game, 'p2')).toBe(100);
    act(game, seq, 'p1', 60);
    expect(hp(game, 'p2')).toBeLessThan(100);
  });

  it('no attacking while eating', () => {
    const { game, seq } = arena(1.2);
    game.give('p1', 'plov', undefined, 1);
    const plov = game.getPlayer('p1')!.inventory.items[0]!.uid;
    game.use('p1', plov);
    act(game, seq, 'p1', 10);
    expect(hp(game, 'p2')).toBe(100);
  });
});

describe('spawn protection', () => {
  it('protects for 3 s, and attacking ends it early', () => {
    const { game, seq } = arena(1.2);
    const now = game.now;
    game.getPlayer('p2')!.combat.protectedUntil = now + 3000;
    game.getPlayer('p1')!.combat.protectedUntil = now + 3000;
    act(game, seq, 'p1', 2);
    expect(hp(game, 'p2')).toBe(100); // p2 is protected
    expect(game.getPlayer('p1')!.combat.protectedUntil).toBeLessThanOrEqual(game.now); // p1 attacked
    expect(game.snapshotFor('p1', game.now, 0).players[0]!.prot).toBe(true);
  });
});

describe('death and respawn', () => {
  it('knock-out: killfeed, death screen, loot bag with 30% of the parts, respawn after 5 s', () => {
    const { game, seq } = arena(1.2);
    for (const id of ['cpu', 'gpu', 'ram_stick', 'lens', 'magnet', 'antenna', 'psu']) {
      game.give('p2', id, 3, 1);
    }
    game.give('p2', 'samsa', undefined, 2);
    const helmet = forge(game, 'p2', 'pc_case_helmet');
    game.equip('p2', helmet, 'head');
    game.getPlayer('p2')!.status.hp = 5;
    game.drainEvents();
    act(game, seq, 'p1', 2);

    const p2 = game.getPlayer('p2')!;
    expect(p2.combat.dead).not.toBeNull();
    const events = game.drainEvents();
    expect(events.combat.killfeed).toHaveLength(1);
    const kill = events.combat.killfeed[0]!;
    expect(kill).toMatchObject({
      killerId: 'p1',
      killer: 'Dovud',
      victim: 'Akbar',
      weapon: 'Fists',
    });
    expect(events.combat.deaths[0]!.payload).toMatchObject({ killer: 'Dovud', dropped: 3 });
    expect(events.combat.feedback.get('p1')!.hits[0]!.kill).toBe(true);
    // 7 parts → ceil(2.1) = 3 in the bag. Food and the equipped helmet stay.
    const parts = p2.inventory.items.filter((i) => getItemDef(i.defId)?.kind === 'part');
    expect(parts).toHaveLength(4);
    expect(p2.inventory.items.some((i) => i.defId === 'samsa')).toBe(true);
    expect(p2.combat.equipment.head?.uid).toBe(helmet);
    const bag = events.world!.added.find((w) => w.item.defId === LOOT_BAG_ID)!;
    expect(bag.bag).toHaveLength(3);
    expect(game.snapshotFor('p1', game.now, 0).players[0]!.dead).toBe(true);

    // Dead players can't act.
    expect(game.useGadget('p2', 0).ok).toBe(false);
    expect(game.pickup('p2', bag.id).ok).toBe(false);

    // The killer grabs the bag.
    const p1parts = () => game.getPlayer('p1')!.inventory.items.length;
    expect(game.pickup('p1', bag.id)).toEqual({ ok: true });
    expect(p1parts()).toBe(3);

    runFor(game, 4);
    expect(p2.combat.dead).not.toBeNull();
    runFor(game, 1.2);
    expect(p2.combat.dead).toBeNull();
    expect(p2.status.hp).toBe(100);
    expect(p2.combat.protectedUntil).toBeGreaterThan(game.now);
    const p1 = game.getPlayer('p1')!.state;
    expect(Math.hypot(p2.state.x - p1.x, p2.state.z - p1.z)).toBeGreaterThan(10);
  });

  it('a Golden Chocolate Milk charge revives you instead', () => {
    const { game, seq } = arena(1.2);
    const p2 = game.getPlayer('p2')!;
    p2.status.reviveCharges = 1;
    p2.status.hp = 3;
    act(game, seq, 'p1', 2);
    expect(p2.combat.dead).toBeNull();
    expect(p2.status.hp).toBe(50);
    expect(p2.status.reviveCharges).toBe(0);
    expect(game.drainEvents().combat.fx.some((f) => f.k === 'revive')).toBe(true);
  });

  it('falling out of the mall counts as a death', () => {
    const { game } = arena();
    place(game, 'p2', -20, -4, -40);
    game.queueInputs('p2', [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 }]);
    game.tick(STEP);
    expect(game.getPlayer('p2')!.combat.dead?.weapon).toBe('fell');
  });

  it('/hurt can knock you out now', () => {
    const { game } = arena();
    game.hurt('p2', 500);
    game.tick(0.05);
    expect(game.getPlayer('p2')!.combat.dead).not.toBeNull();
  });
});

describe('gadgets', () => {
  it('cooldowns are enforced by the server, per item', () => {
    const { game } = arena();
    const injector = forge(game, 'p1', 'overclock_injector');
    game.equip('p1', injector, 'gadget1');
    expect(game.useGadget('p1', 0)).toEqual({ ok: true });
    expect(game.getPlayer('p1')!.status.buffs.some((b) => b.stat === 'speed')).toBe(true);
    expect(game.useGadget('p1', 0).ok).toBe(false); // recharging
    // Unequipping and re-equipping doesn't reset the cooldown.
    game.unequip('p1', 'gadget1');
    game.equip('p1', injector, 'gadget2');
    expect(game.useGadget('p1', 1).ok).toBe(false);
    expect(game.useGadget('p1', 0).ok).toBe(false); // empty slot
  });

  it('EMP blocks gadgets', () => {
    const { game } = arena();
    game.equip('p1', forge(game, 'p1', 'overclock_injector'), 'gadget1');
    game.getPlayer('p1')!.status.buffs.push({
      source: 'emp_grenade',
      stat: 'emp',
      amount: 1,
      endsAt: game.now + 5000,
      negative: true,
    });
    expect(game.useGadget('p1', 0)).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/EMP/),
    });
  });

  it('a memory-leak grenade leaves a puddle that hurts and slows', () => {
    const { game } = arena(5);
    game.equip('p1', forge(game, 'p1', 'memory_leak_grenade'), 'gadget1');
    const p1 = game.getPlayer('p1')!;
    p1.state.yaw = yawToward(game, 'p1', 'p2');
    p1.state.pitch = -0.35;
    expect(game.useGadget('p1', 0)).toEqual({ ok: true });
    runFor(game, 3);
    expect(game.combat.counts.zones).toBe(1);
    // Walk p2 into the puddle.
    const zone = game.snapshotFor('p1', game.now, 0).zones[0]!;
    place(game, 'p2', zone.x, zone.z, zone.y);
    runFor(game, 1.5);
    expect(hp(game, 'p2')).toBeLessThan(100);
    expect(game.getPlayer('p2')!.status.buffs.some((b) => b.stat === 'speed' && b.negative)).toBe(
      true,
    );
  });

  it('a decoy soaks up a shot meant for you', () => {
    const { game, seq } = arena(8);
    game.equip('p2', forge(game, 'p2', 'hologram_decoy'), 'gadget1');
    const p2 = game.getPlayer('p2')!;
    p2.state.yaw = yawToward(game, 'p2', 'p1');
    expect(game.useGadget('p2', 0)).toEqual({ ok: true });
    expect(game.combat.counts.deployables).toBe(1);
    game.equip('p1', forge(game, 'p1', 'beam_rifle'), 'weapon1');
    act(game, seq, 'p1', 1);
    expect(game.combat.counts.deployables).toBe(0);
    expect(game.drainEvents().combat.fx.some((f) => f.k === 'pop')).toBe(true);
  });

  it('the router teleporter jumps you forward, stopping before walls', () => {
    const { game } = arena();
    game.equip('p1', forge(game, 'p1', 'router_teleporter'), 'gadget1');
    const p1 = game.getPlayer('p1')!;
    p1.state.yaw = -Math.PI / 2; // +X, along the clear atrium line
    const x0 = p1.state.x;
    expect(game.useGadget('p1', 0)).toEqual({ ok: true });
    expect(p1.state.x - x0).toBeGreaterThan(10);
  });

  it('the Revive Power Bank saves you once when charged', () => {
    const { game, seq } = arena(1.2);
    game.equip('p2', forge(game, 'p2', 'revive_power_bank'), 'gadget1');
    game.getPlayer('p2')!.status.hp = 2;
    act(game, seq, 'p1', 2);
    expect(game.getPlayer('p2')!.combat.dead).toBeNull();
    expect(hp(game, 'p2')).toBeGreaterThan(20);
  });

  it('a hover pack drains energy while flying', () => {
    const { game, seq } = arena();
    game.equip('p1', forge(game, 'p1', 'fan_jet_hover_pack'), 'back');
    const p1 = game.getPlayer('p1')!;
    p1.status.energy = 50;
    game.tick(0.05);
    act(game, seq, 'p1', 90, BUTTON.JUMP, 0);
    expect(p1.state.y).toBeGreaterThan(1);
    expect(p1.status.energy).toBeLessThan(50);
  });
});
