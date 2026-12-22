import {
  canReachItem,
  circleOverlapsRect,
  eyeHeight,
  getItemDef,
  MOVEMENT,
  mulberry32,
  type WorldItem,
} from '@overclock/shared';
import { describe, expect, it } from 'vitest';
import { Game } from './Game';

const SETTINGS = { seed: 'overclock', matchMinutes: 10, difficulty: 'normal' } as const;

function newGame(): Game {
  return new Game(SETTINGS, 0, mulberry32(42), { robots: false });
}

/** Teleports player `id` to a free standing spot from which `target` can be grabbed. */
function standNear(game: Game, id: string, target: WorldItem): void {
  const player = game.getPlayer(id)!;
  const floorY = Math.floor(target.y / 5) * 5;
  for (let r = 0.8; r <= 1.61; r += 0.4) {
    for (let a = 0; a < 16; a++) {
      const x = target.x + Math.cos((a / 16) * Math.PI * 2) * r;
      const z = target.z + Math.sin((a / 16) * Math.PI * 2) * r;
      const area = { minX: x - 0.4, minZ: z - 0.4, maxX: x + 0.4, maxZ: z + 0.4 };
      const blocked = game.world
        .queryBoxes(area, [])
        .some(
          (b) =>
            b.maxY > floorY + MOVEMENT.STEP_HEIGHT &&
            b.minY < floorY + MOVEMENT.STAND_HEIGHT &&
            circleOverlapsRect(x, z, MOVEMENT.RADIUS, b),
        );
      if (blocked) continue;
      Object.assign(player.state, { x, y: floorY, z, grounded: true, crouching: false });
      const s = player.state;
      if (canReachItem(game.world, x, floorY + eyeHeight(s), z, target.x, target.y, target.z)) {
        return;
      }
    }
  }
  throw new Error(`no place to stand near item ${target.id}`);
}

function findItem(game: Game, test: (w: WorldItem) => boolean): WorldItem {
  const found = game.loot.all().find(test);
  if (!found) throw new Error('no such item in this mall');
  return found;
}

const isPart = (w: WorldItem) => getItemDef(w.item.defId)?.kind === 'part';

describe('Game items', () => {
  it('fills about 55% of the loot spots at the start', () => {
    const game = newGame();
    const ratio = game.loot.count / game.layout.lootSpots.length;
    expect(ratio).toBeGreaterThan(0.45);
    expect(ratio).toBeLessThan(0.65);
  });

  it('picks up an item in reach: it leaves the world and lands in the backpack', () => {
    const game = newGame();
    game.addPlayer('p1');
    const target = findItem(game, isPart);
    standNear(game, 'p1', target);
    expect(game.pickup('p1', target.id)).toEqual({ ok: true });
    expect(game.loot.get(target.id)).toBeUndefined();
    expect(game.inventoryPayload('p1')!.items.map((i) => i.uid)).toContain(target.item.uid);
    const events = game.drainEvents();
    expect(events.inventories).toEqual(['p1']);
    expect(events.world?.removed).toContain(target.id);
    expect(events.itemEvents[0]).toMatchObject({ playerId: 'p1', payload: { kind: 'pickup' } });
  });

  it('refuses items out of reach (a hacked client sending any item id)', () => {
    const game = newGame();
    const spawn = game.addPlayer('p1');
    const far = findItem(game, (w) => Math.hypot(w.x - spawn.x, w.z - spawn.z) > 20);
    expect(game.pickup('p1', far.id)).toMatchObject({ ok: false, reason: 'Too far away.' });
    expect(game.loot.get(far.id)).toBeDefined();
  });

  it('refuses items behind a wall even when they are close', () => {
    const game = newGame();
    game.addPlayer('p1');
    const target = findItem(game, isPart);
    standNear(game, 'p1', target);
    // Put a wall between us: the same spot, but with a fake solid box in the way.
    const p = game.getPlayer('p1')!.state;
    const midX = (p.x + target.x) / 2;
    const midZ = (p.z + target.z) / 2;
    const wall = {
      minX: midX - 0.05,
      maxX: midX + 0.05,
      minY: -1,
      maxY: 10,
      minZ: midZ - 0.05,
      maxZ: midZ + 0.05,
    };
    const realQuery = game.world.queryBoxes.bind(game.world);
    game.world.queryBoxes = (area, out) => {
      realQuery(area, out);
      out.push(wall);
      return out;
    };
    expect(game.pickup('p1', target.id)).toMatchObject({ ok: false });
  });

  it('only the first of two players gets the same item', () => {
    const game = newGame();
    game.addPlayer('p1');
    game.addPlayer('p2');
    const target = findItem(game, isPart);
    standNear(game, 'p1', target);
    standNear(game, 'p2', target);
    expect(game.pickup('p1', target.id).ok).toBe(true);
    expect(game.pickup('p2', target.id)).toMatchObject({
      ok: false,
      reason: 'Someone was faster.',
    });
  });

  it('refuses items that would go over 30 kg and leaves them on the shelf', () => {
    const game = newGame();
    game.addPlayer('p1');
    expect(game.give('p1', 'compressor', 1, 4).ok).toBe(true); // 28 kg
    const heavy = findItem(game, (w) => (getItemDef(w.item.defId)?.weight ?? 0) > 2);
    standNear(game, 'p1', heavy);
    const result = game.pickup('p1', heavy.id);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain('Too heavy');
    expect(game.loot.get(heavy.id)).toBeDefined();
  });

  it('respawns a spot after its timer, rarer items more slowly', () => {
    const game = newGame();
    game.addPlayer('p1');
    const target = findItem(game, (w) => isPart(w) && w.item.tier === 1);
    standNear(game, 'p1', target);
    game.pickup('p1', target.id);
    game.drainEvents();
    const near = (w: WorldItem) => w.x === target.x && w.y === target.y && w.z === target.z;
    game.tick(1 / 30, 59_000);
    expect(game.loot.all().some(near)).toBe(false);
    game.tick(1 / 30, 61_000);
    expect(game.loot.all().some(near)).toBe(true);
    expect(game.drainEvents().world?.added.some(near)).toBe(true);
  });

  it('drops items in front of the player for anyone to take, and they expire', () => {
    const game = newGame();
    game.addPlayer('p1');
    game.give('p1', 'non', undefined, 5);
    const stack = game.inventoryPayload('p1')!.items[0]!;
    expect(stack.count).toBe(5);
    expect(game.drop('p1', stack.uid, 2).ok).toBe(true);
    expect(game.inventoryPayload('p1')!.items[0]!.count).toBe(3);
    const dropped = game.drainEvents().world!.added[0]!;
    expect(dropped.item).toMatchObject({ defId: 'non', count: 2 });
    const p = game.getPlayer('p1')!.state;
    expect(Math.hypot(dropped.x - p.x, dropped.z - p.z)).toBeLessThan(1.3);
    game.tick(1 / 30, 181_000);
    expect(game.loot.get(dropped.id)).toBeUndefined();
  });

  it('refuses to drop what you do not have, or more than you have', () => {
    const game = newGame();
    game.addPlayer('p1');
    game.give('p1', 'samsa');
    const uid = game.inventoryPayload('p1')!.items[0]!.uid;
    expect(game.drop('p1', 'i999', 1).ok).toBe(false);
    expect(game.drop('p1', uid, 2).ok).toBe(false);
    expect(game.inventoryPayload('p1')!.items).toHaveLength(1);
  });

  it('eating takes time: chocolate milk is used up after 0.8 s and then heals over 4 s', () => {
    const game = newGame();
    game.addPlayer('p1');
    game.give('p1', 'chocolate_milk');
    game.hurt('p1', 60);
    const uid = game.inventoryPayload('p1')!.items[0]!.uid;
    expect(game.use('p1', uid).ok).toBe(true);
    let now = 0;
    const run = (seconds: number) => {
      for (let i = 0; i < seconds * 30; i++) game.tick(1 / 30, (now += 1000 / 30));
    };
    run(0.5);
    expect(game.inventoryPayload('p1')!.items).toHaveLength(1);
    expect(game.getPlayer('p1')!.state.speedMul).toBeCloseTo(0.85, 5);
    run(0.5);
    expect(game.inventoryPayload('p1')!.items).toHaveLength(0);
    expect(game.snapshotFor('p1', now, 0).you!.status.effects[0]).toMatchObject({
      source: 'chocolate_milk',
    });
    run(4.2);
    expect(game.snapshotFor('p1', now, 0).you!.status.hp).toBeCloseTo(80, 0);
    expect(game.getPlayer('p1')!.state.speedMul).toBe(1);
  });

  it('damage interrupts eating, and the food is kept', () => {
    const game = newGame();
    game.addPlayer('p1');
    game.give('p1', 'plov');
    const uid = game.inventoryPayload('p1')!.items[0]!.uid;
    game.use('p1', uid);
    game.tick(1 / 30, 1000);
    game.hurt('p1', 10);
    game.tick(1 / 30, 5000);
    expect(game.inventoryPayload('p1')!.items).toHaveLength(1);
    expect(game.snapshotFor('p1', 5000, 0).you!.status.using).toBeNull();
  });

  it('kompot makes you move faster, and the speed is part of the predicted state', () => {
    const game = newGame();
    game.addPlayer('p1');
    game.give('p1', 'kompot');
    game.use('p1', game.inventoryPayload('p1')!.items[0]!.uid);
    for (let t = 0; t <= 1000; t += 1000 / 30) game.tick(1 / 30, t);
    expect(game.snapshotFor('p1', 1000, 0).you!.state.speedMul).toBeCloseTo(1.3, 5);
  });

  it('cannot eat parts, and /give refuses unknown items', () => {
    const game = newGame();
    game.addPlayer('p1');
    game.give('p1', 'gpu', 3);
    const uid = game.inventoryPayload('p1')!.items[0]!.uid;
    expect(game.use('p1', uid).ok).toBe(false);
    expect(game.give('p1', 'quantum_toaster')).toMatchObject({ ok: false });
  });

  it("shows eating to other players and hides nobody else's buffs", () => {
    const game = newGame();
    game.addPlayer('p1');
    game.addPlayer('p2');
    game.give('p1', 'samsa');
    game.use('p1', game.inventoryPayload('p1')!.items[0]!.uid);
    const seenByP2 = game.snapshotFor('p2', 0, 0);
    const p1 = seenByP2.players.find((p) => p.id === 'p1');
    if (p1) expect(p1.using).toBe(true);
    expect(JSON.stringify(seenByP2.players)).not.toContain('effects');
  });

  it('the /tp cheat moves you, but never into a wall', () => {
    const game = newGame();
    const spawn = game.addPlayer('p1');
    const wall = game.layout.solids.find((s) => s.kind === 'wall')!;
    const inWall = game.teleport(
      'p1',
      (wall.minX + wall.maxX) / 2,
      wall.minY,
      (wall.minZ + wall.maxZ) / 2,
    );
    expect(inWall.ok).toBe(false);
    expect(game.getPlayer('p1')!.state.x).toBe(spawn.x);
    expect(game.teleport('p1', spawn.x + 1, 0, spawn.z).ok).toBe(true);
    expect(game.getPlayer('p1')!.state.x).toBe(spawn.x + 1);
  });
});
