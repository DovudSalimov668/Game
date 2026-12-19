import { describe, expect, it } from 'vitest';
import { CollisionWorld, boxesOverlap } from '../logic/collision';
import {
  MOVEMENT,
  NO_INPUT,
  createMoveState,
  playerBox,
  stepMovement,
  type MoveInput,
  type MoveState,
} from '../logic/movement';
import { seedFromString } from '../rng';
import { MALL, floorAtHeight, floorY } from './config';
import { generateMall } from './generateMall';
import { storeAt } from './query';
import { rectContainsPoint } from './rects';
import type { MallLayout } from './types';

const SEEDS = [seedFromString('overclock'), 1, 2, 3, 42, 1337, 0xdeadbeef];

function worldOf(layout: MallLayout): CollisionWorld {
  return new CollisionWorld(layout.colliders, layout.ramps);
}

function walk(world: CollisionWorld, start: MoveState, input: MoveInput, seconds: number) {
  let s = start;
  for (let i = 0; i < Math.round(seconds * 60); i++) s = stepMovement(s, input, 1 / 60, world);
  return s;
}

function standingAt(x: number, y: number, z: number): MoveState {
  return { ...createMoveState(x, y, z), onGround: true };
}

/** Yaw values for walking along the world axes (forward = (-sin yaw, -cos yaw)). */
const YAW = {
  towardPlusX: -Math.PI / 2,
  towardMinusX: Math.PI / 2,
  towardPlusZ: Math.PI,
  towardMinusZ: 0,
};

describe('generateMall: determinism', () => {
  it('builds the identical mall from the same seed', () => {
    expect(generateMall(12345)).toEqual(generateMall(12345));
  });

  it('builds different malls from different seeds', () => {
    const a = generateMall(1).stores.map((s) => `${s.zone}:${s.name}`);
    const b = generateMall(2).stores.map((s) => `${s.zone}:${s.name}`);
    expect(a).not.toEqual(b);
  });
});

describe.each(SEEDS)('generateMall invariants (seed %i)', (seed) => {
  const layout = generateMall(seed);

  it('produces valid, finite colliders', () => {
    expect(layout.colliders.length).toBeGreaterThan(100);
    for (const b of layout.colliders) {
      for (const v of [b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ]) {
        expect(Number.isFinite(v)).toBe(true);
      }
      expect(b.minX < b.maxX && b.minY < b.maxY && b.minZ < b.maxZ).toBe(true);
    }
  });

  it('gives every store a unique name', () => {
    const names = layout.stores.map((s) => s.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('fills each store row wall to wall without gaps or overlaps', () => {
    for (let floor = 0; floor < MALL.floorCount; floor++) {
      for (const side of ['north', 'south'] as const) {
        const row = layout.stores
          .filter((s) => s.floor === floor && s.side === side)
          .sort((a, b) => a.interior.minX - b.interior.minX);
        expect(row.length).toBeGreaterThanOrEqual(5);
        expect(row[0]!.interior.minX).toBeCloseTo(-MALL.halfLength + MALL.wallThickness);
        expect(row[row.length - 1]!.interior.maxX).toBeCloseTo(
          MALL.halfLength - MALL.wallThickness,
        );
        for (let i = 1; i < row.length; i++) {
          expect(row[i]!.interior.minX - row[i - 1]!.interior.maxX).toBeCloseTo(MALL.wallThickness);
        }
        for (const store of row) {
          const width = store.interior.maxX - store.interior.minX;
          expect(width).toBeGreaterThanOrEqual(MALL.storeWidth.min - MALL.wallThickness - 1e-6);
        }
      }
    }
  });

  it('puts every entrance inside its storefront', () => {
    for (const store of layout.stores) {
      if (!store.entrance) continue;
      expect(store.entrance.minX).toBeGreaterThan(store.interior.minX);
      expect(store.entrance.maxX).toBeLessThan(store.interior.maxX);
      expect(store.entrance.maxX - store.entrance.minX).toBeCloseTo(MALL.doorWidth);
    }
  });

  it('keeps fixtures inside their store and apart from each other', () => {
    for (const fixture of layout.fixtures) {
      const store = storeAt(
        layout,
        (fixture.box.minX + fixture.box.maxX) / 2,
        fixture.box.minY,
        (fixture.box.minZ + fixture.box.maxZ) / 2,
      );
      expect(store).not.toBeNull();
      expect(store!.zone).toBe(fixture.zone);
      expect(fixture.box.minX).toBeGreaterThanOrEqual(store!.interior.minX);
      expect(fixture.box.maxX).toBeLessThanOrEqual(store!.interior.maxX);
    }
    for (let i = 0; i < layout.fixtures.length; i++) {
      for (let j = i + 1; j < layout.fixtures.length; j++) {
        expect(boxesOverlap(layout.fixtures[i]!.box, layout.fixtures[j]!.box)).toBe(false);
      }
    }
  });

  it('places spawn points in free space with ground underneath', () => {
    const world = worldOf(layout);
    expect(layout.spawnPoints.length).toBeGreaterThanOrEqual(8);
    for (const sp of layout.spawnPoints) {
      expect(world.overlapsAny(playerBox(sp.x, sp.y, sp.z, MOVEMENT.standHeight))).toBe(false);
      const settled = walk(world, createMoveState(sp.x, sp.y + 0.05, sp.z), NO_INPUT, 0.5);
      expect(settled.onGround).toBe(true);
      expect(settled.y).toBeCloseTo(sp.y, 4);
    }
  });

  it('lets a player walk into every open store from the corridor', () => {
    const world = worldOf(layout);
    for (const store of layout.stores) {
      if (!store.entrance) continue;
      const x = (store.entrance.minX + store.entrance.maxX) / 2;
      const y = floorY(store.floor);
      const start = standingAt(x, y, store.frontZ + store.facing * 1.5);
      expect(world.overlapsAny(playerBox(start.x, y, start.z, MOVEMENT.standHeight))).toBe(false);
      const yaw = store.facing < 0 ? YAW.towardPlusZ : YAW.towardMinusZ;
      const end = walk(world, start, { ...NO_INPUT, moveZ: 1, yaw }, 3);
      expect(end.y).toBeCloseTo(y, 4);
      // At least 2 m past the storefront, inside this store.
      expect((store.frontZ - end.z) * store.facing).toBeGreaterThan(2);
      expect(storeAt(layout, end.x, end.y, end.z)?.id).toBe(store.id);
    }
  });
});

describe('generateMall: navigation', () => {
  const layout = generateMall(seedFromString('overclock'));
  const world = worldOf(layout);

  it('has escalators that can be ridden up and walked down', () => {
    expect(layout.escalators.length).toBe(4);
    for (const { ramp } of layout.escalators) {
      expect(ramp.axis).toBe('x');
      const laneZ = (ramp.minZ + ramp.maxZ) / 2;
      const bottomX = ramp.rise > 0 ? ramp.minX : ramp.maxX;
      const topX = ramp.rise > 0 ? ramp.maxX : ramp.minX;
      const upYaw = ramp.rise > 0 ? YAW.towardPlusX : YAW.towardMinusX;
      const downYaw = ramp.rise > 0 ? YAW.towardMinusX : YAW.towardPlusX;

      const up = walk(
        world,
        standingAt(bottomX - ramp.rise * 1, 0, laneZ),
        { ...NO_INPUT, moveZ: 1, yaw: upYaw },
        4,
      );
      expect(up.y).toBeCloseTo(floorY(1), 4);
      expect(Math.abs(up.x)).toBeGreaterThan(MALL.atrium.halfX);

      const down = walk(
        world,
        standingAt(topX + ramp.rise * 1.5, floorY(1), laneZ),
        { ...NO_INPUT, moveZ: 1, yaw: downYaw },
        4,
      );
      expect(down.y).toBeCloseTo(0, 4);
      expect(Math.abs(down.x)).toBeLessThan(Math.abs(bottomX));
    }
  });

  it('stops players from walking off the gallery into the atrium void', () => {
    for (const zSign of [1, -1]) {
      for (const x of [-12, 0, 12]) {
        const start = standingAt(x, floorY(1), zSign * 7.3);
        const yaw = zSign > 0 ? YAW.towardMinusZ : YAW.towardPlusZ;
        const end = walk(world, start, { ...NO_INPUT, moveZ: 1, yaw }, 2);
        expect(end.y).toBeCloseTo(floorY(1), 4);
        expect(Math.abs(end.z)).toBeGreaterThan(MALL.atrium.halfZ);
      }
    }
  });

  it('keeps players inside the outer walls', () => {
    const end = walk(
      world,
      standingAt(30, 0, -5),
      { ...NO_INPUT, moveZ: 1, yaw: YAW.towardPlusX, sprint: true },
      8,
    );
    expect(end.x).toBeLessThan(MALL.halfLength);
    expect(end.x).toBeGreaterThan(60);
  });
});

describe('storeAt / floorAtHeight', () => {
  const layout = generateMall(7);

  it('finds the store around a point, and null in the corridor', () => {
    for (const store of layout.stores) {
      const cx = (store.interior.minX + store.interior.maxX) / 2;
      const cz = (store.interior.minZ + store.interior.maxZ) / 2;
      expect(rectContainsPoint(store.interior, cx, cz)).toBe(true);
      expect(storeAt(layout, cx, floorY(store.floor), cz)?.id).toBe(store.id);
    }
    expect(storeAt(layout, 0, 0, 0)).toBeNull();
  });

  it('maps heights to floors', () => {
    expect(floorAtHeight(0)).toBe(0);
    expect(floorAtHeight(3)).toBe(0);
    expect(floorAtHeight(5.2)).toBe(1);
    expect(floorAtHeight(6)).toBe(1);
    expect(floorAtHeight(-50)).toBe(0);
    expect(floorAtHeight(100)).toBe(MALL.floorCount - 1);
  });
});
