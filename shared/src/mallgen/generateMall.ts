/**
 * Seeded procedural mall generator.
 *
 * `generateMall(seed)` is a pure function: the same seed always produces the exact same
 * mall, on every computer. That's how multiplayer avoids sending the level over the
 * network: the server sends one number and every client builds the mall itself.
 *
 * Rule for keeping it deterministic: all randomness comes from the `rng` created from the
 * seed, consumed in a fixed order. No Math.random, no Date, no iteration over Sets/Maps of
 * unknown order.
 */
import { makeBox, type Box, type Ramp } from '../logic/collision';
import { chance, mulberry32, pick, randRange, weightedPick, type Rng } from '../rng';
import { MALL, MALL_HALF_DEPTH, ceilingY, floorY } from './config';
import { rect, subtractRects, type Rect } from './rects';
import type { MallLayout, PieceKind, PropKind, PropLayout, StoreLayout } from './types';
import { KIOSK_NAMES, ZONES, type FixtureStyle, type ZoneDef, type ZoneId } from './zones';

/** Shared state while one mall is being built. */
interface Builder {
  rng: Rng;
  layout: MallLayout;
  usedNames: Set<string>;
}

const L = MALL.halfLength;
const D = MALL_HALF_DEPTH;
const T = MALL.slabThickness;
const WT = MALL.wallThickness;

export function generateMall(seed: number): MallLayout {
  const atrium = rect(-MALL.atrium.halfX, MALL.atrium.halfX, -MALL.atrium.halfZ, MALL.atrium.halfZ);
  const b: Builder = {
    rng: mulberry32(seed),
    usedNames: new Set(),
    layout: {
      seed: seed >>> 0,
      floorCount: MALL.floorCount,
      bounds: rect(-L, L, -D, D),
      atrium,
      pieces: [],
      stores: [],
      fixtures: [],
      escalators: [],
      props: [],
      lights: [],
      exits: [],
      spawnPoints: [],
      colliders: [],
      ramps: [],
    },
  };

  buildShell(b);
  for (let floor = 0; floor < MALL.floorCount; floor++) {
    buildStoreRow(b, floor, 'south');
    buildStoreRow(b, floor, 'north');
  }
  buildAtrium(b);
  buildCorridorProps(b);
  buildLights(b);
  buildExitsAndSpawns(b);
  return b.layout;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function solid(b: Builder, kind: PieceKind, floor: number, box: Box): void {
  b.layout.pieces.push({ kind, floor, box });
  b.layout.colliders.push(box);
}

function addProp(b: Builder, prop: PropLayout, colliders: Box[]): void {
  b.layout.props.push(prop);
  b.layout.colliders.push(...colliders);
}

/** Box from a floor-plan rectangle and a height range. */
function boxFromRect(r: Rect, y0: number, y1: number): Box {
  return makeBox(r.minX, y0, r.minZ, r.maxX, y1, r.maxZ);
}

/** Box centered on (x, z) with the given footprint, standing on y. */
function centeredBox(
  x: number,
  y: number,
  z: number,
  sizeX: number,
  height: number,
  sizeZ: number,
) {
  return makeBox(x - sizeX / 2, y, z - sizeZ / 2, x + sizeX / 2, y + height, z + sizeZ / 2);
}

/** Splits [min, max] into evenly spaced units of `unit` length separated by `gap`, centered. */
function segmentLine(min: number, max: number, unit: number, gap: number): [number, number][] {
  const length = max - min;
  const count = Math.floor((length + gap) / (unit + gap));
  if (count <= 0) return [];
  const total = count * unit + (count - 1) * gap;
  const start = min + (length - total) / 2;
  const result: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    const s = start + i * (unit + gap);
    result.push([s, s + unit]);
  }
  return result;
}

// ---------------------------------------------------------------------------
// Building shell: floor slabs, roof with skylight, exterior walls
// ---------------------------------------------------------------------------

function buildShell(b: Builder): void {
  const { atrium, bounds } = b.layout;
  const F = MALL.floorCount;

  // Slab f is the floor of level f; slab F is the roof. Every slab above the ground floor
  // has the atrium cut out, so the void runs from the ground floor up to the skylight.
  for (let f = 0; f <= F; f++) {
    const pieces = subtractRects(bounds, f === 0 ? [] : [atrium]);
    for (const r of pieces) solid(b, 'slab', f, boxFromRect(r, floorY(f) - T, floorY(f)));
  }
  b.layout.pieces.push({
    kind: 'skylight',
    floor: F,
    box: boxFromRect(atrium, floorY(F) + 0.5, floorY(F) + 0.6),
  });

  // Exterior walls, one set per floor so floor-based culling can hide them per level.
  for (let f = 0; f < F; f++) {
    const y0 = floorY(f) - T;
    const y1 = f === F - 1 ? floorY(F) + 1 : floorY(f + 1) - T; // parapet on the top floor
    solid(b, 'exteriorWall', f, makeBox(-L, y0, -D, L, y1, -D + WT));
    solid(b, 'exteriorWall', f, makeBox(-L, y0, D - WT, L, y1, D));
    solid(b, 'exteriorWall', f, makeBox(-L, y0, -D + WT, -L + WT, y1, D - WT));
    solid(b, 'exteriorWall', f, makeBox(L - WT, y0, -D + WT, L, y1, D - WT));
  }
}

// ---------------------------------------------------------------------------
// Stores
// ---------------------------------------------------------------------------

function pickZone(b: Builder, avoid: ZoneId | null): ZoneDef {
  return weightedPick(
    b.rng,
    ZONES.map((z) => ({ item: z, weight: z.id === avoid ? 0 : z.weight })),
  );
}

/** A unique store name: an unused brand of the zone, or a brand with a suffix. */
function pickStoreName(b: Builder, zone: ZoneDef): string {
  const free = zone.brands.filter((name) => !b.usedNames.has(name));
  let name: string;
  if (free.length > 0) {
    name = pick(b.rng, free);
  } else {
    const suffixes = [' Express', ' Outlet', ' Plus', ' Mega Store', ' Annex'];
    const options = zone.brands
      .flatMap((brand) => suffixes.map((suffix) => brand + suffix))
      .filter((n) => !b.usedNames.has(n));
    name =
      options.length > 0
        ? pick(b.rng, options)
        : `${pick(b.rng, zone.brands)} #${b.usedNames.size}`;
  }
  b.usedNames.add(name);
  return name;
}

function buildStoreRow(b: Builder, floor: number, side: 'north' | 'south'): void {
  const north = side === 'north';
  const facing: 1 | -1 = north ? -1 : 1;
  const frontZ = north ? MALL.corridorHalfWidth : -MALL.corridorHalfWidth;
  const backZ = north ? D - WT : -(D - WT); // inner face of the exterior wall
  const y0 = floorY(floor);
  const y1 = ceilingY(floor);
  const yFront = y0 + MALL.storefrontHeight;

  // Cut the row into stores of random width; the last store absorbs any leftover.
  const xStart = -L + WT;
  const xEnd = L - WT;
  const spans: [number, number][] = [];
  let x = xStart;
  while (xEnd - x > 1e-6) {
    let width = Math.round(randRange(b.rng, MALL.storeWidth.min, MALL.storeWidth.max) * 2) / 2;
    if (xEnd - (x + width) < MALL.storeWidth.min) width = xEnd - x;
    spans.push([x, x + width]);
    x += width;
  }

  let previousZone: ZoneId | null = null;
  spans.forEach(([xa, xb], index) => {
    const first = index === 0;
    const last = index === spans.length - 1;
    const interior = rect(
      xa + (first ? 0 : WT / 2),
      xb - (last ? 0 : WT / 2),
      north ? frontZ + WT / 2 : backZ,
      north ? backZ : frontZ - WT / 2,
    );

    // Wall to the next store, plus a pillar where it meets the storefront.
    if (!last) {
      solid(
        b,
        'storeWall',
        floor,
        makeBox(xb - WT / 2, y0, Math.min(frontZ, backZ), xb + WT / 2, y1, Math.max(frontZ, backZ)),
      );
      solid(
        b,
        'pillar',
        floor,
        makeBox(xb - 0.35, y0, frontZ - 0.35, xb + 0.35, y1, frontZ + 0.35),
      );
    }

    const zone = pickZone(b, previousZone);
    previousZone = zone.id;
    const name = pickStoreName(b, zone);
    const closed = chance(b.rng, MALL.closedStoreChance);

    let entrance: StoreLayout['entrance'] = null;
    if (!closed) {
      const margin = 1.5 + MALL.doorWidth / 2 + 0.35;
      const center = randRange(b.rng, interior.minX + margin, interior.maxX - margin);
      entrance = { minX: center - MALL.doorWidth / 2, maxX: center + MALL.doorWidth / 2 };
    }

    // Storefront: glass on both sides of the doorway (or a closed shutter), sign band above.
    const fz0 = frontZ - WT / 2;
    const fz1 = frontZ + WT / 2;
    if (entrance) {
      if (entrance.minX - interior.minX > 0.05) {
        solid(b, 'glass', floor, makeBox(interior.minX, y0, fz0, entrance.minX, yFront, fz1));
      }
      if (interior.maxX - entrance.maxX > 0.05) {
        solid(b, 'glass', floor, makeBox(entrance.maxX, y0, fz0, interior.maxX, yFront, fz1));
      }
    } else {
      solid(b, 'shutter', floor, makeBox(interior.minX, y0, fz0, interior.maxX, yFront, fz1));
    }
    solid(
      b,
      'header',
      floor,
      makeBox(interior.minX, yFront, frontZ - 0.25, interior.maxX, y1, frontZ + 0.25),
    );

    const signCenterX = entrance
      ? (entrance.minX + entrance.maxX) / 2
      : (interior.minX + interior.maxX) / 2;
    const store: StoreLayout = {
      id: b.layout.stores.length,
      floor,
      side,
      zone: zone.id,
      name,
      interior,
      frontZ,
      facing,
      entrance,
      sign: {
        x: signCenterX,
        y: (yFront + y1) / 2,
        z: frontZ + facing * 0.27,
        width: Math.min(interior.maxX - interior.minX - 2, 9),
        height: 1.3,
      },
    };
    b.layout.stores.push(store);

    if (entrance) buildStoreInterior(b, store, zone);
  });
}

/** Fixture thickness (across the aisle) per style. */
const FIXTURE_DEPTH: Record<FixtureStyle, number> = {
  shelf: 0.9,
  display: 1.2,
  appliance: 0.9,
  workbench: 1.0,
  cabinet: 1.0,
};

/** Unit length and gap along the aisle per style ([length, gap]); 0 length = one continuous run. */
const FIXTURE_UNITS: Record<FixtureStyle, [number, number]> = {
  shelf: [0, 0],
  display: [2.4, 1.6],
  appliance: [1.0, 0.25],
  workbench: [3.0, 1.2],
  cabinet: [1.0, 0.2],
};

function buildStoreInterior(b: Builder, store: StoreLayout, zone: ZoneDef): void {
  const { interior } = store;
  const north = store.side === 'north';
  const y0 = floorY(store.floor);
  const frontClear = 4.2; // open space behind the door
  const backClear = 1.6;
  const lineMinZ = north ? interior.minZ + frontClear : interior.minZ + backClear;
  const lineMaxZ = north ? interior.maxZ - backClear : interior.maxZ - frontClear;

  // Aisles run from the storefront toward the back, so you look down them from the door.
  const pitch = 3.2;
  const width = interior.maxX - interior.minX;
  const count = Math.max(1, Math.floor((width - 2.4) / pitch));
  const span = (count - 1) * pitch;
  const startX = (interior.minX + interior.maxX) / 2 - span / 2;
  const depth = FIXTURE_DEPTH[zone.fixtureStyle];
  const [unit, gap] = FIXTURE_UNITS[zone.fixtureStyle];

  for (let i = 0; i < count; i++) {
    const cx = startX + i * pitch;
    const segments: [number, number][] =
      unit === 0 ? [[lineMinZ, lineMaxZ]] : segmentLine(lineMinZ, lineMaxZ, unit, gap);
    for (const [z0, z1] of segments) {
      const box = makeBox(cx - depth / 2, y0, z0, cx + depth / 2, y0 + zone.fixtureHeight, z1);
      b.layout.fixtures.push({ floor: store.floor, zone: zone.id, style: zone.fixtureStyle, box });
      b.layout.colliders.push(box);
    }
  }

  // Checkout counter near the front, on the side away from the door.
  if (store.entrance) {
    const doorCenter = (store.entrance.minX + store.entrance.maxX) / 2;
    const center = (interior.minX + interior.maxX) / 2;
    const length = 3;
    const cx =
      doorCenter >= center ? interior.minX + 0.6 + length / 2 : interior.maxX - 0.6 - length / 2;
    const cz = north ? interior.minZ + 1.8 : interior.maxZ - 1.8;
    const blocksDoor =
      cx + length / 2 > store.entrance.minX - 0.8 && cx - length / 2 < store.entrance.maxX + 0.8;
    if (!blocksDoor) {
      addProp(b, { kind: 'counter', floor: store.floor, x: cx, y: y0, z: cz, rotY: 0 }, [
        centeredBox(cx, y0, cz, length, 1.1, 0.9),
      ]);
    }
  }
}

// ---------------------------------------------------------------------------
// Atrium: railings, escalators, fountain, benches, directory boards
// ---------------------------------------------------------------------------

function buildAtrium(b: Builder): void {
  const A = MALL.atrium;
  const E = MALL.escalator;
  const rt = MALL.railingThickness;
  const gapHalf = E.laneOffset + E.treadWidth / 2 + E.balustradeWidth;

  // Glass railings around the void on every upper floor, with a gap where escalators arrive.
  for (let f = 1; f < MALL.floorCount; f++) {
    const y0 = floorY(f);
    const y1 = y0 + MALL.railingHeight;
    const escalatorsArrive = f === 1;
    solid(b, 'railing', f, makeBox(-A.halfX - rt, y0, A.halfZ, A.halfX + rt, y1, A.halfZ + rt));
    solid(b, 'railing', f, makeBox(-A.halfX - rt, y0, -A.halfZ - rt, A.halfX + rt, y1, -A.halfZ));
    for (const sideSign of [1, -1] as const) {
      const x0 = sideSign > 0 ? A.halfX : -A.halfX - rt;
      const x1 = x0 + rt;
      if (escalatorsArrive) {
        solid(b, 'railing', f, makeBox(x0, y0, -A.halfZ, x1, y1, -gapHalf));
        solid(b, 'railing', f, makeBox(x0, y0, gapHalf, x1, y1, A.halfZ));
      } else {
        solid(b, 'railing', f, makeBox(x0, y0, -A.halfZ, x1, y1, A.halfZ));
      }
    }
  }

  // Escalators from the ground floor to floor 1. They stand inside the void and arrive at
  // its east and west edges, so no hole is needed in the upper slab.
  const rise = MALL.floorHeight;
  const run = rise / Math.tan((E.slopeDegrees * Math.PI) / 180);
  for (const sideSign of [1, -1] as const) {
    const xHigh = sideSign * A.halfX;
    const xLow = xHigh - sideSign * run;
    for (const lane of [-1, 1] as const) {
      const zc = lane * E.laneOffset;
      const ramp: Ramp = {
        minX: Math.min(xLow, xHigh),
        maxX: Math.max(xLow, xHigh),
        minZ: zc - E.treadWidth / 2,
        maxZ: zc + E.treadWidth / 2,
        axis: 'x',
        rise: sideSign,
        bottomY: floorY(0),
        topY: floorY(1),
      };
      b.layout.ramps.push(ramp);
      b.layout.escalators.push({
        floor: 0,
        ramp,
        direction: lane * sideSign < 0 ? 'up' : 'down',
        landingLength: E.landingLength,
      });

      // Collision: side rails and the solid body underneath, as small stepped boxes that
      // follow the slope (one big box would block the ramp itself).
      for (let i = 0; i < E.segments; i++) {
        const a = xLow + (sideSign * run * i) / E.segments;
        const c = xLow + (sideSign * run * (i + 1)) / E.segments;
        const s0 = Math.min(a, c);
        const s1 = Math.max(a, c);
        const heightLow = (rise * i) / E.segments;
        const heightHigh = (rise * (i + 1)) / E.segments;
        const railTop = heightHigh + E.railHeight;
        b.layout.colliders.push(
          makeBox(s0, 0, ramp.minZ - E.balustradeWidth, s1, railTop, ramp.minZ),
          makeBox(s0, 0, ramp.maxZ, s1, railTop, ramp.maxZ + E.balustradeWidth),
        );
        // The body stays 0.6 m below the ramp surface so it never trips the player walking on it.
        const bodyTop = heightLow - 0.6;
        if (bodyTop > 0.3) {
          b.layout.colliders.push(makeBox(s0, 0, ramp.minZ, s1, bodyTop, ramp.maxZ));
        }
      }
    }
  }

  // Ground floor plaza.
  const y = floorY(0);
  addProp(b, { kind: 'fountain', floor: 0, x: 0, y, z: 0, rotY: 0 }, [
    centeredBox(0, y, 0, 5.2, 0.6, 3.2),
    centeredBox(0, y, 0, 3.2, 0.6, 5.2),
    centeredBox(0, y, 0, 0.7, 2.2, 0.7),
  ]);
  for (const zSign of [1, -1]) {
    addProp(b, { kind: 'bench', floor: 0, x: 0, y, z: zSign * 4.0, rotY: 0 }, [
      centeredBox(0, y, zSign * 4.0, 2.2, 0.5, 0.6),
    ]);
    addProp(b, { kind: 'directory', floor: 0, x: 0, y, z: zSign * 6.8, rotY: 0 }, [
      centeredBox(0, y, zSign * 6.8, 1.8, 2.5, 0.4),
    ]);
    for (const xSign of [1, -1]) {
      addPlanter(b, 0, xSign * 3.0, zSign * 5.0);
    }
  }
}

function addPlanter(b: Builder, floor: number, x: number, z: number): void {
  const y = floorY(floor);
  addProp(b, { kind: 'planter', floor, x, y, z, rotY: 0 }, [centeredBox(x, y, z, 1.4, 0.8, 1.4)]);
}

// ---------------------------------------------------------------------------
// Corridor props: kiosks, planters, benches along the center line of each wing
// ---------------------------------------------------------------------------

function buildCorridorProps(b: Builder): void {
  for (let floor = 0; floor < MALL.floorCount; floor++) {
    const y = floorY(floor);
    for (const wing of [-1, 1]) {
      let kiosks = 0;
      const maxKiosks = floor === 0 ? 2 : 1;
      for (let distance = 24; distance <= 64; distance += 8) {
        const x = wing * distance;
        const roll = b.rng();
        let kind: PropKind | null = null;
        if (roll < 0.3 && kiosks < maxKiosks) kind = 'kiosk';
        else if (roll < 0.6) kind = 'planter';
        else if (roll < 0.85) kind = 'bench';

        if (kind === 'kiosk') {
          kiosks++;
          addProp(b, { kind, floor, x, y, z: 0, rotY: 0, label: pick(b.rng, KIOSK_NAMES) }, [
            centeredBox(x, y, 0, 3.2, 2.7, 2.2),
          ]);
        } else if (kind === 'planter') {
          addPlanter(b, floor, x, 0);
        } else if (kind === 'bench') {
          // Two benches back to back.
          for (const zSign of [1, -1]) {
            const z = zSign * 0.45;
            addProp(b, { kind, floor, x, y, z, rotY: 0 }, [centeredBox(x, y, z, 2.2, 0.5, 0.6)]);
          }
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Lights, exit signs, spawn points
// ---------------------------------------------------------------------------

function buildLights(b: Builder): void {
  const flickerChance = 0.06;
  for (let floor = 0; floor < MALL.floorCount; floor++) {
    const y = ceilingY(floor) - 0.05;
    for (const wing of [-1, 1]) {
      for (let d = 19; d <= 67; d += 6) {
        for (const z of [-4.5, 4.5]) {
          b.layout.lights.push({
            floor,
            x: wing * d,
            y,
            z,
            kind: 'corridor',
            flicker: chance(b.rng, flickerChance),
          });
        }
      }
    }
    // Under the galleries around the atrium (there is ceiling there, unlike over the void).
    for (let x = -15; x <= 15; x += 6) {
      for (const z of [-7.25, 7.25]) {
        b.layout.lights.push({
          floor,
          x,
          y,
          z,
          kind: 'corridor',
          flicker: chance(b.rng, flickerChance),
        });
      }
    }
    for (const store of b.layout.stores) {
      if (store.floor !== floor || !store.entrance) continue;
      const { interior } = store;
      for (let lx = interior.minX + 3; lx <= interior.maxX - 2; lx += 5) {
        for (let lz = interior.minZ + 3; lz <= interior.maxZ - 2; lz += 5) {
          b.layout.lights.push({
            floor,
            x: lx,
            y,
            z: lz,
            kind: 'store',
            flicker: chance(b.rng, flickerChance),
          });
        }
      }
    }
  }
}

/** Yaw that looks from (x, z) toward (tx, tz). See the yaw convention in movement.ts. */
function yawToward(x: number, z: number, tx: number, tz: number): number {
  return Math.atan2(-(tx - x), -(tz - z));
}

function buildExitsAndSpawns(b: Builder): void {
  for (let floor = 0; floor < MALL.floorCount; floor++) {
    for (const side of [-1, 1] as const) {
      b.layout.exits.push({
        floor,
        x: side * (L - WT - 0.06),
        y: floorY(floor) + 3.4,
        z: 0,
        facing: side === 1 ? -1 : 1,
      });
    }
  }

  // Spawn points: open floor space away from props, looking toward the atrium.
  const spots: [number, number, number][] = [
    [8, 0, 5],
    [-8, 0, -5],
    [8, 0, -5],
    [-8, 0, 5],
    [30, 0, 5],
    [-30, 0, -5],
    [50, 0, -5],
    [-50, 0, 5],
    [8, 1, 7.3],
    [-8, 1, -7.3],
    [30, 1, -5],
    [-30, 1, 5],
  ];
  for (const [x, floor, z] of spots) {
    if (floor >= MALL.floorCount) continue;
    b.layout.spawnPoints.push({ x, y: floorY(floor), z, yaw: yawToward(x, z, 0, z * 0.5) });
  }
}
