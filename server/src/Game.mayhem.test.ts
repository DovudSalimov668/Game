import {
  areaOf,
  BUTTON,
  COMEBACK,
  elevatorState,
  forgeFused,
  createRng,
  INTERACT,
  mulberry32,
  PA_CALLS,
  difficultyScale,
  ROBOT_DEFS,
  SCORING,
  type Appearance,
  type RobotKind,
} from '@overclock/shared';
import { describe, expect, it } from 'vitest';
import { Game } from './Game';
import type { Robot } from './systems/robots';

/** Phase 8: scoring, sealed boxes, the Server Room, the Janitor, comeback help, the PA. */
const SETTINGS = { seed: 'overclock', matchMinutes: 10, difficulty: 'normal' } as const;
const TICK = 1 / 30;
const B = -5; // height of the basement floor

function newGame(robots = false): Game {
  const game = new Game(SETTINGS, 0, mulberry32(11), {
    nameOf: (id) => ({ p1: 'Dovud', p2: 'Akbar', p3: 'Malika' })[id] ?? id,
    colorOf: () => '#4dabff',
    robots,
  });
  return game;
}

function place(game: Game, id: string, x: number, y: number, z: number, yaw = 0): void {
  const p = game.getPlayer(id)!;
  Object.assign(p.state, { x, y, z, vx: 0, vy: 0, vz: 0, yaw, pitch: 0, grounded: true });
  p.combat.protectedUntil = 0;
}

function run(game: Game, seconds: number, every?: () => void): void {
  for (let t = 0; t < seconds; t += TICK) {
    game.tick(TICK);
    every?.();
  }
}

const row = (game: Game, id: string) => game.scoreRows().find((r) => r.id === id)!;

/** `killer` finishes `victim` with bare fists. */
function knockOut(game: Game, killer: string, victim: string): void {
  const v = game.getPlayer(victim)!;
  v.combat.protectedUntil = 0;
  v.status.hp = 1;
  place(game, victim, 10, 0, -4);
  place(game, killer, 10, 0, -2.8);
  const k = game.getPlayer(killer)!;
  let seq = k.lastQueuedSeq + 1;
  for (let i = 0; i < 40 && !v.combat.dead; i++) {
    game.queueInputs(killer, [
      { seq: seq++, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: BUTTON.FIRE },
    ]);
    game.tick(TICK);
  }
  expect(v.combat.dead).not.toBeNull();
}

describe('scoring', () => {
  it('a kill gives 100, ending a 3-kill streak 50 more, and dying costs nothing', () => {
    const game = newGame();
    game.addPlayer('p1');
    game.addPlayer('p2');
    for (let i = 1; i <= 3; i++) {
      knockOut(game, 'p1', 'p2');
      expect(row(game, 'p1')).toMatchObject({ score: i * 100, kills: i, streak: i });
      run(game, 5.2); // respawn
    }
    expect(row(game, 'p2')).toMatchObject({ score: 0, deaths: 3 });
    knockOut(game, 'p2', 'p1');
    expect(row(game, 'p2').score).toBe(SCORING.playerKill + SCORING.streakEnd);
    expect(row(game, 'p1')).toMatchObject({ score: 300, deaths: 1, streak: 0 });
  });

  it('robots give their own points', () => {
    const game = newGame(true);
    game.robots.setMode('off');
    game.addPlayer('p1');
    place(game, 'p1', 0, 0, 11);
    let expected = 0;
    for (const kind of ['vacuum', 'drone', 'mannequin'] as RobotKind[]) {
      const r = game.robots.spawnNear(kind, 0, 0, 11, 0)!;
      game.robots.hurt(r, 1e6, 'p1', 'Fists', 1);
      expected += ROBOT_DEFS[kind].score;
      expect(row(game, 'p1').score).toBe(expected);
    }
    expect(row(game, 'p1').robots).toBe(3);
  });

  it('good parts give a small bonus, once: passing them around does not farm points', () => {
    const game = newGame();
    game.addPlayer('p1');
    game.addPlayer('p2');
    place(game, 'p1', 0, 0, 11);
    place(game, 'p2', 0.5, 0, 11);
    game.give('p1', 'gpu', 5); // a cheat: worth nothing
    const uid = game.getPlayer('p1')!.inventory.items[0]!.uid;
    game.drop('p1', uid, 1);
    const cheated = game.loot.all().find((w) => w.item.uid === uid)!;
    expect(game.pickup('p2', cheated.id).ok).toBe(true);
    expect(row(game, 'p2').score).toBe(0);
    // A Quantum part from the floor: 25 for whoever finds it first.
    const found = game.loot.drop({ ...cheated.item, uid: 'found' }, 0, 0, 10.5, game.now);
    expect(game.pickup('p1', found.id).ok).toBe(true);
    expect(row(game, 'p1').score).toBe(25);
    game.drop('p1', 'found', 1);
    const again = game.loot.all().find((w) => w.item.uid === 'found')!;
    expect(game.pickup('p2', again.id).ok).toBe(true);
    game.drop('p2', 'found', 1);
    const third = game.loot.all().find((w) => w.item.uid === 'found')!;
    game.pickup('p1', third.id);
    expect(row(game, 'p1').score).toBe(25);
    expect(row(game, 'p2').score).toBe(0);
  });

  it('fusing gives 5 plus a rarity bonus, and a jackpot 200 more', () => {
    const game = newGame();
    game.addPlayer('p1');
    game.scores.fused('p1', { uid: 'a', defId: 'beam_rifle', tier: 1, count: 1 });
    expect(row(game, 'p1').score).toBe(5);
    const forged = forgeFused('beam_rifle', 4, createRng(1), 'b');
    if (!forged.ok) throw new Error('no item');
    game.scores.fused('p1', forged.item);
    expect(row(game, 'p1').score).toBe(5 + 5 + SCORING.fusionTier[3]);
    game.scores.fused('p1', {
      ...forged.item,
      uid: 'c',
      tier: 5,
      fused: { ...forged.item.fused!, jackpot: true, name: 'Golden Thing' },
    });
    expect(row(game, 'p1')).toMatchObject({ fused: 3, score: 35 + 5 + 50 + 200 });
    const [result] = game.results(profileOf);
    expect(result).toMatchObject({ jackpots: 1, bestItem: { name: 'Golden Thing', tier: 5 } });
  });
});

describe('sealed boxes', () => {
  function atBox() {
    const game = newGame();
    game.addPlayer('p1');
    const box = game.layout.sealedBoxes.find((b) => b.floor === -1 && b.minX > 54)!;
    const x = (box.minX + box.maxX) / 2;
    const target = { kind: 'box', id: box.id } as const;
    // On whichever side there's room.
    const z = game.nav.isWalkable(-1, x, box.maxZ + 0.9) ? box.maxZ + 0.9 : box.minZ - 0.9;
    place(game, 'p1', x, B, z);
    return { game, box, target };
  }

  it('hold E for 2 s: it opens, good things lie on top, and it is marked open', () => {
    const { game, box, target } = atBox();
    const before = game.loot.count;
    expect(game.startHold('p1', target)).toEqual({ ok: true });
    expect(game.snapshotFor('p1', 0, 0).you!.hold).toMatchObject({ kind: 'box' });
    run(game, INTERACT.BOX_SECONDS - 0.2);
    expect(game.loot.count).toBe(before);
    run(game, 0.4);
    const dropped = game.loot.count - before;
    expect(dropped).toBeGreaterThanOrEqual(INTERACT.BOX_ITEMS[0]);
    expect(dropped).toBeLessThanOrEqual(INTERACT.BOX_ITEMS[1]);
    const events = game.drainEvents();
    expect(events.mallState).toEqual({ openedBoxes: [box.id], serverRoomOpen: false });
    expect(events.combat.fx.some((e) => e.k === 'unbox')).toBe(true);
    // Everything on it can be picked up from here.
    for (const w of events.world!.added) expect(game.pickup('p1', w.id).ok).toBe(true);
    expect(game.startHold('p1', target).ok).toBe(false); // already open
    // Refilled later, once nobody stands next to it.
    run(game, 2);
    place(game, 'p1', 0, 0, 11);
    for (let t = 0; t < INTERACT.BOX_REFILL_SECONDS; t += 1) game.tick(1);
    expect(game.mallState().openedBoxes).toEqual([]);
  });

  it('letting go, walking away or getting hurt stops it', () => {
    for (const interrupt of ['stop', 'walk', 'hurt'] as const) {
      const { game, target } = atBox();
      game.startHold('p1', target);
      run(game, 1);
      if (interrupt === 'stop') game.stopHold('p1');
      if (interrupt === 'walk') place(game, 'p1', 30, B, 0);
      if (interrupt === 'hurt') game.hurt('p1', 5);
      run(game, 2);
      expect(game.getPlayer('p1')!.hold).toBeNull();
      expect(game.mallState().openedBoxes, interrupt).toEqual([]);
    }
  });

  it('refuses boxes that are far away, on another floor, behind glass or made up', () => {
    const game = newGame();
    game.addPlayer('p1');
    const box = game.layout.sealedBoxes.find((b) => b.floor === 0)!;
    const x = (box.minX + box.maxX) / 2;
    const target = { kind: 'box', id: box.id } as const;
    place(game, 'p1', x + 20, 0, 0);
    expect(game.startHold('p1', target).ok).toBe(false);
    place(game, 'p1', x, 5, (box.minZ + box.maxZ) / 2 + 1);
    expect(game.startHold('p1', target).ok).toBe(false);
    // Right outside the shop window: close enough, but there's glass in between.
    const outside = box.minZ > 0 ? 15 - 0.5 : -15 + 0.5;
    place(game, 'p1', x, 0, outside);
    expect(game.startHold('p1', target).ok).toBe(false);
    expect(game.startHold('p1', { kind: 'box', id: 998 }).ok).toBe(false);
  });

  it('opening one is loud: robots come to look', () => {
    const { game, target } = atBox();
    game.robots.enabled = true;
    game.robots.setMode('clear');
    game.robots.enabled = false;
    const p = game.getPlayer('p1')!.state;
    // Around a corner, so it hears but doesn't see.
    const vac = game.robots.spawnNear('vacuum', p.x - 14, B, p.z, 0)!;
    vac.targetId = null;
    game.startHold('p1', target);
    let investigated = false;
    run(game, 2.4, () => {
      investigated ||= vac.state === 'alert' || vac.state === 'chase';
    });
    expect(investigated).toBe(true);
  });
});

describe('the Server Room', () => {
  const door = { kind: 'door', id: 0 } as const;
  function atDoor(): Game {
    const game = newGame();
    game.addPlayer('p1');
    const d = game.layout.secretDoor;
    place(game, 'p1', d.minX - 0.8, B, (d.minZ + d.maxZ) / 2, -Math.PI / 2);
    return game;
  }

  it('needs the keycard, and the card is used up', () => {
    const game = atDoor();
    const refused = game.startHold('p1', door);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.reason).toMatch(/keycard/i);
    game.give('p1', INTERACT.KEYCARD);
    expect(game.startHold('p1', door)).toEqual({ ok: true });
    run(game, INTERACT.DOOR_SECONDS + 0.1);
    const events = game.drainEvents();
    expect(events.mallState?.serverRoomOpen).toBe(true);
    expect(events.announcements.map((a) => a.text).join()).toMatch(/Dovud opened/);
    expect(game.getPlayer('p1')!.inventory.items).toEqual([]);
    expect(game.startHold('p1', door).ok).toBe(false); // it stays open
  });

  it('holds only Prototype and Quantum parts', () => {
    const game = newGame();
    const room = areaOf(game.layout, 'serverroom');
    const inside = game.loot
      .all()
      .filter((w) => w.y < 0 && w.x > room.minX && w.x < room.maxX && w.z > room.minZ);
    expect(inside.length).toBeGreaterThan(1);
    for (const w of inside) expect(w.item.tier).toBeGreaterThanOrEqual(4);
  });
});

describe('the Janitor Unit', () => {
  function fight(): { game: Game; boss: Robot } {
    const game = newGame(true);
    game.robots.setMode('off');
    game.addPlayer('p1');
    const lair = areaOf(game.layout, 'lair');
    const cx = (lair.minX + lair.maxX) / 2;
    const boss = game.robots.spawnNear('janitor', cx, B, 28, 0)!;
    boss.move.x = cx;
    boss.move.z = 29;
    place(game, 'p1', cx, B, 20.5, Math.PI);
    game.drainEvents();
    return { game, boss };
  }

  it('lives in its lair in every match', () => {
    const game = newGame(true);
    game.addPlayer('p1');
    game.tick(TICK);
    const boss = game.robots.all.find((r) => r.kind === 'janitor')!;
    const lair = areaOf(game.layout, 'lair');
    expect(boss.home.level).toBe(-1);
    expect(boss.move.x).toBeGreaterThan(lair.minX);
    expect(boss.move.x).toBeLessThan(lair.maxX);
    expect(boss.move.z).toBeGreaterThan(lair.minZ);
  });

  it('gets tougher with more players', () => {
    const solo = fight().boss.maxHp;
    const game = newGame(true);
    game.robots.setMode('off');
    for (const id of ['p1', 'p2', 'p3', 'p4']) game.addPlayer(id);
    const four = game.robots.spawnNear('janitor', -31, B, 28, 0)!;
    // Scaled by difficulty, so tuning robots.json doesn't break this test.
    const extra = 3 * ROBOT_DEFS.janitor.hpPerPlayer! * difficultyScale('normal').hp;
    expect(Math.abs(four.maxHp - (solo + extra))).toBeLessThanOrEqual(1); // rounding
  });

  it('throws soap with a warning; standing in it hurts and slows', () => {
    const { game } = fight();
    let warnedAt = -1;
    let landedAt = -1;
    run(game, 4, () => {
      const fx = game.drainEvents().combat.fx;
      if (warnedAt < 0 && fx.some((e) => e.k === 'soap')) warnedAt = game.now;
      if (landedAt < 0 && game.snapshotFor('p1', 0, 0).zones.some((z) => z.k === 'soap'))
        landedAt = game.now;
      // Stay put and stay alive.
      game.getPlayer('p1')!.status.hp = Math.max(60, game.getPlayer('p1')!.status.hp);
    });
    expect(warnedAt).toBeGreaterThan(0);
    expect(landedAt - warnedAt).toBeGreaterThan(700);
    const soap = game.snapshotFor('p1', 0, 0).zones.find((z) => z.k === 'soap')!;
    game.robots.setMode('off');
    place(game, 'p1', soap.x, B, soap.z);
    game.getPlayer('p1')!.status.hp = 100;
    run(game, 1.2);
    const me = game.getPlayer('p1')!;
    expect(me.status.hp).toBeLessThan(97);
    expect(me.state.speedMul).toBeLessThan(0.7);
  });

  it('fights in three phases, each announced, and calls in vacuums', () => {
    const { game, boss } = fight();
    const phases: number[] = [];
    const step = () => {
      for (const e of game.drainEvents().combat.fx) if (e.k === 'phase') phases.push(e.n);
      game.getPlayer('p1')!.status.hp = 100;
    };
    run(game, 1, step);
    expect(phases).toEqual([]);
    game.robots.hurt(boss, boss.maxHp * 0.45, 'p1', 'x', 1, true);
    run(game, 0.2, step);
    expect(phases).toEqual([2]);
    const helpers = game.robots.all.filter((r) => r.summoned);
    expect(helpers.length).toBe(ROBOT_DEFS.janitor.phases![1]!.summon);
    game.robots.hurt(boss, boss.maxHp * 0.3, 'p1', 'x', 1, true);
    run(game, 0.2, step);
    expect(phases).toEqual([2, 3]);
    // The HUD can show the phase.
    const tuple = game.snapshotFor('p1', 0, 0).robots.find((r) => r[0] === boss.id)!;
    expect(tuple[9]).toBe(3);
  });

  it('drops the keycard while the Server Room is locked, and makes the killfeed', () => {
    const { game, boss } = fight();
    game.robots.hurt(boss, 1e6, 'p1', 'Beam Rifle', 3, true);
    const events = game.drainEvents();
    expect(events.world!.added.map((w) => w.item.defId)).toContain(INTERACT.KEYCARD);
    expect(events.combat.killfeed[0]).toMatchObject({
      killer: 'Dovud',
      victim: 'The Janitor Unit',
    });
    expect(events.combat.notices.at(-1)?.message).toMatch(/dropped a keycard/);
    expect(row(game, 'p1').score).toBe(ROBOT_DEFS.janitor.score);

    const second = fight();
    second.game.world.serverRoomOpen = true;
    second.game.robots.hurt(second.boss, 1e6, 'p1', 'x', 1, true);
    const later = second.game.drainEvents();
    const ids = later.world!.added.map((w) => w.item.defId);
    // No card, so the message doesn't promise one.
    expect(later.combat.notices.at(-1)?.message).not.toMatch(/keycard/);
    expect(ids).not.toContain(INTERACT.KEYCARD);
    expect(ids.length).toBe(4);
  });
});

describe('comeback help', () => {
  it('last place gets a chocolate milk on respawn and better luck; the leader does not', () => {
    const game = newGame();
    game.addPlayer('p1');
    game.addPlayer('p2');
    expect(game.luckOf('p2')).toBe(0); // nobody is behind yet
    knockOut(game, 'p1', 'p2');
    expect(game.luckOf('p1')).toBe(0);
    expect(game.luckOf('p2')).toBe(COMEBACK.luck);
    game.drainEvents();
    run(game, 5.2);
    const items = game.getPlayer('p2')!.inventory.items;
    expect(items.map((i) => i.defId)).toEqual([COMEBACK.gift]);
    expect(game.drainEvents().notices[0]).toMatchObject({ playerId: 'p2' });
  });

  it('playing alone never counts as last place', () => {
    const game = newGame();
    game.addPlayer('p1');
    game.hurt('p1', 1000);
    run(game, 5.3);
    expect(game.getPlayer('p1')!.inventory.items).toEqual([]);
  });
});

describe('the match', () => {
  it('the PA calls out 5 minutes, 1 minute and 10 seconds, once each', () => {
    const game = newGame();
    game.addPlayer('p1');
    const heard: { at: number; text: string }[] = [];
    while (!game.isOver(game.now)) {
      game.tick(0.5);
      for (const a of game.drainEvents().announcements)
        heard.push({ at: Math.round((game.endsAt - game.now) / 1000), text: a.text });
    }
    expect(heard.map((h) => h.text)).toEqual(PA_CALLS.map((c) => c.text));
    expect(heard.map((h) => h.at)).toEqual([300, 60, 10]);
  });

  it('/time jumps ahead without reading out the calls it skipped', () => {
    const game = newGame();
    game.addPlayer('p1');
    game.setTimeLeft(30);
    const heard: string[] = [];
    while (!game.isOver(game.now)) {
      game.tick(0.5);
      heard.push(...game.drainEvents().announcements.map((a) => a.text));
    }
    expect(heard).toEqual([PA_CALLS[2]!.text]);
    expect(game.now).toBeGreaterThanOrEqual(30_000);
    expect(game.now).toBeLessThan(31_000);
  });

  it('results list everyone, best first, also players who left with points', () => {
    const game = newGame();
    for (const id of ['p1', 'p2', 'p3']) game.addPlayer(id);
    knockOut(game, 'p2', 'p1');
    game.removePlayer('p2');
    game.removePlayer('p3'); // left with nothing: not listed
    expect(game.scoreRows().map((r) => r.id)).toEqual(['p1']);
    const results = game.results(profileOf);
    expect(results.map((r) => r.name)).toEqual(['Akbar', 'Dovud']);
    expect(results[0]).toMatchObject({ score: 100, kills: 1, bestStreak: 1 });
  });

  it('counts the milk and samsa you had', () => {
    const game = newGame();
    game.addPlayer('p1');
    for (const id of ['chocolate_milk', 'samsa', 'samsa']) {
      game.give('p1', id);
      game.use('p1', game.getPlayer('p1')!.inventory.items[0]!.uid);
      run(game, 1.7);
    }
    expect(game.results(profileOf)[0]).toMatchObject({ milks: 1, samsas: 2 });
  });

  it('respawns far from other players and robots, on any shopping floor', () => {
    const game = newGame(true);
    game.addPlayer('p1');
    game.tick(TICK);
    const floors = new Set<number>();
    for (let i = 0; i < 60; i++) {
      const spawn = game.pickSpawn('p2');
      const me = game.getPlayer('p1')!.state;
      const d = Math.hypot(spawn.x - me.x, (spawn.y - me.y) * 3, spawn.z - me.z);
      expect(d).toBeGreaterThanOrEqual(28);
      floors.add(spawn.y / 5);
    }
    expect(floors.size).toBeGreaterThan(1);
  });
});

describe('floors and elevators', () => {
  it('carries a player whose inputs are late', () => {
    const game = newGame();
    game.addPlayer('p1');
    const e = game.layout.elevators[0]!;
    place(game, 'p1', (e.minX + e.maxX) / 2, elevatorState(e, 0, 5).y, (e.minZ + e.maxZ) / 2);
    // No inputs at all for 20 seconds.
    run(game, 20, () => {
      const y = elevatorState(e, game.now, 5).y;
      expect(game.getPlayer('p1')!.state.y).toBeCloseTo(y, 5);
    });
  });

  it('does not tell you about players two floors away, unless you could see them', () => {
    const game = newGame();
    game.addPlayer('p1');
    game.addPlayer('p2');
    const sees = () => game.snapshotFor('p1', 0, 0).players.length === 1;
    place(game, 'p1', 50, 0, 11);
    place(game, 'p2', 50, 10, 11);
    expect(sees()).toBe(false);
    place(game, 'p2', 50, 5, 11); // one floor up: escalators and stairs
    expect(sees()).toBe(true);
    // Both next to the atrium: you can look all the way up.
    place(game, 'p1', 0, 0, 9);
    place(game, 'p2', 0, 15, 9);
    expect(sees()).toBe(true);
    place(game, 'p1', 0, B, 9); // the basement has no view
    expect(sees()).toBe(false);
  });
});

function profileOf(id: string) {
  const name = { p1: 'Dovud', p2: 'Akbar', p3: 'Malika' }[id] ?? id;
  return { name, color: '#4dabff', appearance: {} as Appearance, isBot: false };
}

describe('pings (Phase 9)', () => {
  /** p1 in the middle of the ground floor concourse, looking around. */
  function scene(robots = false) {
    const game = newGame(robots);
    game.addPlayer('p1');
    game.addPlayer('p2');
    place(game, 'p1', 30, 0, 0);
    place(game, 'p2', 36, 0, 0);
    game.drainEvents();
    return game;
  }

  it('a pinged item gets its real name, tier and place from the server', () => {
    const game = scene();
    const item = game.loot.drop(
      { uid: 'i9999', defId: 'gpu', tier: 5, count: 1 } as never,
      33,
      0,
      0,
      game.now,
    )!;
    expect(game.mark('p1', { kind: 'item', id: item.id })).toEqual({ ok: true });
    const [mark] = game.drainEvents().marks;
    expect(mark).toMatchObject({ by: 'p1', kind: 'item', what: 'gpu', tier: 5 });
    expect(Math.hypot(mark!.x - 33, mark!.z)).toBeLessThan(1);
    expect(mark!.until).toBeGreaterThan(game.now + 5000);
    expect(game.drainEvents().marks).toEqual([]); // sent once
  });

  it('refuses things you can not see, that do not exist, or that are too far', () => {
    const game = scene();
    const hidden = game.loot.all().find((w) => w.y < -1)!; // in the basement, under the floor
    expect(game.mark('p1', { kind: 'item', id: hidden.id }).ok).toBe(false);
    expect(game.mark('p1', { kind: 'item', id: 123_456 }).ok).toBe(false);
    expect(game.mark('p1', { kind: 'robot', id: 5 }).ok).toBe(false);
    expect(game.mark('p1', { kind: 'spot', x: -400, y: 0, z: 0 }).ok).toBe(false);
    expect(game.mark('p1', { kind: 'spot', x: 30, y: 7, z: 0 }).ok).toBe(false); // through the ceiling
    expect(game.mark('nobody', { kind: 'spot', x: 30, y: 0, z: 0 }).ok).toBe(false);
    expect(game.drainEvents().marks).toEqual([]);
  });

  it('works on players and robots, never on yourself or the knocked out', () => {
    const game = scene(true);
    expect(game.mark('p1', { kind: 'player', id: 'p2' }).ok).toBe(true);
    expect(game.mark('p1', { kind: 'player', id: 'p1' }).ok).toBe(false);
    const robot = game.robots.spawnNear('vacuum', 30, 0, 0, 0)!;
    expect(game.mark('p1', { kind: 'robot', id: robot.id }).ok).toBe(true);
    expect(game.drainEvents().marks.map((m) => m.what)).toEqual(['p2', 'vacuum']);
    game.getPlayer('p2')!.combat.dead = { until: 1e9 } as never;
    expect(game.mark('p1', { kind: 'player', id: 'p2' }).ok).toBe(false);
    expect(game.mark('p2', { kind: 'spot', x: 33, y: 0, z: 0 }).ok).toBe(false);
  });

  it('sees through shop windows, not through walls', () => {
    const game = scene();
    const store = game.layout.stores.find((s) => s.floor === 0 && s.side === 'south')!;
    const glass = game.layout.solids.find(
      (s) =>
        s.material === 'glass' &&
        s.kind !== 'rail' &&
        s.minY < 1 &&
        s.maxY > 1.7 &&
        s.minX > store.minX - 0.5 &&
        s.maxX < store.maxX + 0.5 &&
        Math.min(Math.abs(s.minZ - store.minZ), Math.abs(s.maxZ - store.maxZ)) < 1,
    )!;
    const x = (glass.minX + glass.maxX) / 2;
    const inward = store.minZ > 0 ? 1 : -1;
    const z = (glass.minZ + glass.maxZ) / 2;
    place(game, 'p1', x, 0, z - inward * 2);
    expect(game.mark('p1', { kind: 'spot', x, y: 1.6, z: z + inward * 1.2 }).ok).toBe(true);
    // Straight up: the ceiling.
    expect(game.mark('p1', { kind: 'spot', x, y: 8, z: z - inward * 2 }).ok).toBe(false);
  });
});
