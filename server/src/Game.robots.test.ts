import {
  BUTTON,
  buildCollisionWorld,
  buildNavGrid,
  generateMall,
  getItemDef,
  mulberry32,
  robotCounts,
  ROBOT_DEFS,
  ROBOT_KINDS,
  yawToward,
  type RobotKind,
} from '@overclock/shared';
import { describe, expect, it } from 'vitest';
import { Game } from './Game';
import { mechStore } from './systems/robots';

const SETTINGS = { seed: 'overclock', matchMinutes: 10, difficulty: 'normal' } as const;
const TICK = 1 / 30;

function newGame(difficulty: 'easy' | 'normal' | 'hard' = 'normal'): Game {
  return new Game({ ...SETTINGS, difficulty }, 0, mulberry32(11), {
    nameOf: (id) => (id === 'p1' ? 'Dovud' : 'Akbar'),
  });
}

/** A game with robots switched off, so a test can place exactly the robots it wants. */
function emptyGame(): Game {
  const game = newGame();
  game.robots.setMode('off');
  return game;
}

function place(game: Game, id: string, x: number, z: number, y = 0, yaw = 0): void {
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

/** Puts one robot at an exact spot (spawnNear puts it 4 m in front of the given point). */
function robotAt(game: Game, kind: RobotKind, x: number, z: number, y = 0) {
  // Stand 4 m "behind" the spot, facing it (yaw 0 = looking toward -Z).
  const r = game.robots.spawnNear(kind, x, y, z + 4, 0);
  if (!r) throw new Error(`no room for a ${kind} at ${x}, ${z}`);
  return r;
}

describe('nav grid (robot pathfinding)', () => {
  const layout = generateMall('overclock');
  const nav = buildNavGrid(layout, buildCollisionWorld(layout));

  it('covers all five floors, links them with escalators and stairs, in one connected area', () => {
    expect(nav.levels).toBe(5);
    expect(nav.linkCount).toBe(16 + 8);
    let walkable = 0;
    const areas = new Map<number, number>();
    for (let i = 0; i < nav.size; i++) {
      if (nav.walkable[i] !== 1) continue;
      walkable++;
      areas.set(nav.component[i]!, (areas.get(nav.component[i]!) ?? 0) + 1);
    }
    expect(walkable).toBeGreaterThan(30_000);
    // Everything except the locked Server Room and a few closets under the stairs.
    expect(walkable - Math.max(...areas.values())).toBeLessThan(300);
  });

  it('keeps shelves, walls and the atrium hole out of the map', () => {
    // The atrium on floor 1 is a hole: not walkable.
    const a = layout.atrium;
    expect(nav.isWalkable(1, (a.minX + a.maxX) / 2, 0)).toBe(false);
    // Every shelf blocks its own cells.
    const shelf = layout.solids.find((s) => s.kind === 'shelf')!;
    const level = Math.round(shelf.minY / layout.floorHeight);
    expect(
      nav.isWalkable(level, (shelf.minX + shelf.maxX) / 2, (shelf.minZ + shelf.maxZ) / 2),
    ).toBe(false);
  });

  it('finds a path from the ground floor to the upper floor through an escalator', () => {
    const path = nav.findPath({ x: -60, z: 0, level: 0 }, { x: 60, z: 25, level: 1 });
    expect(path).not.toBeNull();
    expect(path!.at(-1)).toEqual({ x: 60, z: 25, level: 1 });
    expect(path!.some((p) => p.level === 0)).toBe(true);
    expect(path!.some((p) => p.level === 1)).toBe(true);
    // Smoothing: a long cross-mall trip is a handful of straight lines, not 150 cells.
    expect(path!.length).toBeLessThan(25);
    // Each straight piece on one floor really is walkable.
    for (let i = 1; i < path!.length; i++) {
      const a = path![i - 1]!;
      const b = path![i]!;
      // (Points on the escalator itself are outside the grid: the ride is a link.)
      if (
        a.level === b.level &&
        nav.isWalkable(a.level, a.x, a.z) &&
        nav.isWalkable(b.level, b.x, b.z)
      ) {
        expect(nav.lineWalkable(a.level, a.x, a.z, b.x, b.z)).toBe(true);
      }
    }
  });

  it('returns null for a goal nobody can reach, without searching the whole mall', () => {
    // Far outside the mall.
    expect(nav.findPath({ x: 0, z: 0, level: 0 }, { x: 500, z: 500, level: 0 })).toBeNull();
    expect(nav.lastExpansions).toBe(0);
  });
});

describe('robot population', () => {
  it('scales with player count and difficulty', () => {
    const one = robotCounts(1, 'normal');
    const eight = robotCounts(8, 'normal');
    expect(eight.vacuumGroups).toBeGreaterThan(one.vacuumGroups);
    expect(eight.drones).toBeGreaterThan(one.drones);
    expect(robotCounts(8, 'hard').vacuumGroups).toBeGreaterThan(
      robotCounts(8, 'easy').vacuumGroups,
    );
    expect(one.mechs).toBe(1);
  });

  it('fills the mall at the start, more robots for more players, never near a player', () => {
    const small = newGame();
    small.addPlayer('p1');
    small.tick(TICK);
    const big = newGame();
    for (let i = 1; i <= 8; i++) big.addPlayer(`p${i}`);
    big.tick(TICK);
    expect(big.robots.count).toBeGreaterThan(small.robots.count);
    for (const kind of ROBOT_KINDS) {
      expect(small.robots.all.some((r) => r.kind === kind)).toBe(true);
    }
    const p = small.getPlayer('p1')!.state;
    for (const r of small.robots.all) {
      if (r.kind === 'mech' || r.kind === 'janitor') continue; // bosses stay at home
      expect(Math.hypot(r.move.x - p.x, r.move.y - p.y, r.move.z - p.z)).toBeGreaterThan(20);
    }
  });

  it('puts the Mall Cop Mech in the warehouse', () => {
    const game = newGame();
    game.addPlayer('p1');
    game.tick(TICK);
    const mech = game.robots.all.find((r) => r.kind === 'mech')!;
    const store = mechStore(game.layout);
    expect(store.floor).toBe(-1);
    expect(mech.move.x).toBeGreaterThan(store.minX);
    expect(mech.move.x).toBeLessThan(store.maxX);
    expect(mech.move.z).toBeGreaterThan(store.minZ);
    expect(mech.move.z).toBeLessThan(store.maxZ);
  });

  it('makes robots tougher on hard', () => {
    const easy = newGame('easy');
    const hard = newGame('hard');
    for (const g of [easy, hard]) {
      g.addPlayer('p1');
      g.tick(TICK);
    }
    const hp = (g: Game) => g.robots.all.find((r) => r.kind === 'mech')!.maxHp;
    expect(hp(hard)).toBeGreaterThan(hp(easy));
  });
});

describe('robot AI', () => {
  it('a vacuum that sees you chases you down and nibbles', () => {
    const game = emptyGame();
    game.addPlayer('p1');
    place(game, 'p1', -10, -4);
    const vac = robotAt(game, 'vacuum', -10, 3);
    let hurt = 0;
    run(game, 6, () => {
      for (const [, fb] of game.drainEvents().combat.feedback) hurt += fb.hurts.length;
    });
    expect(vac.targetId).toBe('p1');
    expect(Math.hypot(vac.move.x + 10, vac.move.z + 4)).toBeLessThan(1.6);
    expect(hurt).toBeGreaterThan(3);
    expect(game.getPlayer('p1')!.status.hp).toBeLessThan(100);
  });

  it('vacuums hunt as a pack: shoot one and its whole group comes', () => {
    const game = emptyGame();
    game.addPlayer('p1');
    place(game, 'p1', -10, -4);
    const a = robotAt(game, 'vacuum', -10, 10);
    // Two more in the same group (built like the real spawner does).
    const b = game.robots.spawnNear('vacuum', -9, 0, 14, 0)!;
    const c = game.robots.spawnNear('vacuum', -11, 0, 14, 0)!;
    Object.assign(b, { group: a.group });
    Object.assign(c, { group: a.group });
    a.move.yaw = Math.PI; // facing away; doesn't matter, they see all around (fov 360)...
    // ...but 14 m is beyond their 12 m sight. A punch-range hit gets them anyway:
    game.robots.hurt(a, 5, 'p1', 'Fists', 1);
    expect(a.targetId).toBe('p1');
    expect(b.targetId).toBe('p1');
    expect(c.targetId).toBe('p1');
  });

  it('a drone that spots you sounds the alarm and other robots come to look', () => {
    const game = emptyGame();
    game.addPlayer('p1');
    place(game, 'p1', 0, -4);
    const drone = robotAt(game, 'drone', 0, 4);
    drone.move.yaw = 0; // looking toward -Z, at the player
    const vac = robotAt(game, 'vacuum', 15, -4);
    const fx: string[] = [];
    run(game, 1, () => {
      for (const e of game.drainEvents().combat.fx) fx.push(e.k);
    });
    expect(fx).toContain('alarm');
    expect(drone.targetId).toBe('p1');
    // The vacuum 15 m away (beyond its own 12 m sight) heard the alarm.
    expect(['alert', 'chase', 'attack']).toContain(vac.state);
  });

  it('drones tase from a distance and slow you down', () => {
    const game = emptyGame();
    game.addPlayer('p1');
    place(game, 'p1', 0, -4);
    const drone = robotAt(game, 'drone', 0, 4);
    drone.move.yaw = 0;
    const zaps: boolean[] = [];
    run(game, 6, () => {
      for (const e of game.drainEvents().combat.fx) if (e.k === 'zap') zaps.push(e.hit);
    });
    expect(zaps.length).toBeGreaterThanOrEqual(3);
    expect(zaps.some((hit) => hit)).toBe(true);
    const p = game.getPlayer('p1')!;
    expect(p.status.hp).toBeLessThan(100);
    // It keeps its distance instead of flying into your face.
    expect(Math.hypot(drone.move.x - p.state.x, drone.move.z - p.state.z)).toBeGreaterThan(4);
  });

  it('a mannequin freezes while you look at it and moves when you look away', () => {
    const game = emptyGame();
    game.addPlayer('p1');
    // The player looks toward -Z; the mannequin is 12 m in front of them.
    place(game, 'p1', 0, -2, 0, 0);
    const man = robotAt(game, 'mannequin', 0, -14);
    const start = { x: man.move.x, z: man.move.z };
    run(game, 2);
    expect(man.watched).toBe(true);
    expect(Math.hypot(man.move.x - start.x, man.move.z - start.z)).toBeLessThan(0.05);
    // Turn around (yaw π = looking toward +Z).
    game.getPlayer('p1')!.state.yaw = Math.PI;
    run(game, 1);
    expect(man.watched).toBe(false);
    expect(Math.hypot(man.move.x - start.x, man.move.z - start.z)).toBeGreaterThan(3);
  });

  it('the Mech winds up, charges, hurts and knocks you back', () => {
    const game = emptyGame();
    game.addPlayer('p1');
    const store = mechStore(game.layout);
    const cx = (store.minX + store.maxX) / 2;
    const cz = (store.minZ + store.maxZ) / 2;
    const nav = game.nav;
    // Find two walkable spots in the store 9 m apart along X with a clear line.
    let spot: { x: number; z: number } | null = null;
    for (let dz = -6; dz <= 6 && !spot; dz++) {
      for (let dx = -6; dx <= 6 && !spot; dx++) {
        const x = cx + dx;
        const z = cz + dz;
        if (nav.lineWalkable(-1, x, z, x + 9, z)) spot = { x, z };
      }
    }
    expect(spot).not.toBeNull();
    const mech = game.robots.spawnNear('mech', spot!.x + 9, -5, spot!.z, Math.PI / 2)!;
    // spawnNear put it 4 m in front of (x+9) facing +X... just move it where we want it.
    Object.assign(mech.move, { x: spot!.x, z: spot!.z, yaw: -Math.PI / 2 });
    Object.assign(mech.home, {});
    place(game, 'p1', spot!.x + 9, spot!.z, -5, Math.PI / 2);
    const fx: string[] = [];
    let knocked = 0;
    run(game, 4, () => {
      for (const e of game.drainEvents().combat.fx) fx.push(e.k);
      knocked = Math.max(knocked, Math.hypot(game.getPlayer('p1')!.state.vx, 0));
    });
    expect(fx).toContain('windup');
    expect(game.getPlayer('p1')!.status.hp).toBeLessThan(100);
    expect(knocked).toBeGreaterThan(3);
  });

  it('robots follow you upstairs by escalator', () => {
    const game = emptyGame();
    game.addPlayer('p1');
    // Up on floor 1, by the top of the east escalators.
    place(game, 'p1', 26, 3, 5);
    const vac = robotAt(game, 'vacuum', 4, 4);
    expect(vac.move.y).toBe(0);
    // Hit it from upstairs: it knows where you are now and comes for you.
    game.robots.hurt(vac, 1, 'p1', 'Fists', 1);
    run(game, 12);
    expect(vac.move.y).toBeGreaterThan(4.9);
    const p = game.getPlayer('p1')!.state;
    expect(Math.hypot(vac.move.x - p.x, vac.move.z - p.z)).toBeLessThan(3);
  });

  it('a robot far from home walks back instead of flapping between chase and return', () => {
    const game = emptyGame();
    game.addPlayer('p1');
    const vac = robotAt(game, 'vacuum', 4, 9);
    // Its home is two floors up, and a player stands right in front of it.
    Object.assign(vac.home, { level: 2 });
    place(game, 'p1', 9, 9);
    const states: string[] = [];
    run(game, 3, () => {
      if (states.at(-1) !== vac.state) states.push(vac.state);
    });
    expect(states.length).toBeLessThan(5);
    expect(vac.targetId).toBeNull();
  });

  it('a drone alarm calls robots on its own floor only', () => {
    const game = emptyGame();
    game.addPlayer('p1');
    place(game, 'p1', 26, 9);
    const same = robotAt(game, 'vacuum', 42, 9);
    const above = robotAt(game, 'vacuum', 30, 9, 5);
    const drone = robotAt(game, 'drone', 26, 3);
    drone.move.yaw = Math.PI; // facing the player (+Z)
    let called = false;
    run(game, 1.5, () => {
      called ||= same.state === 'alert' || same.state === 'chase';
      expect(above.state === 'alert' && above.investigate?.level === 0).toBe(false);
    });
    expect(called).toBe(true);
  });

  it('robots ignore players with spawn protection', () => {
    const game = emptyGame();
    game.addPlayer('p1');
    place(game, 'p1', -10, -4);
    game.getPlayer('p1')!.combat.protectedUntil = 60_000;
    const vac = robotAt(game, 'vacuum', -10, 1);
    run(game, 3);
    expect(vac.targetId).toBeNull();
    expect(game.getPlayer('p1')!.status.hp).toBe(100);
  });

  it('a gunshot makes a vacuum come and look', () => {
    const game = emptyGame();
    game.addPlayer('p1');
    place(game, 'p1', -10, -4);
    const vac = robotAt(game, 'vacuum', 12, -4); // 22 m away: can't see, can hear
    game.noise(-10, 0, -4, 32);
    expect(vac.state).toBe('alert');
    expect(vac.investigate).not.toBeNull();
  });

  it('an EMP grenade shuts robots down for a moment', () => {
    const game = emptyGame();
    game.addPlayer('p1');
    place(game, 'p1', -10, -4);
    const vac = robotAt(game, 'vacuum', -10, 2);
    game.robots.stun(vac, 2);
    run(game, 1);
    expect(vac.state).toBe('stunned');
    expect(game.getPlayer('p1')!.status.hp).toBe(100);
  });
});

describe('fighting robots', () => {
  it('your shots destroy robots, which drop parts', () => {
    const game = emptyGame();
    game.addPlayer('p1');
    expect(game.give('p1', 'beam_rifle', 4).ok).toBe(true);
    const rifle = game.getPlayer('p1')!.inventory.items.find((i) => i.defId === 'beam_rifle')!;
    expect(game.equip('p1', rifle.uid, 'weapon1').ok).toBe(true);
    place(game, 'p1', -10, -4, 0, 0);
    const man = robotAt(game, 'mannequin', -10, -12);
    const before = game.loot.count;
    const hits: string[] = [];
    let kill = false;
    // Aim at the mannequin's chest (a little down and toward it).
    const yaw = yawToward(-10, -4, man.move.x, man.move.z);
    let seq = 1;
    run(game, 6, () => {
      game.queueInputs('p1', [
        { seq: seq++, moveX: 0, moveZ: 0, yaw, pitch: -0.03, buttons: BUTTON.FIRE },
        { seq: seq++, moveX: 0, moveZ: 0, yaw, pitch: -0.03, buttons: BUTTON.FIRE },
      ]);
      const fb = game.drainEvents().combat.feedback.get('p1');
      for (const h of fb?.hits ?? []) {
        hits.push(h.target);
        if (h.kill) kill = true;
      }
    });
    expect(hits).toContain('robot:mannequin');
    expect(kill).toBe(true);
    expect(man.hp).toBe(0);
    expect(game.robots.all.includes(man)).toBe(false);
    expect(game.loot.count).toBeGreaterThan(before);
    expect(game.scoreRows()[0]).toMatchObject({ id: 'p1', robots: 1, score: 60 });
  });

  it('the Mech drops Prototype or Quantum parts and makes the killfeed', () => {
    const game = emptyGame();
    game.robots.enabled = true; // let it queue a respawn
    game.addPlayer('p1');
    place(game, 'p1', -10, -4);
    const mech = robotAt(game, 'mech', -10, -14);
    const before = new Set(game.loot.all().map((w) => w.id));
    game.robots.hurt(mech, 100_000, 'p1', 'Beam Rifle', 4);
    const events = game.drainEvents();
    const dropped = game.loot.all().filter((w) => !before.has(w.id));
    expect(dropped).toHaveLength(3);
    for (const w of dropped) {
      expect(w.item.tier).toBeGreaterThanOrEqual(4);
      expect(getItemDef(w.item.defId)?.kind).toBe('part');
    }
    expect(events.combat.killfeed[0]?.victim).toBe(ROBOT_DEFS.mech.name);
    expect(events.combat.fx.some((e) => e.k === 'rdie')).toBe(true);
  });

  it('a robot that knocks you out is named in the killfeed', () => {
    const game = emptyGame();
    game.addPlayer('p1');
    place(game, 'p1', -10, -4);
    game.getPlayer('p1')!.status.hp = 3;
    robotAt(game, 'vacuum', -10, -2);
    let killer = '';
    run(game, 4, () => {
      for (const k of game.drainEvents().combat.killfeed) killer = k.killer;
    });
    expect(killer).toBe(ROBOT_DEFS.vacuum.name);
    expect(game.getPlayer('p1')!.combat.dead).not.toBeNull();
  });
});

describe('robots in snapshots and performance', () => {
  it('only sends robots within 70 m, as compact arrays', () => {
    const game = emptyGame();
    game.addPlayer('p1');
    place(game, 'p1', -60, -4);
    const near = robotAt(game, 'vacuum', -50, -4);
    robotAt(game, 'vacuum', 60, -4);
    const snap = game.snapshotFor('p1', 0, 1);
    expect(snap.robots).toHaveLength(1);
    const [id, kind, x, , z] = snap.robots[0]!;
    expect(id).toBe(near.id);
    expect(ROBOT_KINDS[kind]).toBe('vacuum');
    expect(Math.hypot(x - near.move.x, z - near.move.z)).toBeLessThan(0.02);
  });

  it('robots far from everyone think less often', () => {
    const game = newGame();
    game.addPlayer('p1');
    place(game, 'p1', 65, 30);
    game.tick(TICK);
    game.tick(TICK);
    expect(game.robots.stats.skipped).toBeGreaterThan(0);
  });

  it('a full mall of robots for 8 players takes a small part of the 33 ms tick', () => {
    const game = newGame('hard');
    for (let i = 1; i <= 8; i++) game.addPlayer(`p${i}`);
    run(game, 1);
    let total = 0;
    const ticks = 90;
    for (let i = 0; i < ticks; i++) {
      game.tick(TICK);
      total += game.robots.stats.lastTickMs;
    }
    expect(game.robots.count).toBeGreaterThan(20);
    expect(total / ticks).toBeLessThan(2);
  });
});

describe('robot cheats', () => {
  it('/robots off removes every robot and stops new ones; on brings them back', () => {
    const game = newGame();
    game.addPlayer('p1');
    game.tick(TICK);
    expect(game.robots.count).toBeGreaterThan(0);
    game.robotsMode('off');
    run(game, 6);
    expect(game.robots.count).toBe(0);
    game.robotsMode('on');
    game.tick(TICK);
    expect(game.robots.count).toBeGreaterThan(0);
  });

  it('/spawnRobot puts a robot in front of you', () => {
    const game = newGame();
    game.addPlayer('p1');
    place(game, 'p1', -10, -4);
    const before = game.robots.count;
    expect(game.spawnRobot('p1', 'mech').ok).toBe(true);
    expect(game.robots.count).toBe(before + 1);
  });
});

describe('fusing is noisy (spec 8.1, Phase 10)', () => {
  /** A vacuum 14 m from a workbench, out of its own sight range. */
  function fuseNear(fusing: boolean) {
    const game = emptyGame();
    game.addPlayer('p1');
    const bench = game.layout.workbenches[1]!;
    place(game, 'p1', bench.x, bench.maxZ + 0.7);
    const vacuum = robotAt(game, 'vacuum', bench.x + 14, bench.z + 1);
    for (const id of ['cpu', 'gpu']) game.give('p1', id, 2, 1);
    const before = Math.hypot(vacuum.move.x - bench.x, vacuum.move.z - bench.z);
    if (fusing) {
      const uids = game.getPlayer('p1')!.inventory.items.map((i) => i.uid);
      expect(game.startFusion('p1', bench.id, uids).ok).toBe(true);
    }
    run(game, 2.5);
    return before - Math.hypot(vacuum.move.x - bench.x, vacuum.move.z - bench.z);
  }

  it('a robot nearby comes to look', () => {
    expect(fuseNear(true)).toBeGreaterThan(4);
  });

  it('and does not without the noise', () => {
    expect(fuseNear(false)).toBeLessThan(3);
  });
});
