import { describe, expect, it } from 'vitest';
import {
  BUTTON,
  createMoveState,
  MOVEMENT,
  stepMovement,
  type MoveInput,
  type MoveState,
} from '../logic/movement';
import { buildNavGrid } from '../nav/navGrid';
import { circleOverlapsRect, rectsOverlap } from '../physics/geometry';
import { raycastBoxes } from '../physics/raycast';
import { ELEVATOR, elevatorCycleMs, elevatorState, type MallWorld } from './elevator';
import { generateMall, MALL } from './generateMall';
import { areaOf, buildCollisionWorld, floorLabel, floorOf, placeAt } from './index';
import type { MallLayout } from './types';

/** Phase 8: four floors, a basement, stairs, elevators, the food court and the Server Room. */
const SEEDS = ['overclock', 'dushanbe', 'samsa', 'fuzz-1', 'fuzz-2', 'fuzz-3', 'fuzz-4', 'fuzz-5'];
const F = MALL.FLOOR_HEIGHT;
const STEP = 1 / 60;

const malls = new Map<string, { mall: MallLayout; world: MallWorld }>();
function load(seed: string) {
  let entry = malls.get(seed);
  if (!entry) {
    const mall = generateMall(seed);
    entry = { mall, world: buildCollisionWorld(mall) };
    malls.set(seed, entry);
  }
  entry.world.time = 0;
  entry.world.serverRoomOpen = false;
  return entry;
}

const input = (yaw: number, moveZ = 1, buttons = 0): MoveInput => ({
  moveX: 0,
  moveZ,
  yaw,
  pitch: 0,
  buttons,
});

/** Walks in a straight line toward (x, z) until close, or gives up. */
function walkTo(state: MoveState, world: MallWorld, x: number, z: number, seconds = 6): boolean {
  for (let t = 0; t < seconds; t += STEP) {
    if (Math.hypot(x - state.x, z - state.z) < 0.25) return true;
    stepMovement(state, input(Math.atan2(-(x - state.x), -(z - state.z))), STEP, world);
  }
  return false;
}

describe('floors', () => {
  it('counts from the basement up', () => {
    const { mall } = load('overclock');
    expect(mall.minFloor).toBe(-1);
    expect(mall.floors).toBe(4);
    expect([-5, -4.9, 0, 0.4, 4.4, 4.6, 5, 15, 19].map((y) => floorOf(mall, y))).toEqual([
      -1, -1, 0, 0, 0, 1, 1, 3, 3,
    ]);
    expect([-1, 0, 2].map(floorLabel)).toEqual(['Basement', 'Ground floor', 'Floor 2']);
  });

  it('every store zone appears in every mall', () => {
    for (const seed of SEEDS) {
      const zones = new Set(load(seed).mall.stores.map((s) => s.zone));
      expect(zones.size, seed).toBe(9);
    }
  });

  it('placeAt finds the store or area you are in', () => {
    const { mall } = load('overclock');
    const store = mall.stores.find((s) => s.floor === 3)!;
    const x = (store.minX + store.maxX) / 2;
    const z = (store.minZ + store.maxZ) / 2;
    expect(placeAt(mall, x, 15, z)).toBe(store);
    expect(placeAt(mall, x, 10, z)).not.toBe(store);
    const lair = areaOf(mall, 'lair');
    // The lair lies inside the parking area: the smaller one wins.
    expect(placeAt(mall, -31, -5, 27)).toBe(lair);
    expect(placeAt(mall, -31, -5, 0)?.name).toBe('Parking');
    expect(placeAt(mall, 30, 0, 0)).toBeNull();
  });
});

describe('getting around', () => {
  it.each(SEEDS)('seed "%s": the stairs lead from the basement to the top and back', (seed) => {
    const { mall, world } = load(seed);
    expect(mall.stairs.length).toBe(8);
    for (const east of [false, true]) {
      const flights = mall.stairs
        .filter((s) => s.via[0]!.x > 0 === east)
        .sort((a, b) => a.fromFloor - b.fromFloor);
      const start = flights[0]!.via[0]!;
      const state = createMoveState(start.x, -F, start.z);
      for (const flight of flights) {
        for (const p of flight.via) expect(walkTo(state, world, p.x, p.z)).toBe(true);
        expect(state.y).toBeCloseTo(flight.toFloor * F, 3);
        expect(state.grounded).toBe(true);
      }
      // Out through the door, onto the concourse of the top floor.
      const out = east ? -5 : 5;
      expect(walkTo(state, world, state.x + out, state.z)).toBe(true);
      expect(state.y).toBeCloseTo(3 * F, 3);
      expect(walkTo(state, world, flights[3]!.via[5]!.x, flights[3]!.via[5]!.z)).toBe(true);
      for (const flight of [...flights].reverse()) {
        for (const p of [...flight.via].reverse())
          expect(walkTo(state, world, p.x, p.z)).toBe(true);
        expect(state.y).toBeCloseTo(flight.fromFloor * F, 3);
      }
    }
  });

  it.each(SEEDS)(
    'seed "%s": the holes in the floors have railings you cannot jump over',
    (seed) => {
      const { mall, world } = load(seed);
      for (const ramp of mall.ramps.filter((r) => r.kind !== 'stairs' && r.lowY !== 0)) {
        const middle = (ramp.minX + ramp.maxX) / 2;
        // From both long sides and from behind the low end, on the floor above.
        const lowX = ramp.ascending === 1 ? ramp.minX - 1.5 : ramp.maxX + 1.5;
        const tries: [number, number, number][] = [
          [middle, 4.5, 0],
          [middle, -4.5, Math.PI],
          [lowX, 0, ramp.ascending === 1 ? -Math.PI / 2 : Math.PI / 2],
        ];
        for (const [x, z, yaw] of tries) {
          const state = createMoveState(x, ramp.highY, z, yaw);
          for (let i = 0; i < 60 * 2.5; i++) {
            stepMovement(state, input(yaw, 1, BUTTON.JUMP | BUTTON.SPRINT), STEP, world);
            expect(state.y).toBeGreaterThanOrEqual(ramp.highY - 0.01);
          }
        }
      }
    },
  );

  it('robots can walk from the basement to the top floor, but not into the Server Room', () => {
    const { mall, world } = load('overclock');
    const nav = buildNavGrid(mall, world);
    expect(nav.minLevel).toBe(-1);
    expect(nav.levels).toBe(5);
    expect(nav.linkCount).toBe(16 + 8);
    // All five floors is a long search; robots use a smaller budget and give up.
    const path = nav.findPath({ x: 30, z: 0, level: -1 }, { x: -20, z: 11, level: 3 }, 1e6);
    expect(path).not.toBeNull();
    expect([...new Set(path!.map((p) => p.level))].sort()).toEqual([-1, 0, 1, 2, 3]);
    expect(nav.findPath({ x: 30, z: 0, level: -1 }, { x: -10, z: 24.5, level: -1 })).toBeNull();
    // Every spawn point is in the same connected area.
    const target = nav.nearestWalkable(-1, 30, 0);
    for (const spawn of mall.spawnPoints) {
      const node = nav.nearestWalkable(nav.levelOf(spawn.y), spawn.x, spawn.z);
      expect(nav.connected(node, target)).toBe(true);
    }
  });
});

describe('elevators', () => {
  const { mall } = load('overclock');
  const [a, b] = mall.elevators as [(typeof mall.elevators)[0], (typeof mall.elevators)[0]];

  it('are a pure function of the clock: a loop over all floors, stopping at each', () => {
    const cycle = elevatorCycleMs(a);
    expect(cycle / 1000).toBeCloseTo(8 * (ELEVATOR.STOP_S + ELEVATOR.TRAVEL_S));
    const stops: number[] = [];
    let last: number | null = null;
    for (let t = 0; t < cycle; t += 50) {
      const s = elevatorState(a, t, F);
      if (s.floor !== null && s.floor !== last) stops.push(s.floor);
      last = s.floor;
      expect(s.y).toBeGreaterThanOrEqual(-F);
      expect(s.y).toBeLessThanOrEqual(3 * F);
      // Doors only open while it stands still.
      if (s.floor === null) expect(s.open).toBe(0);
    }
    expect(stops).toEqual([-1, 0, 1, 2, 3, 2, 1, 0]);
    // Same place one loop later, and before time zero.
    for (const t of [1234, 7777, 20_000]) {
      expect(elevatorState(a, t + cycle, F).y).toBeCloseTo(elevatorState(a, t, F).y, 6);
      expect(elevatorState(a, t - 3 * cycle, F).y).toBeCloseTo(elevatorState(a, t, F).y, 6);
    }
  });

  it('never jump: they move at most a few centimetres per step', () => {
    let y = elevatorState(a, 0, F).y;
    for (let t = 0; t < elevatorCycleMs(a); t += 1000 / 60) {
      const next = elevatorState(a, t, F).y;
      expect(Math.abs(next - y)).toBeLessThan(0.08);
      y = next;
    }
  });

  it('the two run half a timetable apart, so one is never far away', () => {
    const half = elevatorCycleMs(a) / 2;
    expect(elevatorState(b, 0, F).y).toBeCloseTo(elevatorState(a, half, F).y, 6);
  });

  it.each(SEEDS)('seed "%s": a passenger rides a whole loop without falling out', (seed) => {
    const { mall, world } = load(seed);
    for (const e of mall.elevators) {
      const x = (e.minX + e.maxX) / 2;
      const z = (e.minZ + e.maxZ) / 2;
      const state = createMoveState(x, elevatorState(e, 0, F).y, z);
      const seen = new Set<number>();
      for (let t = 0; t < elevatorCycleMs(e); t += 1000 / 60) {
        world.time = t;
        stepMovement(state, input(0, 0), STEP, world);
        expect(state.grounded).toBe(true);
        expect(state.y).toBeCloseTo(elevatorState(e, t, F).y, 5);
        seen.add(Math.round(state.y / F));
      }
      expect(seen.size).toBe(5);
    }
  });

  it.each(SEEDS)('seed "%s": you can walk in and out on every floor', (seed) => {
    const { mall, world } = load(seed);
    for (const e of mall.elevators) {
      const cx = (e.minX + e.maxX) / 2;
      const cz = (e.minZ + e.maxZ) / 2;
      for (let floor = e.minFloor; floor <= e.maxFloor; floor++) {
        // Find a moment when it stands here with open doors.
        let t = 0;
        while (!(elevatorState(e, t, F).floor === floor && elevatorState(e, t, F).open === 1))
          t += 50;
        world.time = t;
        const outside = (e.doorSide === 1 ? e.maxZ : e.minZ) + e.doorSide * 1.8;
        const state = createMoveState(cx, floor * F, outside);
        expect(walkTo(state, world, cx, cz, 3), `in, floor ${floor}`).toBe(true);
        expect(walkTo(state, world, cx, outside, 3), `out, floor ${floor}`).toBe(true);
        expect(state.y).toBeCloseTo(floor * F, 3);
      }
    }
  });

  it('closed doors keep you out of the empty shaft, and block shots', () => {
    const { mall, world } = load('overclock');
    const e = mall.elevators[0]!;
    const cx = (e.minX + e.maxX) / 2;
    world.time = 0; // it stands in the basement
    const yaw = e.doorSide === 1 ? 0 : Math.PI;
    for (const floor of [0, 1, 2, 3]) {
      const z = (e.doorSide === 1 ? e.maxZ : e.minZ) + e.doorSide * 1.5;
      const state = createMoveState(cx, floor * F, z, yaw);
      for (let i = 0; i < 120; i++) {
        stepMovement(state, input(yaw, 1, BUTTON.JUMP | BUTTON.SPRINT), STEP, world);
      }
      expect(state.y).toBeGreaterThanOrEqual(floor * F - 0.01);
      const free = raycastBoxes(world, cx, floor * F + 1.4, z, 0, 0, -e.doorSide, 5);
      expect(free).toBeLessThan(2);
    }
  });

  it('carry() keeps someone on the platform while nobody simulates them', () => {
    const { mall, world } = load('overclock');
    const e = mall.elevators[0]!;
    const x = (e.minX + e.maxX) / 2;
    const z = (e.minZ + e.maxZ) / 2;
    world.time = ELEVATOR.STOP_S * 1000 + 1200; // on its way up from the basement
    const y = elevatorState(e, world.time, F).y;
    expect(world.carry(x, -F, z)).toBe(y);
    expect(world.carry(x, y + 1, z)).toBeNull(); // jumping: gravity decides
    expect(world.carry(x + 10, -F, z)).toBeNull();
  });
});

describe('Phase 8 places', () => {
  it.each(SEEDS)('seed "%s": the Server Room is closed until the door opens', (seed) => {
    const { mall, world } = load(seed);
    const door = mall.secretDoor;
    const z = (door.minZ + door.maxZ) / 2;
    const room = areaOf(mall, 'serverroom');
    const enter = () => {
      const state = createMoveState(door.minX - 1.5, -F, z, -Math.PI / 2);
      return walkTo(state, world, room.minX + 1.5, z, 3);
    };
    expect(enter()).toBe(false);
    world.serverRoomOpen = true;
    expect(enter()).toBe(true);
    const spots = mall.lootSpots.filter((s) => s.zone === 'serverroom');
    expect(spots.length).toBe(8);
    for (const s of spots) expect(placeAt(mall, s.x, s.y, s.z)).toBe(room);
  });

  it.each(SEEDS)('seed "%s": sealed boxes stand free and can be walked up to', (seed) => {
    const { mall, world } = load(seed);
    expect(mall.sealedBoxes.length).toBeGreaterThan(20);
    mall.sealedBoxes.forEach((box, i) => {
      expect(box.id).toBe(i);
      expect(box.minY).toBe(box.floor * F);
      for (const s of mall.solids) {
        if (s.kind === 'slab' || s.kind === 'sealedbox') continue;
        const overlapsY = s.maxY > box.minY + 0.01 && s.minY < box.maxY;
        expect(overlapsY && rectsOverlap(s, box), `box ${i} is inside a ${s.kind}`).toBe(false);
      }
      const cx = (box.minX + box.maxX) / 2;
      const cz = (box.minZ + box.maxZ) / 2;
      let standable = false;
      for (let k = 0; k < 16 && !standable; k++) {
        const x = cx + Math.cos((k / 16) * Math.PI * 2) * 1.3;
        const z = cz + Math.sin((k / 16) * Math.PI * 2) * 1.2;
        const area = { minX: x - 0.4, minZ: z - 0.4, maxX: x + 0.4, maxZ: z + 0.4 };
        standable = !world
          .queryBoxes(area, [])
          .some(
            (s) =>
              s.maxY > box.minY + MOVEMENT.STEP_HEIGHT &&
              s.minY < box.minY + MOVEMENT.STAND_HEIGHT &&
              circleOverlapsRect(x, z, MOVEMENT.RADIUS, s),
          );
      }
      expect(standable, `no room next to box ${i}`).toBe(true);
    });
  });

  it('the food court sells everything, and plov is the rare one', () => {
    for (const seed of SEEDS) {
      const { mall } = load(seed);
      const count = (zone: string) => mall.lootSpots.filter((s) => s.zone === zone).length;
      expect(count('tandoor')).toBe(4);
      expect(count('kazan')).toBe(1);
      for (const zone of ['grill', 'noodles', 'chaikhana']) expect(count(zone)).toBeGreaterThan(1);
      const court = areaOf(mall, 'foodcourt');
      expect(mall.stores.some((s) => s.floor === court.floor && rectsOverlap(s, court))).toBe(
        false,
      );
    }
  });

  it('nothing solid blocks the concourse in front of stairs, elevators and escalators', () => {
    for (const seed of SEEDS) {
      const { mall } = load(seed);
      const props = mall.solids.filter((s) => ['bench', 'planter', 'kiosk'].includes(s.kind));
      for (const p of props) {
        const floor = floorOf(mall, p.minY);
        for (const r of mall.ramps) {
          if (r.kind === 'stairs' || (r.lowY !== floor * F && r.highY !== floor * F)) continue;
          const wide = { ...r, minX: r.minX - 1, maxX: r.maxX + 1 };
          // Inside the atrium the ground-floor escalators never had props anyway.
          expect(rectsOverlap(p, wide), `${seed}: ${p.kind} on floor ${floor}`).toBe(false);
        }
      }
    }
  });
});
