import storeZonesJson from '../data/storeZones.json';
import {
  expandRect,
  makeRect,
  rectsOverlap,
  subtractRanges,
  subtractRects,
  type Rect,
} from '../physics/geometry';
import { createRng, type Rng } from '../rng';
import { buildBasement } from './basement';
import { MallBuilder, SEALED_BOX, shuffled } from './builder';
import { MALL } from './config';
import { buildFoodCourt } from './foodCourt';
import { addInfoBoards, basementBenchSpot } from './furniture';
import type {
  LootSpot,
  LootZoneId,
  MallLayout,
  MaterialId,
  SolidKind,
  SpawnPoint,
  Store,
  Workbench,
  ZoneId,
} from './types';
import { buildVertical, ESCALATOR_HALF, placeElevators, rail, slabHoles } from './vertical';

/**
 * Seeded procedural mall generator: 4 shopping floors and a basement (Phase 8).
 *
 * The same seed ALWAYS produces the same mall, on every computer, because:
 *  - every random choice comes from our seeded RNG, in a fixed order,
 *  - we only use + - * / and Math.floor/min/max, whose results are exactly
 *    defined by the JavaScript standard. We avoid Math.sin/tan/atan2 here:
 *    the standard lets browsers return slightly different last digits for
 *    those, which could make two players' malls differ by a hair.
 *
 * So the server only has to send a short seed string, not the whole mall.
 */

interface StoreZone {
  readonly id: ZoneId;
  readonly label: string;
  readonly neon: string;
  readonly tint: string;
  readonly names: readonly string[];
  /** Used once every name in `names` is taken (Phase 8: twice as many stores). */
  readonly moreNames: readonly string[];
}

export const STORE_ZONES = storeZonesJson as readonly StoreZone[];

export { MALL };

const COLORS = {
  white: '#ffffff',
  wall: '#e7e9f0',
  outerWall: '#cfd5df',
  header: '#1a1f2e',
  pillar: '#eef1f6',
  basin: '#c9d2de',
  water: '#46b8ff',
  plant: '#47b45a',
  wood: '#b98352',
  ceilingLight: '#fff6e0',
  shelfBoard: '#d7dbe3',
  kiosk: ['#2f9bff', '#ff3fd8', '#ffd23f', '#3fffe0', '#ff8c42'],
  workbench: '#5a6270',
} as const;

export function generateMall(seed: string): MallLayout {
  const rng = createRng(`mall:${seed}`);
  const M = MALL;
  const halfW = M.WIDTH / 2;
  const halfD = M.DEPTH / 2;
  const concourseHalf = halfD - M.STORE_DEPTH; // 15 m: concourse spans z = -15..15

  const stores: Store[] = [];
  // Loot spots use their OWN random stream. If they used `rng`, adding them
  // would shift every random number after them, and every mall from Phase 1-2
  // would come out different for the same seed.
  const b = new MallBuilder(createRng(`loot-spots:${seed}`));
  const { solids, signs } = b;
  const solid = b.solid.bind(b);
  const deco = b.deco.bind(b);
  const addLootSpots = b.addLootSpots.bind(b);

  // --- Atrium: the big opening in the middle that goes through every floor. ---
  const atriumLength = rng.int(20, 23) * 2; // 40..46 m, even so the center stays on whole meters
  const atriumCenterX = rng.int(-6, 6);
  const atrium = makeRect(
    atriumCenterX - atriumLength / 2,
    -M.ATRIUM_DEPTH / 2,
    atriumCenterX + atriumLength / 2,
    M.ATRIUM_DEPTH / 2,
  );

  const elevators = placeElevators(atrium);
  b.elevators.push(...elevators);

  // --- Floors, roof and outer walls. ---
  const fullFloor = makeRect(-halfW, -halfD, halfW, halfD);
  const bottom = M.MIN_FLOOR * M.FLOOR_HEIGHT;
  solid('slab', 'concrete', COLORS.white, -halfW, bottom - M.SLAB, -halfD, halfW, bottom, halfD);
  for (let floor = M.MIN_FLOOR + 1; floor <= M.FLOORS; floor++) {
    const top = floor * M.FLOOR_HEIGHT;
    // The top "floor" is the roof; the atrium hole there is the skylight.
    const material: MaterialId = floor === M.FLOORS ? 'concrete' : 'floor';
    // The ground floor is closed under the atrium; every floor has holes for
    // the stairs, escalators and elevators that come up through it (Phase 8).
    const holes = [...(floor > 0 ? [atrium] : []), ...slabHoles(floor, elevators)];
    for (const piece of subtractRects(fullFloor, holes)) {
      solid(
        'slab',
        material,
        COLORS.white,
        piece.minX,
        top - M.SLAB,
        piece.minZ,
        piece.maxX,
        top,
        piece.maxZ,
      );
    }
  }
  const wallTop = M.FLOORS * M.FLOOR_HEIGHT;
  const t = 0.5;
  solid(
    'wall',
    'paint',
    COLORS.outerWall,
    -halfW - t,
    bottom - M.SLAB,
    -halfD - t,
    -halfW,
    wallTop,
    halfD + t,
  );
  solid(
    'wall',
    'paint',
    COLORS.outerWall,
    halfW,
    bottom - M.SLAB,
    -halfD - t,
    halfW + t,
    wallTop,
    halfD + t,
  );
  solid(
    'wall',
    'paint',
    COLORS.outerWall,
    -halfW,
    bottom - M.SLAB,
    -halfD - t,
    halfW,
    wallTop,
    -halfD,
  );
  solid(
    'wall',
    'paint',
    COLORS.outerWall,
    -halfW,
    bottom - M.SLAB,
    halfD,
    halfW,
    wallTop,
    halfD + t,
  );

  // --- Atrium pillars, from the ground to the roof. ---
  for (const [px, pz] of [
    [atrium.minX, atrium.minZ],
    [atrium.maxX, atrium.minZ],
    [atrium.minX, atrium.maxZ],
    [atrium.maxX, atrium.maxZ],
  ] as const) {
    solid('pillar', 'paint', COLORS.pillar, px - 0.5, 0, pz - 0.5, px + 0.5, wallTop, pz + 0.5);
  }

  // --- Escalators, stairwells and elevators (vertical.ts). ---
  buildVertical(b, atrium, elevators);
  const escalatorGap = ESCALATOR_HALF;

  // --- Fountain in the middle of the ground-floor atrium. ---
  const fountainX = atriumCenterX;
  solid('fountain', 'concrete', COLORS.basin, fountainX - 3, 0, -3, fountainX + 3, 0.6, 3);
  deco('water', COLORS.water, fountainX - 2.7, 0.6, -2.7, fountainX + 2.7, 0.63, 2.7);
  solid('fountain', 'metal', COLORS.white, fountainX - 0.4, 0.6, -0.4, fountainX + 0.4, 2.4, 0.4);

  // --- Spawn points (chosen before decor so decor can stay out of their way). ---
  const spawnPoints: SpawnPoint[] = [];
  // yaw 0 faces -Z, PI faces +Z, PI/2 faces -X, -PI/2 faces +X.
  const faceTowardAtrium = (x: number): number => (x < atriumCenterX ? -Math.PI / 2 : Math.PI / 2);
  for (const z of [-4, 4]) {
    spawnPoints.push({ x: atrium.minX - 8, y: 0, z, yaw: faceTowardAtrium(atrium.minX - 8) });
    spawnPoints.push({ x: atrium.maxX + 8, y: 0, z, yaw: faceTowardAtrium(atrium.maxX + 8) });
  }
  spawnPoints.push({ x: atriumCenterX, y: 0, z: -11, yaw: Math.PI });
  spawnPoints.push({ x: atriumCenterX, y: 0, z: 11, yaw: 0 });
  for (let floor = 1; floor < M.FLOORS; floor++) {
    const y = floor * M.FLOOR_HEIGHT;
    for (const dx of [-12, 12]) {
      spawnPoints.push({ x: atriumCenterX + dx, y, z: -11, yaw: Math.PI });
      spawnPoints.push({ x: atriumCenterX + dx, y, z: 11, yaw: 0 });
    }
  }
  const spawnKeepClear = spawnPoints.map((s) => ({
    floor: Math.round(s.y / M.FLOOR_HEIGHT),
    rect: makeRect(s.x - 2.5, s.z - 2.5, s.x + 2.5, s.z + 2.5),
  }));

  // --- Stores, floor by floor. ---
  const boxRng = createRng(`sealed-boxes:${seed}`);
  const usedNames = new Set<string>();
  for (let floor = 0; floor < M.FLOORS; floor++) {
    const y0 = floor * M.FLOOR_HEIGHT;
    const ceiling = y0 + M.FLOOR_HEIGHT - M.SLAB;
    const doorApproaches: Rect[] = [];

    for (const side of ['north', 'south'] as const) {
      const zones = shuffled(rng, STORE_ZONES);
      // The food court takes the middle of one row (Phase 8).
      const withFoodCourt = floor === M.FOOD_COURT_FLOOR && side === 'north';
      const runs: [number, number][] = withFoodCourt
        ? [
            [-halfW, -M.FOOD_COURT_HALF],
            [M.FOOD_COURT_HALF, halfW],
          ]
        : [[-halfW, halfW]];
      const shops: [number, number][] = [];
      for (const [from, to] of runs) {
        const edges = partition(rng, from, to, 12, 20);
        for (let i = 0; i < edges.length - 1; i++) shops.push([edges[i]!, edges[i + 1]!]);
      }
      if (withFoodCourt) {
        // The wall between the food court and the store east of it (every
        // store builds its own east wall).
        const x = M.FOOD_COURT_HALF;
        const w = M.WALL / 2;
        solid('wall', 'paint', COLORS.wall, x - w, y0, concourseHalf, x + w, ceiling, halfD);
      }
      for (const [i, [minX, maxX]] of shops.entries()) {
        const zone = zones[i % zones.length]!;
        const store = buildStore(floor, side, minX, maxX, zone, y0, ceiling, i);
        stores.push(store);
        const frontZ = side === 'north' ? concourseHalf : -concourseHalf;
        doorApproaches.push(
          side === 'north'
            ? makeRect(store.doorMinX - 0.5, frontZ - 4, store.doorMaxX + 0.5, frontZ)
            : makeRect(store.doorMinX - 0.5, frontZ, store.doorMaxX + 0.5, frontZ + 4),
        );
      }
    }

    // Concourse ceiling light strips (away from the atrium opening).
    for (const z of [-11, 11]) {
      for (let x = -halfW + 4; x + 4 <= halfW - 4; x += 6) {
        deco('light', COLORS.ceilingLight, x, ceiling - 0.06, z - 0.3, x + 4, ceiling, z + 0.3);
      }
    }

    // Upper floors: glass railing around the atrium opening, with gaps where
    // the escalators arrive.
    if (floor > 0) {
      const r = 0.1;
      // Gaps where the elevators stop (their own wall closes the gap), and on
      // floor 1 where the atrium escalators arrive.
      const gap = (side: 1 | -1): [number, number][] =>
        elevators.filter((e) => e.doorSide === side).map((e) => [e.minX - 0.12, e.maxX + 0.12]);
      for (const [x0, x1] of subtractRanges(atrium.minX - r, atrium.maxX + r, gap(1))) {
        rail(b, y0, x0, atrium.maxZ, x1, atrium.maxZ + r);
      }
      for (const [x0, x1] of subtractRanges(atrium.minX - r, atrium.maxX + r, gap(-1))) {
        rail(b, y0, x0, atrium.minZ - r, x1, atrium.minZ);
      }
      const ends: [number, number][] = floor === 1 ? [[-escalatorGap, escalatorGap]] : [];
      for (const [z0, z1] of subtractRanges(atrium.minZ, atrium.maxZ, ends)) {
        rail(b, y0, atrium.minX - r, z0, atrium.minX, z1);
        rail(b, y0, atrium.maxX, z0, atrium.maxX + r, z1);
      }
    }

    // Benches, planters and kiosks in the concourse.
    const keepClear: Rect[] = [
      expandRect(atrium, 2.5),
      ...b.clearOn(floor),
      ...doorApproaches,
      ...spawnKeepClear.filter((s) => s.floor === floor).map((s) => s.rect),
    ];
    const placed: Rect[] = [];
    for (let x = -halfW + 6; x <= halfW - 6; x += 8) {
      for (const z of [-10.5, -4, 4, 10.5]) {
        if (!rng.chance(0.4)) continue;
        const cx = x + rng.int(-2, 2) * 0.5;
        const roll = rng.int(0, 4);
        const kind: SolidKind = roll <= 1 ? 'bench' : roll <= 3 ? 'planter' : 'kiosk';
        const [w, d] = kind === 'bench' ? [2.4, 0.6] : kind === 'planter' ? [1.4, 1.4] : [3, 1.6];
        const footprint = makeRect(cx - w / 2, z - d / 2, cx + w / 2, z + d / 2);
        const blocked =
          keepClear.some((k) => rectsOverlap(k, footprint)) ||
          placed.some((p) => rectsOverlap(expandRect(p, 1.5), footprint));
        if (blocked) continue;
        placed.push(footprint);
        const { minX, minZ, maxX, maxZ } = footprint;
        if (kind === 'bench') {
          solid('bench', 'wood', COLORS.wood, minX, y0, minZ, maxX, y0 + 0.45, maxZ);
        } else if (kind === 'planter') {
          solid('planter', 'concrete', COLORS.basin, minX, y0, minZ, maxX, y0 + 0.8, maxZ);
          // Same footprint as the pot, so there is no ledge to stand on.
          solid('planter', 'plant', COLORS.plant, minX, y0 + 0.8, minZ, maxX, y0 + 1.7, maxZ);
        } else {
          solid('kiosk', 'paint', rng.pick(COLORS.kiosk), minX, y0, minZ, maxX, y0 + 1.1, maxZ);
          // Kiosks are food stalls: a snack on every floor.
          addLootSpots(
            [-0.8, 0.8].map((dx) => ({
              x: cx + dx,
              y: y0 + 1.14,
              z,
              floor,
              zone: 'foodcourt' as LootZoneId,
              surface: 'kiosk' as const,
            })),
            2,
          );
          deco(
            'light',
            COLORS.ceilingLight,
            minX + 0.2,
            y0 + 1.1,
            minZ + 0.2,
            maxX - 0.2,
            y0 + 1.14,
            maxZ - 0.2,
          );
        }
      }
    }
  }

  function buildStore(
    floor: number,
    side: 'north' | 'south',
    minX: number,
    maxX: number,
    zone: StoreZone,
    y0: number,
    ceiling: number,
    index: number,
  ): Store {
    const inward = side === 'north' ? 1 : -1; // direction from the shop window into the store
    const frontZ = side === 'north' ? concourseHalf : -concourseHalf;
    const backZ = side === 'north' ? halfD : -halfD;
    const minZ = Math.min(frontZ, backZ);
    const maxZ = Math.max(frontZ, backZ);
    const half = M.WALL / 2;
    const storeWidth = maxX - minX;

    // Party wall on the east side (the outer wall closes the last store).
    const lastInRow = maxX >= halfW;
    if (!lastInRow) {
      solid('wall', 'paint', COLORS.wall, maxX - half, y0, minZ, maxX + half, ceiling, maxZ);
    }

    // Door position.
    const doorWidth = rng.int(4, 6);
    const lowest = minX + 2 + doorWidth / 2;
    const highest = maxX - 2 - doorWidth / 2;
    const doorCenter = Math.round(rng.range(lowest, highest) * 2) / 2;
    const doorMinX = doorCenter - doorWidth / 2;
    const doorMaxX = doorCenter + doorWidth / 2;

    // Shop front: dark sign band, glass windows, metal posts beside the door.
    const fz0 = frontZ - half;
    const fz1 = frontZ + half;
    const glassTop = y0 + M.STOREFRONT_HEIGHT;
    solid('storefront', 'dark', COLORS.header, minX, glassTop, fz0, maxX, ceiling, fz1);
    solid('storefront', 'metal', COLORS.white, doorMinX - 0.3, y0, fz0, doorMinX, glassTop, fz1);
    solid('storefront', 'metal', COLORS.white, doorMaxX, y0, fz0, doorMaxX + 0.3, glassTop, fz1);
    const glassLeft = minX + (minX <= -halfW ? 0 : half);
    const glassRight = maxX - (lastInRow ? 0 : half);
    if (doorMinX - 0.3 - glassLeft > 0.05) {
      solid(
        'glass',
        'glass',
        COLORS.white,
        glassLeft,
        y0,
        frontZ - 0.05,
        doorMinX - 0.3,
        glassTop,
        frontZ + 0.05,
      );
    }
    if (glassRight - (doorMaxX + 0.3) > 0.05) {
      solid(
        'glass',
        'glass',
        COLORS.white,
        doorMaxX + 0.3,
        y0,
        frontZ - 0.05,
        glassRight,
        glassTop,
        frontZ + 0.05,
      );
    }

    // Interior: shelf rows with an aisle straight back from the door, a wall
    // shelf along the back, and a counter near the entrance.
    const shelfHeight = rng.pick([1.6, 1.9, 2.2]);
    const innerMin = minX + 1.2;
    const innerMax = maxX - 1.2;
    const aisle: [number, number] = [doorCenter - 1.4, doorCenter + 1.4];
    const loot: Omit<LootSpot, 'id'>[] = [];
    const shelfLevels = shelfHeight >= 1.9 ? [0.45, 1.05, 1.55] : [0.45, 1.05];
    const shelfSpots = (x0: number, x1: number, faceZ: number, outward: 1 | -1): void => {
      // Shelf boards sticking out of the face (drawn only, no collision), so the
      // items look like they stand on something instead of floating.
      for (const level of shelfLevels) {
        const z0 = faceZ;
        const z1 = faceZ + outward * (M.LOOT_FACE_OFFSET + 0.12);
        deco(
          'shelf',
          COLORS.shelfBoard,
          x0 + 0.05,
          y0 + level - 0.04,
          Math.min(z0, z1),
          x1 - 0.05,
          y0 + level,
          Math.max(z0, z1),
        );
      }
      for (let x = x0 + 0.8; x <= x1 - 0.6; x += M.LOOT_SPACING) {
        for (const level of shelfLevels) {
          loot.push({
            x,
            y: y0 + level,
            z: faceZ + outward * M.LOOT_FACE_OFFSET,
            floor,
            zone: zone.id,
            surface: 'shelf',
          });
        }
      }
    };
    for (let depth = 5.5; depth <= M.STORE_DEPTH - 3; depth += 3) {
      const zc = frontZ + inward * depth;
      for (const [x0, x1] of subtractRanges(innerMin, innerMax, [aisle])) {
        if (x1 - x0 < 1.5) continue;
        solid('shelf', 'shelf', zone.tint, x0, y0, zc - 0.35, x1, y0 + shelfHeight, zc + 0.35);
        shelfSpots(x0, x1, zc - 0.35, -1);
        shelfSpots(x0, x1, zc + 0.35, 1);
      }
    }
    const backInner = backZ - inward * (half + 0.01);
    solid(
      'shelf',
      'shelf',
      zone.tint,
      minX + 0.5,
      y0,
      Math.min(backInner, backInner - inward * 0.6),
      maxX - 0.5,
      y0 + 2.4,
      Math.max(backInner, backInner - inward * 0.6),
    );
    shelfSpots(minX + 0.5, maxX - 0.5, backInner - inward * 0.6, -inward as 1 | -1);
    const leftRoom = doorMinX - minX;
    const rightRoom = maxX - doorMaxX;
    const counterX0 = leftRoom >= rightRoom ? minX + 1.5 : doorMaxX + 1;
    const counterX1 = leftRoom >= rightRoom ? doorMinX - 1 : maxX - 1.5;
    if (counterX1 - counterX0 >= 1.5) {
      const width = Math.min(3, counterX1 - counterX0);
      const zA = frontZ + inward * 2;
      const zB = frontZ + inward * 3;
      solid(
        'counter',
        'wood',
        COLORS.wood,
        counterX0,
        y0,
        Math.min(zA, zB),
        counterX0 + width,
        y0 + 1,
        Math.max(zA, zB),
      );
      for (let x = counterX0 + 0.6; x <= counterX0 + width - 0.5; x += 1.2) {
        loot.push({ x, y: y0 + 1, z: (zA + zB) / 2, floor, zone: zone.id, surface: 'counter' });
      }
    }
    // A store has far more shelf space than items: keep a random handful.
    addLootSpots(loot, Math.min(18, Math.max(8, Math.round(storeWidth * 0.8))));

    // Some stores have a sealed box in the free front corner (Phase 8).
    const cornerRoom = leftRoom >= rightRoom ? rightRoom : leftRoom;
    if (cornerRoom >= 2.4 && boxRng.chance(0.5)) {
      const x =
        leftRoom >= rightRoom
          ? maxX - 0.4 - SEALED_BOX.WIDTH / 2
          : minX + 0.4 + SEALED_BOX.WIDTH / 2;
      b.addSealedBox(floor, y0, x, frontZ + inward * 1.1, zone.id);
    }

    // Ceiling light panels tinted with the zone color.
    for (let depth = 3.5; depth <= M.STORE_DEPTH - 2; depth += 4) {
      const zc = frontZ + inward * depth;
      for (let x = minX + 2; x + 1.6 <= maxX - 1.5; x += 3.5) {
        deco('light', zone.tint, x, ceiling - 0.05, zc - 0.25, x + 1.6, ceiling, zc + 0.25);
      }
    }

    // Neon sign above the door, on the concourse side of the dark band.
    const name = pickName(zone);
    const signWidth = Math.min(storeWidth - 2, 9);
    const signX = Math.max(
      minX + signWidth / 2 + 0.5,
      Math.min(doorCenter, maxX - signWidth / 2 - 0.5),
    );
    signs.push({
      text: name,
      color: zone.neon,
      x: signX,
      y: (glassTop + ceiling) / 2,
      z: frontZ - inward * (half + 0.02),
      width: signWidth,
      height: signWidth / 8,
      facing: side === 'north' ? -1 : 1,
    });

    return {
      id: `f${floor}-${side}-${index}`,
      name,
      zone: zone.id,
      floor,
      side,
      minX,
      maxX,
      minZ,
      maxZ,
      doorMinX,
      doorMaxX,
    };
  }

  function pickName(zone: StoreZone): string {
    for (const name of shuffled(rng, zone.names)) {
      if (!usedNames.has(name)) {
        usedNames.add(name);
        return name;
      }
    }
    // Phase 8 names. No random pick here, so older seeds keep their store names.
    for (const name of zone.moreNames) {
      if (!usedNames.has(name)) {
        usedNames.add(name);
        return name;
      }
    }
    // Every name of this zone is taken: number the branches.
    let n = 2;
    while (usedNames.has(`${zone.names[0]} ${n}`)) n++;
    const name = `${zone.names[0]} ${n}`;
    usedNames.add(name);
    return name;
  }

  // --- The food court and the basement (Phase 8), with their own random streams. ---
  buildFoodCourt(b, createRng(`food-court:${seed}`));
  const secretDoor = buildBasement(b, createRng(`basement:${seed}`));

  // --- Fusion Workbenches (Phase 4): two in the atrium, one in every repair shop. ---
  // Fixed positions, no random numbers: adding them changes nothing else in
  // the mall, so every Phase 1-3 seed still gives the same layout and loot.
  const workbenches: Workbench[] = [];
  const addWorkbench = (
    place: string,
    floor: number,
    minX: number,
    minZ: number,
    maxX: number,
    maxZ: number,
  ): void => {
    const y0 = floor * M.FLOOR_HEIGHT;
    const top = y0 + M.WORKBENCH_HEIGHT;
    solid('workbench', 'metal', COLORS.workbench, minX, y0, minZ, maxX, top, maxZ);
    workbenches.push({
      id: workbenches.length,
      floor,
      place,
      minX,
      minY: y0,
      minZ,
      maxX,
      maxY: top,
      maxZ,
      x: (minX + maxX) / 2,
      y: top,
      z: (minZ + maxZ) / 2,
    });
  };
  {
    const w = M.WORKBENCH_LENGTH / 2;
    const d = M.WORKBENCH_DEPTH / 2;
    // Between the fountain (3 m) and the escalators (from 11.3 m), off the middle line.
    addWorkbench('atrium', 0, atriumCenterX - 7.5 - w, 5 - d, atriumCenterX - 7.5 + w, 5 + d);
    addWorkbench('atrium', 0, atriumCenterX + 7.5 - w, -5 - d, atriumCenterX + 7.5 + w, -5 + d);
  }
  for (const store of stores) {
    if (store.zone !== 'repair') continue;
    // Back corner of the shop, between the last shelf row and the wall shelf.
    const frontZ = store.side === 'north' ? concourseHalf : -concourseHalf;
    const inward = store.side === 'north' ? 1 : -1;
    const zA = frontZ + inward * 16.4;
    const zB = frontZ + inward * (16.4 + M.WORKBENCH_DEPTH);
    addWorkbench(
      store.id,
      store.floor,
      store.minX + 0.6,
      Math.min(zA, zB),
      store.minX + 0.6 + M.WORKBENCH_LENGTH,
      Math.max(zA, zB),
    );
  }
  // Phase 10: one more in the basement (spec 8.1), and the info boards. Last, so
  // the ids of the older benches stay the same.
  const spot = basementBenchSpot(b);
  if (spot) addWorkbench('warehouse', M.MIN_FLOOR, spot.minX, spot.minZ, spot.maxX, spot.maxZ);
  const infoBoards = addInfoBoards(b);

  return {
    seed,
    width: M.WIDTH,
    depth: M.DEPTH,
    floorHeight: M.FLOOR_HEIGHT,
    floors: M.FLOORS,
    minFloor: M.MIN_FLOOR,
    atrium,
    solids,
    decor: b.decor,
    ramps: b.ramps,
    stores,
    signs,
    spawnPoints,
    lootSpots: b.lootSpots,
    workbenches,
    areas: b.areas,
    elevators: b.elevators,
    stairs: b.stairs,
    sealedBoxes: b.sealedBoxes,
    secretDoor,
    wayfinding: b.wayfinding,
    infoBoards,
  };
}

/** Cuts [from, to] into random whole-meter widths between minWidth and maxWidth. */
function partition(
  rng: Rng,
  from: number,
  to: number,
  minWidth: number,
  maxWidth: number,
): number[] {
  const edges = [from];
  let x = from;
  while (to - x > maxWidth) {
    const remaining = to - x;
    // 21..23 m left can't be split into two stores of at least 12 m, so the
    // last store simply gets a bit wider than maxWidth.
    if (remaining < 2 * minWidth) break;
    x += rng.int(minWidth, Math.min(maxWidth, remaining - minWidth));
    edges.push(x);
  }
  edges.push(to);
  return edges;
}
