import { makeRect } from '../physics/geometry';
import type { Rng } from '../rng';
import { shuffled, type MallBuilder } from './builder';
import { MALL } from './config';
import type { LootSpot, SecretDoor } from './types';

/**
 * Phase 8: the basement (spec 6.2).
 *
 *      -70                 -16       4                          70
 *   35 ┌────────┬───────────┬───────┬──────────────────────────┐
 *      │ parked │ Janitor's ▒ Server│  racks  racks  racks      │
 *      │  cars  │   lair    ▒ Room  │  racks  racks  racks dock │
 *   18 │        └────  ─────┴───────┤  racks  racks  racks      │
 *      │ stairs      elevator       │                           │
 *    0 │ escalators                    the Mall Cop Mech   esc. │
 *      │                            │        elevator    stairs │
 *      │   parked cars              │  racks  racks  racks      │
 *  -35 └────────────────────────────┴──────────────────────────┘
 *        PARKING                      WAREHOUSE
 *
 * ▒ is the secret door: from the lair it looks like a wall panel with a small
 * red light. It needs the keycard the Janitor Unit carries.
 */

const FLOOR = -1;
const Y0 = FLOOR * MALL.FLOOR_HEIGHT;
const TOP = -MALL.SLAB;
const W = 0.3;
const HALF_W = MALL.WIDTH / 2;
const HALF_D = MALL.DEPTH / 2;

const DIVIDER_X = 4;
const LAIR = makeRect(-46, 18, -16, HALF_D);
const SERVER_ROOM = makeRect(LAIR.maxX + W, 23, 2, HALF_D);
/** Along the lair's east wall. */
const DOOR_Z: [number, number] = [27, 29];
const DOOR_HEIGHT = 2.5;

export function buildBasement(b: MallBuilder, rng: Rng): SecretDoor {
  const wall = (minX: number, minZ: number, maxX: number, maxZ: number, y0 = Y0, y1 = TOP) =>
    b.solid('wall', 'paint', '#8b90a0', minX, y0, minZ, maxX, y1, maxZ);

  b.areas.push(
    { kind: 'serverroom', name: 'Server Room', floor: FLOOR, ...SERVER_ROOM },
    { kind: 'lair', name: 'Maintenance', floor: FLOOR, ...LAIR },
    {
      kind: 'warehouse',
      name: 'Warehouse',
      floor: FLOOR,
      ...makeRect(DIVIDER_X + W, -HALF_D, HALF_W, HALF_D),
    },
    {
      kind: 'parking',
      name: 'Parking',
      floor: FLOOR,
      ...makeRect(-HALF_W, -HALF_D, DIVIDER_X, HALF_D),
    },
  );

  // --- Walls. ---
  // Between the parking and the warehouse, with three openings.
  for (const [z0, z1] of [
    [-HALF_D, -20],
    [-13, -3.5],
    [3.5, 10],
    [18, HALF_D],
  ] as const) {
    wall(DIVIDER_X, z0, DIVIDER_X + W, z1);
  }
  // The lair: a wide entrance on the south side.
  wall(LAIR.minX - W, LAIR.minZ - W, -34, LAIR.minZ);
  wall(-28, LAIR.minZ - W, LAIR.maxX + W, LAIR.minZ);
  wall(LAIR.minX - W, LAIR.minZ, LAIR.minX, HALF_D);
  wall(LAIR.maxX, LAIR.minZ, LAIR.maxX + W, DOOR_Z[0]);
  wall(LAIR.maxX, DOOR_Z[1], LAIR.maxX + W, HALF_D);
  wall(LAIR.maxX, DOOR_Z[0], LAIR.maxX + W, DOOR_Z[1], Y0 + DOOR_HEIGHT);
  const door: SecretDoor = {
    floor: FLOOR,
    minX: LAIR.maxX,
    maxX: LAIR.maxX + W,
    minY: Y0,
    maxY: Y0 + DOOR_HEIGHT,
    minZ: DOOR_Z[0],
    maxZ: DOOR_Z[1],
  };
  // The Server Room's other walls.
  wall(LAIR.maxX + W, SERVER_ROOM.minZ - W, SERVER_ROOM.maxX + W, SERVER_ROOM.minZ);
  wall(SERVER_ROOM.maxX, SERVER_ROOM.minZ, SERVER_ROOM.maxX + W, HALF_D);

  buildServerRoom(b);
  buildLair(b);
  buildParking(b, rng);
  buildWarehouse(b, rng);
  buildLights(b);
  return door;
}

/** Rows of blinking racks with the best parts in the mall. */
function buildServerRoom(b: MallBuilder): void {
  const spots: Omit<LootSpot, 'id'>[] = [];
  for (const x of [-12.4, -9, -5.6, -2.2]) {
    b.solid('server', 'dark', '#1b1f2a', x - 0.4, Y0, 26, x + 0.4, Y0 + 2.2, 33);
    for (const side of [-1, 1] as const) {
      for (let z = 27.2; z <= 32; z += 1.6) {
        const itemX = x + side * (0.4 + MALL.LOOT_FACE_OFFSET);
        const y = Y0 + 1.05;
        spots.push({ x: itemX, y, z, floor: FLOOR, zone: 'serverroom', surface: 'shelf' });
      }
    }
  }
  const before = b.lootSpots.length;
  b.addLootSpots(spots, 8);
  // A little tray under each item, so it doesn't float.
  for (const s of b.lootSpots.slice(before)) {
    b.deco('shelf', '#3a4150', s.x - 0.3, s.y - 0.04, s.z - 0.3, s.x + 0.3, s.y, s.z + 0.3);
  }
}

/** The Janitor's place: lockers along the walls, the middle free for the fight. */
function buildLair(b: MallBuilder): void {
  for (let x = LAIR.minX + 1.5; x < LAIR.maxX - 3; x += 1.1) {
    if (x > -36 && x < -26) continue; // the Janitor's charging spot
    b.solid('locker', 'metal', '#5b7f8f', x, Y0, HALF_D - 0.7, x + 1, Y0 + 2, HALF_D);
  }
  // Two columns to hide behind when it charges.
  for (const x of [-38, -24]) {
    b.solid('pillar', 'paint', '#b9bfcc', x - 0.6, Y0, 25.4, x + 0.6, TOP, 26.6);
  }
}

const CAR_COLORS = ['#ff6b6b', '#4dabff', '#ffd43b', '#51cf66', '#cc5de8', '#ff922b', '#e8eaef'];

function buildParking(b: MallBuilder, rng: Rng): void {
  for (const x of [-62, -50, -38, -26, -14, -2]) {
    for (const z of [-9.5, -22.5]) {
      b.solid('pillar', 'concrete', '#b9bfcc', x - 0.35, Y0, z - 0.35, x + 0.35, TOP, z + 0.35);
    }
  }
  const row = (z: number, fromX: number, toX: number) => {
    for (let x = fromX; x <= toX; x += 3.2) {
      if (!rng.chance(0.5)) continue;
      car(b, x, z, rng.pick(CAR_COLORS));
    }
  };
  row(-31.6, -66, -4);
  row(-18.3, -66, -4);
  row(-13.7, -66, -4);
  row(31.6, -66, -49);
  const places: readonly (readonly [number, number])[] = [
    [-68.8, -8],
    [-68.8, 16],
    [-47.4, 16],
    [-47.4, 24],
    [-10, 15],
    [1.5, -31],
    [-22, 15.5],
    [-52, -8],
  ];
  for (const [x, z] of shuffled(rng, places).slice(0, 5)) {
    b.addSealedBox(FLOOR, Y0, x, z, 'warehouse');
  }
}

/** A toy electric car: a body and a cabin, 1.8 × 4.2 m, parked along Z. */
function car(b: MallBuilder, x: number, z: number, color: string): void {
  b.solid('car', 'paint', color, x - 0.9, Y0, z - 2.1, x + 0.9, Y0 + 0.85, z + 2.1);
  b.solid('car', 'dark', '#1d2130', x - 0.75, Y0 + 0.85, z - 1.1, x + 0.75, Y0 + 1.45, z + 0.9);
}

function buildWarehouse(b: MallBuilder, rng: Rng): void {
  // Pallet racks: two levels you can reach.
  const spots: Omit<LootSpot, 'id'>[] = [];
  const depth = 0.7;
  const levels = [0.5, 1.5];
  for (const z of [-31, -25, -19, 14, 20, 26, 32]) {
    for (const [x0, x1] of [
      [10, 22],
      [27, 39],
      [44, 52],
    ] as const) {
      b.solid('rack', 'metal', '#ff922b', x0, Y0, z - depth, x1, Y0 + 3.2, z + depth);
      for (const side of [-1, 1] as const) {
        // The outermost rows stand against the wall: no room behind them.
        if (Math.abs(z + side * 2.5) > HALF_D) continue;
        const face = z + side * depth;
        for (const level of levels) {
          const edge = face + side * (MALL.LOOT_FACE_OFFSET + 0.12);
          b.deco(
            'shelf',
            '#c9ced6',
            x0 + 0.05,
            Y0 + level - 0.05,
            Math.min(face, edge),
            x1 - 0.05,
            Y0 + level,
            Math.max(face, edge),
          );
          for (let x = x0 + 1; x <= x1 - 0.8; x += 2) {
            spots.push({
              x,
              y: Y0 + level,
              z: face + side * MALL.LOOT_FACE_OFFSET,
              floor: FLOOR,
              zone: 'warehouse',
              surface: 'shelf',
            });
          }
        }
      }
    }
  }
  b.addLootSpots(spots, 46);

  // Loading dock in the north-east: containers and forklifts.
  for (const [x, color] of [
    [57, '#3a6ea5'],
    [61, '#b3392f'],
    [65, '#2f8f4e'],
  ] as const) {
    b.solid('pallet', 'paint', color, x - 1.2, Y0, 26, x + 1.2, Y0 + 2.6, 33);
  }
  for (const [x, z] of [
    [24.5, -11.5],
    [55, 9.5],
  ] as const) {
    b.solid('forklift', 'paint', '#ffd43b', x - 0.6, Y0, z - 1.1, x + 0.6, Y0 + 1.1, z + 0.9);
    b.solid('forklift', 'dark', '#2a2d33', x - 0.6, Y0 + 1.1, z - 0.3, x + 0.6, Y0 + 2.1, z + 0.8);
  }
  // Pallets with goods, around the open middle where the Mech walks.
  for (const [x, z] of [
    [8, 7],
    [24.6, 8.4],
    [41.5, 9],
    [41.5, -14.2],
    [53, -10],
    [24.6, -15],
    [67, 6],
    [56, 14.5],
    [60, 14.5],
  ] as const) {
    if (!rng.chance(0.75)) continue;
    const height = rng.pick([0.7, 1.1, 1.5]);
    b.solid('pallet', 'wood', '#a9743f', x - 0.65, Y0, z - 0.65, x + 0.65, Y0 + height, z + 0.65);
  }
  const places: readonly (readonly [number, number])[] = [
    [6.5, -30],
    [6.5, -24],
    [54.5, -31],
    [54.5, -25],
    [54.5, -19],
    [60, -31],
    [66, -31],
    [66, -20],
    [6.5, 24],
    [6.5, 31],
    [66, 16],
    [68, 22],
  ];
  for (const [x, z] of shuffled(rng, places).slice(0, 9)) {
    b.addSealedBox(FLOOR, Y0, x, z, 'warehouse');
  }
}

/** Dim: a few white tubes, and red emergency lights on the walls. */
function buildLights(b: MallBuilder): void {
  const y = TOP - 0.06;
  const tube = (x: number, z: number, color = '#dfe8ff') =>
    b.deco('light', color, x - 1, y, z - 0.12, x + 1, TOP, z + 0.12);
  for (const x of [-60, -44, -28, -12]) for (const z of [-26, -5]) tube(x, z);
  for (const x of [16, 33, 48]) for (const z of [-22, -4, 17, 29]) tube(x, z);
  tube(-56, 24);
  for (const x of [-36, -26]) tube(x, 29.5, '#9fffc0');
  const red = '#ff3b30';
  for (const x of [-52, -20, 20, 46]) {
    b.deco('light', red, x - 0.35, Y0 + 3.1, -HALF_D, x + 0.35, Y0 + 3.3, -HALF_D + 0.08);
  }
  for (const x of [-58, 30, 58]) {
    b.deco('light', red, x - 0.35, Y0 + 3.1, HALF_D - 0.08, x + 0.35, Y0 + 3.3, HALF_D);
  }
  for (const z of [-24, 0, 26]) {
    b.deco('light', red, HALF_W - 0.08, Y0 + 3.1, z - 0.35, HALF_W, Y0 + 3.3, z + 0.35);
    b.deco('light', red, -HALF_W, Y0 + 3.1, z - 0.35, -HALF_W + 0.08, Y0 + 3.3, z + 0.35);
  }
}
