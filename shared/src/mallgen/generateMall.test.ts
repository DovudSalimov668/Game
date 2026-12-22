import { describe, expect, it } from 'vitest';
import { BUTTON, createMoveState, MOVEMENT, stepMovement, type MoveInput } from '../logic/movement';
import { canReachItem } from '../logic/pickup';
import { distanceToWorkbench, WORKBENCH_RANGE } from '../logic/workbench';
import { circleOverlapsRect, rectsOverlap } from '../physics/geometry';
import { generateMall, MALL } from './generateMall';
import { buildCollisionWorld } from './index';

// A few hand-picked seeds plus 25 numbered ones, so layout bugs that only
// show up for unlucky seeds get caught.
const SEEDS = [
  'overclock',
  'dushanbe',
  'samsa',
  '1',
  'a-much-longer-seed-string-123',
  ...Array.from({ length: 25 }, (_, i) => `fuzz-${i}`),
];

describe('generateMall', () => {
  it('is deterministic: the same seed builds exactly the same mall', () => {
    expect(generateMall('dushanbe')).toEqual(generateMall('dushanbe'));
  });

  it('different seeds build different malls', () => {
    const a = generateMall('dushanbe');
    const b = generateMall('samarkand');
    expect(a.stores.map((s) => s.name)).not.toEqual(b.stores.map((s) => s.name));
  });

  it.each(SEEDS)('seed "%s": every box has a positive size', (seed) => {
    const mall = generateMall(seed);
    for (const box of [...mall.solids, ...mall.decor]) {
      expect(box.maxX).toBeGreaterThan(box.minX);
      expect(box.maxY).toBeGreaterThan(box.minY);
      expect(box.maxZ).toBeGreaterThan(box.minZ);
    }
  });

  it.each(SEEDS)('seed "%s": stores fill both sides of every floor without overlapping', (seed) => {
    const mall = generateMall(seed);
    for (let floor = 0; floor < MALL.FLOORS; floor++) {
      for (const side of ['north', 'south'] as const) {
        const row = mall.stores.filter((s) => s.floor === floor && s.side === side);
        const width = row.reduce((sum, s) => sum + (s.maxX - s.minX), 0);
        // The food court takes the middle of one row (Phase 8).
        const foodCourt = floor === MALL.FOOD_COURT_FLOOR && side === 'north';
        expect(width).toBe(MALL.WIDTH - (foodCourt ? MALL.FOOD_COURT_HALF * 2 : 0));
        for (const s of row) {
          expect(s.maxX - s.minX).toBeGreaterThanOrEqual(12);
          expect(s.maxX - s.minX).toBeLessThan(24);
          expect(s.doorMaxX - s.doorMinX).toBeGreaterThanOrEqual(4);
          for (const other of row) if (other !== s) expect(rectsOverlap(s, other)).toBe(false);
        }
      }
    }
    // Store names are unique, so players can say "meet at ByteForge PC".
    const names = mall.stores.map((s) => s.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it.each(SEEDS)('seed "%s": spawn points are free, on solid ground, inside the mall', (seed) => {
    const mall = generateMall(seed);
    const world = buildCollisionWorld(mall);
    expect(mall.spawnPoints.length).toBeGreaterThanOrEqual(8);
    for (const spawn of mall.spawnPoints) {
      expect(Math.abs(spawn.x)).toBeLessThan(MALL.WIDTH / 2);
      expect(Math.abs(spawn.z)).toBeLessThan(MALL.DEPTH / 2);
      // Nothing overlaps the player's body at the spawn point.
      for (const box of world.boxes) {
        const bodyOverlap =
          circleOverlapsRect(spawn.x, spawn.z, MOVEMENT.RADIUS + 0.2, box) &&
          box.maxY > spawn.y + 0.01 &&
          box.minY < spawn.y + MOVEMENT.STAND_HEIGHT;
        expect(bodyOverlap).toBe(false);
      }
      // Standing there for a second keeps you at the same height (there is a floor).
      const state = createMoveState(spawn.x, spawn.y, spawn.z, spawn.yaw);
      for (let i = 0; i < 60; i++) stepMovement(state, idle(spawn.yaw), 1 / 60, world);
      expect(state.y).toBe(spawn.y);
      expect(state.grounded).toBe(true);
    }
  });

  it.each(SEEDS)('seed "%s": every escalator can be walked up to the next floor', (seed) => {
    const mall = generateMall(seed);
    const world = buildCollisionWorld(mall);
    const escalators = mall.ramps.filter((r) => r.kind !== 'stairs');
    // A pair on both sides, for each of the 4 steps from the basement to floor 3.
    expect(escalators.length).toBe(16);
    for (const ramp of escalators) {
      // Start 1.5 m in front of the low end, facing up the slope.
      const climbsTowardMinusX = ramp.ascending === -1;
      const startX = climbsTowardMinusX ? ramp.maxX + 1.5 : ramp.minX - 1.5;
      const z = (ramp.minZ + ramp.maxZ) / 2;
      const yaw = climbsTowardMinusX ? Math.PI / 2 : -Math.PI / 2;
      const state = createMoveState(startX, ramp.lowY, z, yaw);
      const pastTheTop = () =>
        climbsTowardMinusX ? state.x < ramp.minX - 0.8 : state.x > ramp.maxX + 0.8;
      // Stop at the top: the next escalator starts a few metres further on.
      for (let i = 0; i < 60 * 5 && !pastTheTop(); i++) {
        stepMovement(
          state,
          { moveX: 0, moveZ: 1, yaw, pitch: 0, buttons: BUTTON.SPRINT },
          1 / 60,
          world,
        );
      }
      expect(state.y).toBeCloseTo(ramp.highY, 5);
      expect(state.grounded).toBe(true);
      // ...and we really walked off the top onto the floor slab.
      if (climbsTowardMinusX) expect(state.x).toBeLessThan(ramp.minX);
      else expect(state.x).toBeGreaterThan(ramp.maxX);
    }
  });

  it.each(SEEDS)('seed "%s": you cannot fall from the upper floor into the atrium', (seed) => {
    const mall = generateMall(seed);
    const world = buildCollisionWorld(mall);
    // Run and jump from the upper walkway straight at the atrium opening (+Z).
    const x = (mall.atrium.minX + mall.atrium.maxX) / 2 + 3;
    const state = createMoveState(x, MALL.FLOOR_HEIGHT, -11, Math.PI);
    let lowest = state.y;
    const push: MoveInput = {
      moveX: 0,
      moveZ: 1,
      yaw: Math.PI,
      pitch: 0,
      buttons: BUTTON.JUMP | BUTTON.SPRINT,
    };
    for (let i = 0; i < 60 * 4; i++) {
      stepMovement(state, push, 1 / 60, world);
      lowest = Math.min(lowest, state.y);
    }
    // Let the last jump land.
    for (let i = 0; i < 60; i++) stepMovement(state, idle(Math.PI), 1 / 60, world);
    expect(lowest).toBeGreaterThanOrEqual(MALL.FLOOR_HEIGHT);
    // (We may end up standing on a bench, so only check we didn't fall.)
    expect(state.y).toBeGreaterThanOrEqual(MALL.FLOOR_HEIGHT);
    expect(state.z).toBeLessThan(mall.atrium.minZ);
  });

  it('every store has a sign that fits on its front', () => {
    const mall = generateMall('overclock');
    expect(mall.signs.length).toBe(mall.stores.length);
    for (const sign of mall.signs) {
      expect(sign.text.length).toBeGreaterThan(0);
      expect(sign.width / sign.height).toBeCloseTo(8);
    }
  });

  it.each(SEEDS)('seed "%s": loot spots are free, spread over all zones, and reachable', (seed) => {
    const mall = generateMall(seed);
    const world = buildCollisionWorld(mall);
    expect(mall.lootSpots.length).toBeGreaterThan(200);
    const zones = new Set<string>(mall.lootSpots.map((s) => s.zone));
    expect(zones.has('pc')).toBe(true);
    expect(zones.has('supermarket')).toBe(true);
    for (const zone of ['tandoor', 'kazan', 'grill', 'noodles', 'chaikhana', 'warehouse'])
      expect(zones.has(zone), zone).toBe(true);
    mall.lootSpots.forEach((spot, index) => {
      expect(spot.id).toBe(index);
      expect(spot.y).toBeGreaterThanOrEqual(spot.floor * MALL.FLOOR_HEIGHT);
      // The item (about 0.36 m wide, 0.4 m tall) must not be inside anything.
      const item = {
        minX: spot.x - 0.18,
        minZ: spot.z - 0.18,
        maxX: spot.x + 0.18,
        maxZ: spot.z + 0.18,
      };
      for (const box of world.queryBoxes(item, [])) {
        const overlapsY = spot.y + 0.01 < box.maxY && spot.y + 0.4 > box.minY;
        expect(overlapsY && rectsOverlap(item, box), `spot ${spot.id} is inside a box`).toBe(false);
      }
      // Somewhere near it, a standing player fits and can reach it.
      const feet = spot.floor * MALL.FLOOR_HEIGHT;
      const eye = feet + MOVEMENT.STAND_HEIGHT - MOVEMENT.EYE_BELOW_TOP;
      let reachable = false;
      for (let r = 0.8; r <= 1.61 && !reachable; r += 0.4) {
        for (let a = 0; a < 16 && !reachable; a++) {
          const angle = (a / 16) * Math.PI * 2;
          const px = spot.x + Math.cos(angle) * r;
          const pz = spot.z + Math.sin(angle) * r;
          const r2 = MOVEMENT.RADIUS;
          const area = { minX: px - r2, minZ: pz - r2, maxX: px + r2, maxZ: pz + r2 };
          const blocked = world
            .queryBoxes(area, [])
            .some(
              (s) =>
                s.maxY > feet + MOVEMENT.STEP_HEIGHT &&
                s.minY < feet + MOVEMENT.STAND_HEIGHT &&
                circleOverlapsRect(px, pz, MOVEMENT.RADIUS, s),
            );
          if (!blocked && canReachItem(world, px, eye, pz, spot.x, spot.y, spot.z)) {
            reachable = true;
          }
        }
      }
      expect(reachable, `spot ${spot.id} (${spot.surface}) can't be reached`).toBe(true);
    });
  });
});

describe('Fusion Workbenches (Phase 4)', () => {
  it.each(SEEDS)('seed "%s": benches stand free and you can walk up to each one', (seed) => {
    const mall = generateMall(seed);
    const world = buildCollisionWorld(mall);
    expect(mall.workbenches.filter((b) => b.place === 'atrium')).toHaveLength(2);
    const repairShops = mall.stores.filter((s) => s.zone === 'repair');
    // Phase 10: and one in the basement warehouse (spec 8.1).
    expect(mall.workbenches.filter((b) => b.place === 'warehouse')).toHaveLength(1);
    expect(mall.workbenches).toHaveLength(2 + repairShops.length + 1);
    for (const bench of mall.workbenches) {
      // Nothing else overlaps the table (except the floor slab under it).
      for (const box of mall.solids) {
        if (box.kind === 'slab' || box.kind === 'workbench' || box.hidden) continue;
        const overlapsY = box.maxY > bench.minY + 0.01 && box.minY < bench.maxY;
        expect(
          overlapsY && rectsOverlap(box, bench),
          `${box.kind} overlaps bench ${bench.id}`,
        ).toBe(false);
      }
      // Somewhere within reach there's room to stand.
      const feet = bench.minY;
      let standable = false;
      for (let r = 0.5; r <= WORKBENCH_RANGE && !standable; r += 0.3) {
        for (let a = 0; a < 24 && !standable; a++) {
          const angle = (a / 24) * Math.PI * 2;
          const px = bench.x + Math.cos(angle) * (1.2 + r);
          const pz = bench.z + Math.sin(angle) * (0.6 + r);
          if (distanceToWorkbench(bench, px, pz) > WORKBENCH_RANGE - 0.1) continue;
          const area = { minX: px - 0.4, minZ: pz - 0.4, maxX: px + 0.4, maxZ: pz + 0.4 };
          const blocked = world
            .queryBoxes(area, [])
            .some(
              (s) =>
                s.maxY > feet + MOVEMENT.STEP_HEIGHT &&
                s.minY < feet + MOVEMENT.STAND_HEIGHT &&
                circleOverlapsRect(px, pz, MOVEMENT.RADIUS, s),
            );
          if (!blocked) standable = true;
        }
      }
      expect(standable, `no room to stand at bench ${bench.id} (${bench.place})`).toBe(true);
    }
  });

  it('adding workbenches did not move anything from Phases 1-3', () => {
    const mall = generateMall('overclock');
    // Same loot spots and stores as before: benches use no random numbers.
    expect(mall.lootSpots.length).toBeGreaterThan(300);
    const withoutBenches = mall.solids.filter((s) => s.kind !== 'workbench');
    expect(withoutBenches.length).toBe(mall.solids.length - mall.workbenches.length);
    // Phase 8 added floors above and below, but the first stores are the same as ever.
    expect(mall.stores.slice(0, 3).map((s) => s.name)).toEqual(FIRST_STORES);
  });
});

/** The first ground-floor stores of seed "overclock" since Phase 1. */
const FIRST_STORES = ['BassForge Audio', 'Photonix Power', 'KoolBox Appliances'];

function idle(yaw: number): MoveInput {
  return { moveX: 0, moveZ: 0, yaw, pitch: 0, buttons: 0 };
}
