import { getItemDef, mulberry32, type ItemInstance } from '@overclock/shared';
import { describe, expect, it } from 'vitest';
import { Game } from './Game';

const SETTINGS = { seed: 'overclock', matchMinutes: 10, difficulty: 'normal' } as const;

function newGame(seed = 7): Game {
  let n = seed;
  return new Game(SETTINGS, 0, mulberry32(42), {
    fusionSeed: () => n++,
    nameOf: () => 'Dovud',
    robots: false,
  });
}

/** Puts the player right next to workbench `benchId`. */
function standAtBench(game: Game, id: string, benchId = 0): void {
  const bench = game.layout.workbenches[benchId]!;
  const player = game.getPlayer(id)!;
  // In front of the table, on the side facing the middle of the mall (z toward 0).
  const z = bench.z > 0 ? bench.minZ - 0.6 : bench.maxZ + 0.6;
  Object.assign(player.state, { x: bench.x, y: bench.minY, z, grounded: true });
}

function giveParts(game: Game, id: string, ids: string[], tier = 3): string[] {
  for (const defId of ids) expect(game.give(id, defId, tier, 1).ok).toBe(true);
  game.drainEvents();
  const items = game.getPlayer(id)!.inventory.items;
  return items.filter((i) => getItemDef(i.defId)?.kind === 'part').map((i) => i.uid);
}

function runFor(game: Game, seconds: number): void {
  for (let t = 0; t < seconds; t += 0.1) game.tick(0.1);
}

describe('Game fusion', () => {
  it('the mall has workbenches in the atrium and in repair shops', () => {
    const game = newGame();
    const places = game.layout.workbenches.map((b) => b.place);
    expect(places.filter((p) => p === 'atrium')).toHaveLength(2);
    expect(game.layout.workbenches.length).toBeGreaterThanOrEqual(2);
  });

  it('fuses 3 parts after the channel: parts gone, one new item, result only at the end', () => {
    const game = newGame();
    game.addPlayer('p1');
    const uids = giveParts(game, 'p1', ['cpu', 'gpu', 'lens']);
    standAtBench(game, 'p1');
    expect(game.startFusion('p1', 0, uids)).toEqual({ ok: true });
    let events = game.drainEvents();
    expect(events.fusionEvents).toHaveLength(1);
    const started = events.fusionEvents[0]!.payload;
    expect(started.state).toBe('started');
    // The "started" message carries no hint of the result.
    expect(JSON.stringify(started)).not.toContain('fused');
    expect(game.snapshotFor('p1', 0, 0).benches).toEqual([0]);

    runFor(game, 1);
    expect(game.drainEvents().fusionEvents).toHaveLength(0); // still spinning
    runFor(game, 6);
    events = game.drainEvents();
    const done = events.fusionEvents.find((e) => e.payload.state === 'done');
    expect(done).toBeDefined();
    const items = game.getPlayer('p1')!.inventory.items;
    expect(items.some((i) => uids.includes(i.uid))).toBe(false);
    expect(items).toHaveLength(1);
    expect(items[0]!.fused).toBeDefined();
    expect(items[0]!.fused!.parts.map((p) => p.defId).sort()).toEqual(['cpu', 'gpu', 'lens']);
    expect(events.inventories).toContain('p1');
  });

  it('other players see a "fusing" flag while you work at a bench (Phase 7)', () => {
    const game = newGame();
    game.addPlayer('p1');
    game.addPlayer('p2');
    const uids = giveParts(game, 'p1', ['cpu', 'gpu']);
    standAtBench(game, 'p1');
    // p2 stands close by, so p1 is inside p2's snapshots.
    const p1 = game.getPlayer('p1')!.state;
    Object.assign(game.getPlayer('p2')!.state, { x: p1.x + 2, y: p1.y, z: p1.z });
    const fusingSeenBy = (id: string) =>
      game.snapshotFor(id, 0, 0).players.find((p) => p.id === 'p1')?.fus;

    expect(fusingSeenBy('p2')).toBe(false);
    expect(game.startFusion('p1', 0, uids)).toEqual({ ok: true });
    expect(fusingSeenBy('p2')).toBe(true);
    runFor(game, 7);
    expect(fusingSeenBy('p2')).toBe(false);
  });

  it('taking damage cancels the fusion and keeps the parts', () => {
    const game = newGame();
    game.addPlayer('p1');
    const uids = giveParts(game, 'p1', ['cpu', 'gpu']);
    standAtBench(game, 'p1');
    game.startFusion('p1', 0, uids);
    runFor(game, 1);
    game.hurt('p1', 10);
    runFor(game, 6);
    const events = game.drainEvents();
    expect(events.fusionEvents.map((e) => e.payload.state)).toEqual(['started', 'cancelled']);
    const items = game.getPlayer('p1')!.inventory.items.map((i) => i.uid);
    expect(items.sort()).toEqual([...uids].sort());
  });

  it('walking away cancels it too', () => {
    const game = newGame();
    game.addPlayer('p1');
    const uids = giveParts(game, 'p1', ['cpu', 'gpu']);
    standAtBench(game, 'p1');
    game.startFusion('p1', 0, uids);
    game.getPlayer('p1')!.state.x += 10;
    game.tick(0.1);
    const states = game.drainEvents().fusionEvents.map((e) => e.payload.state);
    expect(states).toEqual(['started', 'cancelled']);
  });

  it('refuses far away, a busy bench, bad parts, and parts you do not own', () => {
    const game = newGame();
    game.addPlayer('p1');
    game.addPlayer('p2');
    const mine = giveParts(game, 'p1', ['cpu', 'gpu', 'lens', 'psu', 'ssd']);
    const theirs = giveParts(game, 'p2', ['cpu', 'gpu']);
    // Not at a bench.
    expect(game.startFusion('p1', 0, mine.slice(0, 2)).ok).toBe(false);
    standAtBench(game, 'p1');
    // 1 part, 5 parts, duplicates, a bench that doesn't exist, someone else's parts.
    expect(game.startFusion('p1', 0, mine.slice(0, 1)).ok).toBe(false);
    expect(game.startFusion('p1', 0, mine).ok).toBe(false);
    expect(game.startFusion('p1', 0, [mine[0]!, mine[0]!]).ok).toBe(false);
    expect(game.startFusion('p1', 99, mine.slice(0, 2)).ok).toBe(false);
    expect(game.startFusion('p1', 0, theirs).ok).toBe(false);
    // Food can't be fused.
    game.give('p1', 'samsa', undefined, 1);
    const samsa = game.getPlayer('p1')!.inventory.items.find((i) => i.defId === 'samsa')!;
    expect(game.startFusion('p1', 0, [mine[0]!, samsa.uid]).ok).toBe(false);
    // Busy bench.
    expect(game.startFusion('p1', 0, mine.slice(0, 2)).ok).toBe(true);
    standAtBench(game, 'p2');
    expect(game.startFusion('p2', 0, theirs)).toMatchObject({ ok: false });
  });

  it('locked parts cannot be dropped while fusing', () => {
    const game = newGame();
    game.addPlayer('p1');
    const uids = giveParts(game, 'p1', ['cpu', 'gpu']);
    standAtBench(game, 'p1');
    game.startFusion('p1', 0, uids);
    expect(game.drop('p1', uids[0]!, 1).ok).toBe(false);
  });

  it('/luck makes the next fusion a jackpot, announced to everyone', () => {
    const game = newGame();
    game.addPlayer('p1');
    const uids = giveParts(game, 'p1', ['cpu', 'gpu']);
    standAtBench(game, 'p1');
    game.luck('p1');
    game.startFusion('p1', 0, uids);
    runFor(game, 7);
    const events = game.drainEvents();
    expect(events.jackpots).toHaveLength(1);
    expect(events.jackpots[0]).toMatchObject({ playerName: 'Dovud', benchId: 0 });
    const item = game.getPlayer('p1')!.inventory.items[0]!;
    expect(item.fused?.jackpot).toBe(true);
  });

  it('disassembles a fused item into 1-2 parts, and rerolls affixes for one part', () => {
    const game = newGame();
    game.addPlayer('p1');
    const uids = giveParts(game, 'p1', ['cpu', 'gpu', 'lens', 'psu'], 4);
    standAtBench(game, 'p1');
    game.startFusion('p1', 0, uids);
    runFor(game, 7);
    game.drainEvents();
    const player = game.getPlayer('p1')!;
    const fused = player.inventory.items[0]!;

    // Reroll: pay with a part.
    game.give('p1', 'ssd', 3, 1);
    const payment = player.inventory.items.find((i) => i.defId === 'ssd')!;
    const before: ItemInstance = structuredClone(fused);
    expect(game.reroll('p1', 0, fused.uid, payment.uid)).toEqual({ ok: true });
    expect(player.inventory.items.find((i) => i.uid === payment.uid)).toBeUndefined();
    const after = player.inventory.items.find((i) => i.uid === fused.uid)!;
    expect(after.fused!.serial).toBe(before.fused!.serial);
    expect(after.fused!.baseStats).toEqual(before.fused!.baseStats);

    // Disassemble.
    expect(game.disassembleItem('p1', 0, fused.uid)).toEqual({ ok: true });
    const left = player.inventory.items;
    expect(left.find((i) => i.uid === fused.uid)).toBeUndefined();
    expect(left.length).toBeGreaterThanOrEqual(1);
    expect(left.length).toBeLessThanOrEqual(2);
    for (const p of left) expect(getItemDef(p.defId)?.kind).toBe('part');
  });

  it('a maker in the backpack makes food on its timer', () => {
    const game = newGame();
    game.addPlayer('p1');
    const player = game.getPlayer('p1')!;
    const samovar: ItemInstance = {
      uid: 'iz1',
      defId: 'samovar',
      tier: 3,
      count: 1,
      fused: {
        name: 'Test Samovar',
        category: 'maker',
        brand: 'Chillwerk',
        baseStats: { produceEvery: 30 },
        stats: { produceEvery: 30 },
        affixes: [],
        serial: 'OC-0000-0000',
        power: 0.5,
        parts: [],
        jackpot: false,
        weight: 3.5,
        produces: 'green_tea',
      },
    };
    player.inventory.items.push(samovar);
    runFor(game, 29);
    expect(player.inventory.items.filter((i) => i.defId === 'green_tea')).toHaveLength(0);
    runFor(game, 2);
    expect(player.inventory.items.filter((i) => i.defId === 'green_tea')).toHaveLength(1);
    expect(game.drainEvents().itemEvents.some((e) => e.payload.kind === 'made')).toBe(true);
  });

  it('two fusions with the same parts but different seeds give different items', () => {
    const results = new Set<string>();
    for (const seed of [1, 2, 3, 4]) {
      const game = newGame(seed * 1000);
      game.addPlayer('p1');
      const uids = giveParts(game, 'p1', ['cpu', 'gpu', 'lens']);
      standAtBench(game, 'p1');
      game.startFusion('p1', 0, uids);
      runFor(game, 7);
      results.add(game.getPlayer('p1')!.inventory.items[0]!.fused!.serial);
    }
    expect(results.size).toBe(4);
  });
});
