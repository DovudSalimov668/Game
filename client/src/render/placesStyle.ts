import {
  INFO_BOARD,
  rampHeightAt,
  STORE_ZONES,
  type MallLayout,
  type Solid,
} from '@overclock/shared';
import {
  BufferAttribute,
  Color,
  CylinderGeometry,
  SphereGeometry,
  TorusGeometry,
  type BufferGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { slotAt, slotOfFloor } from './floorSlots';
import type { BoxFn, FloorQuad, GlowFn, MallDetails } from './mallStyle';

/**
 * Phase 8: how the new places look: parked cars, pallet racks, server cabinets,
 * the food court's ovens and pots, stairs, sealed boxes. Like the rest of
 * mallStyle.ts this is only decoration: the collision boxes come from the
 * shared generator and stay exactly as they are.
 */

const c = (hex: string) => new Color(hex);
const dim = (hex: string, k: number) => new Color(hex).multiplyScalar(k);

const GOODS = ['#c99a5b', '#b98352', '#d9b98a', '#3a6ea5', '#e8eaef', '#51cf66', '#ff6b6b'];
const CARPET = '#8f2430';

export function addPlaces(
  layout: MallLayout,
  details: MallDetails,
  random: () => number,
  box: BoxFn,
  glow: GlowFn,
): void {
  addFloors(layout, details, box);
  addStairs(layout, box);
  for (const s of layout.solids) {
    const draw = DRAW[s.kind];
    if (!draw) continue;
    details.skipSolids.add(s);
    draw(s, { layout, details, random, box, glow });
  }
}

interface Tools {
  layout: MallLayout;
  details: MallDetails;
  random: () => number;
  box: BoxFn;
  glow: GlowFn;
}

const DRAW: Partial<Record<Solid['kind'], (s: Solid, t: Tools) => void>> = {
  car,
  forklift,
  pallet,
  rack,
  server,
  locker,
  foodcounter,
  tandoor,
  kazan,
  grill,
  tapchan,
  table,
  seat: table,
  sealedbox,
  infoboard,
};

/** Floor colors of the areas, parking lines, and the yellow lanes of the warehouse. */
function addFloors(layout: MallLayout, details: MallDetails, box: BoxFn): void {
  const colors = {
    foodcourt: '#6b4a34',
    serverroom: '#141a2c',
    lair: '#33413d',
    warehouse: null,
    parking: null,
  } as const;
  for (const area of layout.areas) {
    const y = area.floor * layout.floorHeight;
    const overlay = details.overlays[slotOfFloor(layout, area.floor)]!;
    const color = colors[area.kind];
    if (color) {
      overlay.push({
        x0: area.minX + 0.05,
        x1: area.maxX - 0.05,
        z0: area.minZ + 0.05,
        z1: area.maxZ - 0.05,
        y: y + 0.004,
        color: c(color),
      });
    }
    const line = (x0: number, z0: number, x1: number, z1: number, hex: string): FloorQuad => ({
      x0,
      z0,
      x1,
      z1,
      y: y + 0.006,
      color: c(hex),
    });
    if (area.kind === 'parking') {
      // Bay lines: the cars stand between them (basement.ts, 3.2 m apart).
      for (const [z, from, to] of [
        [-31.6, -66, -4],
        [-18.3, -66, -4],
        [-13.7, -66, -4],
        [31.6, -66, -49],
      ] as const) {
        for (let x = from - 1.6; x <= to + 1.7; x += 3.2) {
          overlay.push(line(x - 0.05, z - 2.2, x + 0.05, z + 2.2, '#b9c0d0'));
        }
      }
    } else if (area.kind === 'warehouse') {
      for (const x of [24.5 - 1.2, 24.5 + 1.2, 41.5 - 1.2, 41.5 + 1.2]) {
        overlay.push(line(x - 0.06, area.minZ + 1, x + 0.06, area.maxZ - 1, '#c9a227'));
      }
      overlay.push(line(area.minX + 1, -9.6, area.maxX - 4, -9.48, '#c9a227'));
      overlay.push(line(area.minX + 1, 10.4, area.maxX - 4, 10.52, '#c9a227'));
      // Roll-up doors of the loading dock.
      for (const x of [57, 61, 65]) {
        box('metal', '#8d93a6', x - 1.6, y, area.maxZ - 0.06, x + 1.6, y + 3.4, area.maxZ);
        for (let k = 0.4; k < 3.3; k += 0.45) {
          box(
            'dark',
            '#5a6270',
            x - 1.6,
            y + k,
            area.maxZ - 0.09,
            x + 1.6,
            y + k + 0.04,
            area.maxZ,
          );
        }
      }
    } else if (area.kind === 'foodcourt') {
      // A blue band of tiles and an ornament along the back wall.
      box(
        'paint',
        '#1f6f8b',
        area.minX + 0.2,
        y,
        area.maxZ - 0.02,
        area.maxX - 0.2,
        y + 2.9,
        area.maxZ,
      );
      for (let x = area.minX + 1; x < area.maxX - 1; x += 1.6) {
        box('paint', '#e8d6a8', x, y + 2.2, area.maxZ - 0.04, x + 0.8, y + 2.55, area.maxZ);
      }
      box(
        'light',
        '#ffb347',
        area.minX + 0.5,
        y + 3.0,
        area.maxZ - 0.04,
        area.maxX - 0.5,
        y + 3.08,
        area.maxZ,
      );
    } else if (area.kind === 'serverroom') {
      box(
        'light',
        '#2f9bff',
        area.minX + 0.3,
        y + 4.2,
        area.maxZ - 0.05,
        area.maxX - 0.3,
        y + 4.28,
        area.maxZ,
      );
      box(
        'light',
        '#2f9bff',
        area.minX + 0.3,
        y + 4.2,
        area.minZ,
        area.maxX - 0.3,
        y + 4.28,
        area.minZ + 0.05,
      );
    }
  }
}

/** Real steps on the stair ramps (you walk on the smooth slope under them). */
function addStairs(layout: MallLayout, box: BoxFn): void {
  const STEPS = 12;
  for (const ramp of layout.ramps) {
    if (ramp.kind !== 'stairs') continue;
    const depth = (ramp.maxZ - ramp.minZ) / STEPS;
    const x = (ramp.minX + ramp.maxX) / 2;
    for (let i = 0; i < STEPS; i++) {
      const z0 = ramp.minZ + i * depth;
      const top = rampHeightAt(ramp, x, z0 + depth / 2);
      box('concrete', '#e2e5f0', ramp.minX, top - 0.3, z0, ramp.maxX, top, z0 + depth);
      const front = ramp.ascending === 1 ? z0 : z0 + depth - 0.05;
      box('paint', '#ffd43b', ramp.minX, top, front, ramp.maxX, top + 0.004, front + 0.05);
    }
  }
}

/** A toy electric car. The generator makes two boxes (body and cabin); we draw both from the body. */
function car(s: Solid, { box, glow }: Tools): void {
  if (s.material === 'dark') return; // the cabin is drawn with the body
  const { minX, maxX, minY: y, minZ, maxZ } = s;
  const x = (minX + maxX) / 2;
  const z = (minZ + maxZ) / 2;
  box('paint', s.color, minX, y + 0.22, minZ, maxX, y + 0.72, maxZ);
  box('paint', s.color, minX + 0.06, y + 0.72, minZ + 0.1, maxX - 0.06, y + 0.85, maxZ - 0.2);
  box('dark', '#1d2130', x - 0.75, y + 0.85, z - 1.1, x + 0.75, y + 1.36, z + 0.9);
  box('paint', s.color, x - 0.7, y + 1.36, z - 0.95, x + 0.7, y + 1.45, z + 0.75);
  for (const dz of [-1.35, 1.3]) {
    for (const side of [-1, 1]) {
      const wx = x + side * 0.8;
      box('dark', '#0b0d12', wx - 0.13, y, z + dz - 0.32, wx + 0.13, y + 0.62, z + dz + 0.32);
      box(
        'metal',
        '#c9ced6',
        wx + side * 0.1,
        y + 0.2,
        z + dz - 0.12,
        wx + side * 0.14,
        y + 0.42,
        z + dz + 0.12,
      );
    }
  }
  box('light', '#dff4ff', x - 0.78, y + 0.5, minZ - 0.01, x - 0.4, y + 0.6, minZ + 0.02);
  box('light', '#dff4ff', x + 0.4, y + 0.5, minZ - 0.01, x + 0.78, y + 0.6, minZ + 0.02);
  box('light', '#ff3b30', x - 0.8, y + 0.55, maxZ - 0.02, x + 0.8, y + 0.6, maxZ + 0.01);
  glow(y + 0.012, x, minZ - 0.8, 2.2, 1.8, dim('#dff4ff', 0.07));
}

function forklift(s: Solid, { box }: Tools): void {
  const { minX, maxX, minY: y, minZ, maxZ } = s;
  if (s.material === 'dark') {
    // Cage and seat.
    for (const x of [minX, maxX - 0.07]) {
      for (const z of [minZ, maxZ - 0.07])
        box('dark', '#1d2130', x, y, z, x + 0.07, s.maxY, z + 0.07);
    }
    box('dark', '#1d2130', minX, s.maxY - 0.07, minZ, maxX, s.maxY, maxZ);
    box('dark', '#3a4150', minX + 0.3, y, minZ + 0.4, maxX - 0.3, y + 0.5, maxZ - 0.2);
    box('light', '#ff922b', minX + 0.5, s.maxY, minZ + 0.4, maxX - 0.5, s.maxY + 0.1, minZ + 0.6);
    return;
  }
  box('paint', s.color, minX, y + 0.25, minZ + 0.35, maxX, s.maxY, maxZ);
  box('dark', '#1d2130', minX, y + 0.2, minZ + 0.33, maxX, y + 0.32, maxZ);
  for (const z of [minZ + 0.6, maxZ - 0.35]) {
    for (const x of [minX - 0.03, maxX - 0.17])
      box('dark', '#0b0d12', x, y, z - 0.25, x + 0.2, y + 0.5, z + 0.25);
  }
  // Mast and forks.
  for (const x of [minX + 0.15, maxX - 0.25]) {
    box('metal', '#5a6270', x, y, minZ + 0.2, x + 0.1, y + 2.2, minZ + 0.32);
    box('metal', '#c9ced6', x, y + 0.12, minZ - 0.6, x + 0.12, y + 0.17, minZ + 0.25);
  }
}

/** A wooden pallet with goods, or (painted) a shipping container. */
function pallet(s: Solid, { box, random }: Tools): void {
  const { minX, maxX, minY: y, minZ, maxZ, maxY } = s;
  if (s.material === 'paint') {
    box('paint', s.color, minX, y, minZ, maxX, maxY, maxZ);
    for (let z = minZ + 0.25; z < maxZ - 0.1; z += 0.5) {
      box('paint', dim(s.color, 0.75), minX - 0.03, y + 0.1, z, maxX + 0.03, maxY - 0.1, z + 0.12);
    }
    for (const x of [minX + 0.25, (minX + maxX) / 2, maxX - 0.3]) {
      box('metal', '#c9ced6', x, y + 0.15, minZ - 0.05, x + 0.05, maxY - 0.15, minZ);
    }
    return;
  }
  box('wood', '#a9743f', minX, y + 0.1, minZ, maxX, y + 0.15, maxZ);
  for (const x of [minX, (minX + maxX) / 2 - 0.05, maxX - 0.1]) {
    box('wood', '#7b5630', x, y, minZ, x + 0.1, y + 0.1, maxZ);
  }
  const half = (maxX - minX) / 2;
  for (let level = y + 0.15; level < maxY - 0.1; level += 0.42) {
    const top = Math.min(maxY, level + 0.4);
    for (const x of [minX + 0.03, minX + half + 0.01]) {
      for (const z of [minZ + 0.03, minZ + half + 0.01]) {
        const color = GOODS[Math.floor(random() * 3)]!;
        box('wood', color, x, level, z, x + half - 0.05, top, z + half - 0.05);
      }
    }
  }
}

/** A pallet rack: orange uprights, blue beams, boxes on three levels. */
function rack(s: Solid, { layout, details, box, random }: Tools): void {
  const { minX, maxX, minY: y, minZ, maxZ, maxY } = s;
  const levels = [0.45, 1.45, 2.5];
  const bays = Math.round((maxX - minX) / 4);
  for (let i = 0; i <= bays; i++) {
    const x = Math.min(maxX - 0.1, minX + (i * (maxX - minX)) / bays);
    for (const z of [minZ, maxZ - 0.1]) box('metal', '#ff922b', x, y, z, x + 0.1, maxY, z + 0.1);
  }
  for (const level of levels) {
    for (const z of [minZ, maxZ - 0.08]) {
      box('metal', '#3a6ea5', minX, y + level - 0.12, z, maxX, y + level, z + 0.08);
    }
    box('metal', '#8d93a6', minX, y + level - 0.03, minZ + 0.05, maxX, y + level, maxZ - 0.05);
  }
  const products = details.products[slotAt(layout, y)]!;
  for (const bottom of [0, ...levels]) {
    const next = levels.find((l) => l > bottom);
    const space = (next ? next - 0.12 : maxY - y) - bottom - 0.05;
    if (space < 0.2) continue;
    for (let x = minX + 0.6; x < maxX - 0.4; x += 0.85) {
      for (const z of [minZ + 0.38, maxZ - 0.38]) {
        if (random() < 0.35) continue;
        const sx = 0.5 + random() * 0.25;
        const sy = Math.min(space, 0.25 + random() * 0.5);
        products.push({
          x,
          y: y + bottom + sy / 2,
          z,
          sx,
          sy,
          sz: 0.5,
          color: c(GOODS[Math.floor(random() * GOODS.length)]!),
        });
      }
    }
  }
}

/** Server cabinets with blinking lights on both long sides. */
function server(s: Solid, { box, glow, random }: Tools): void {
  const { minX, maxX, minY: y, minZ, maxZ, maxY } = s;
  box('dark', '#10141f', minX, y, minZ, maxX, maxY, maxZ);
  const colors = ['#4fd1ff', '#4fd1ff', '#7dffb0', '#ff3ad0', '#ffd23f'];
  for (let z = minZ + 0.05; z < maxZ - 0.5; z += 0.7) {
    for (const side of [-1, 1]) {
      const face = side < 0 ? minX : maxX;
      box('dark', '#1f2637', face, y + 0.1, z + 0.03, face + side * 0.02, maxY - 0.1, z + 0.64);
      for (let h = 0.25; h < 2; h += 0.17) {
        const width = 0.06 + random() * 0.35;
        box(
          'light',
          colors[Math.floor(random() * colors.length)]!,
          face + side * 0.02,
          y + h,
          z + 0.1,
          face + side * 0.03,
          y + h + 0.025,
          z + 0.1 + width,
        );
      }
    }
  }
  for (const side of [-1, 1]) {
    const x = side < 0 ? minX - 0.7 : maxX + 0.7;
    glow(y + 0.013, x, (minZ + maxZ) / 2, 1.8, maxZ - minZ, dim('#2f9bff', 0.22));
  }
}

function locker(s: Solid, { box }: Tools): void {
  box('metal', s.color, s.minX, s.minY, s.minZ, s.maxX - 0.03, s.maxY, s.maxZ);
  for (let i = 0; i < 3; i++) {
    const y = s.minY + 1.55 + i * 0.08;
    box('dark', '#2a3a42', s.minX + 0.25, y, s.minZ - 0.01, s.maxX - 0.3, y + 0.03, s.minZ);
  }
  box(
    'metal',
    '#c9ced6',
    s.maxX - 0.2,
    s.minY + 0.95,
    s.minZ - 0.04,
    s.maxX - 0.14,
    s.minY + 1.15,
    s.minZ,
  );
}

function foodcounter(s: Solid, { box, glow }: Tools): void {
  const { minX, maxX, minY: y, minZ, maxZ, maxY } = s;
  box('wood', '#8a5a34', minX, y, minZ + 0.05, maxX, maxY - 0.06, maxZ);
  box('dark', '#2a1d16', minX - 0.05, maxY - 0.06, minZ - 0.08, maxX + 0.05, maxY, maxZ + 0.05);
  // An ikat-like zigzag of small tiles on the front.
  const tiles = ['#1f6f8b', '#e8d6a8', '#c2185b', '#e8d6a8'];
  let i = 0;
  for (let x = minX + 0.1; x < maxX - 0.25; x += 0.3) {
    const up = i % 2 ? 0.12 : 0;
    box('paint', tiles[i % 4]!, x, y + 0.35 + up, minZ + 0.03, x + 0.26, y + 0.6 + up, minZ + 0.05);
    i++;
  }
  box('light', '#ffb347', minX, y + 0.08, minZ + 0.03, maxX, y + 0.12, minZ + 0.05);
  glow(y + 0.013, (minX + maxX) / 2, minZ - 0.6, maxX - minX + 1, 2.4, dim('#ffb347', 0.2));
}

/** The clay oven for samsa and non: the dome is a round shape (see placeShapes). */
function tandoor(s: Solid, { box, glow }: Tools): void {
  const { minX, maxX, minY: y, minZ, maxZ } = s;
  box('concrete', '#8a5a3c', minX, y, minZ, maxX, y + 0.45, maxZ);
  const x = (minX + maxX) / 2;
  box('light', '#ff7b2a', x - 0.22, y + 0.62, minZ - 0.01, x + 0.22, y + 0.95, minZ + 0.06);
  glow(y + 0.013, x, minZ - 0.7, 2.2, 2, dim('#ff7b2a', 0.35));
}

function kazan(s: Solid, { box, glow }: Tools): void {
  const { minX, maxX, minY: y, minZ, maxZ } = s;
  const x = (minX + maxX) / 2;
  const z = (minZ + maxZ) / 2;
  box('concrete', '#7a4b33', minX + 0.1, y, minZ + 0.1, maxX - 0.1, y + 0.55, maxZ - 0.1);
  box('light', '#ff5a1f', x - 0.5, y + 0.12, minZ + 0.08, x + 0.5, y + 0.38, minZ + 0.11);
  glow(y + 0.013, x, z - 1.4, 3, 2.6, dim('#ff7b2a', 0.35));
}

function grill(s: Solid, { box, glow }: Tools): void {
  const { minX, maxX, minY: y, minZ, maxZ, maxY } = s;
  const stove = s.color !== '#5a6270'; // the lagman stove: pots instead of coals
  box('metal', '#4a5058', minX, y, minZ, maxX, maxY - 0.08, maxZ);
  if (stove) {
    box('dark', '#1d2130', minX, maxY - 0.08, minZ, maxX, maxY, maxZ);
    return;
  }
  box(
    'light',
    '#ff4a1f',
    minX + 0.1,
    maxY - 0.08,
    minZ + 0.08,
    maxX - 0.1,
    maxY - 0.04,
    maxZ - 0.08,
  );
  for (let x = minX + 0.25; x < maxX - 0.2; x += 0.22) {
    box('metal', '#c9ced6', x, maxY, minZ - 0.12, x + 0.02, maxY + 0.02, maxZ + 0.12);
    for (let k = 0; k < 4; k++) {
      const z = minZ + 0.12 + k * 0.14;
      box(
        'wood',
        k % 2 ? '#8a3f22' : '#c8652f',
        x - 0.04,
        maxY - 0.02,
        z,
        x + 0.06,
        maxY + 0.06,
        z + 0.11,
      );
    }
  }
  glow(y + 0.013, (minX + maxX) / 2, minZ - 0.7, maxX - minX, 2, dim('#ff4a1f', 0.25));
}

/** A tapchan: a low wooden platform with a carpet and cushions. */
function tapchan(s: Solid, { box, glow }: Tools): void {
  const { minX, maxX, minY: y, minZ, maxZ, maxY } = s;
  for (const x of [minX, maxX - 0.15]) {
    for (const z of [minZ, maxZ - 0.15]) box('wood', '#5b3a20', x, y, z, x + 0.15, maxY, z + 0.15);
  }
  box('wood', '#8a5a34', minX, y + 0.2, minZ, maxX, maxY - 0.03, maxZ);
  box('wood', CARPET, minX + 0.1, maxY - 0.03, minZ + 0.1, maxX - 0.1, maxY, maxZ - 0.1);
  box(
    'wood',
    '#e0b04a',
    minX + 0.25,
    maxY - 0.028,
    minZ + 0.25,
    maxX - 0.25,
    maxY + 0.002,
    maxZ - 0.25,
  );
  box(
    'wood',
    CARPET,
    minX + 0.35,
    maxY - 0.026,
    minZ + 0.35,
    maxX - 0.35,
    maxY + 0.004,
    maxZ - 0.35,
  );
  for (const [x, color] of [
    [minX + 0.15, '#1f6f8b'],
    [maxX - 0.6, '#c2185b'],
  ] as const) {
    box('wood', color, x, maxY, minZ + 0.15, x + 0.45, maxY + 0.13, minZ + 0.55);
    box('wood', color, x, maxY, maxZ - 0.55, x + 0.45, maxY + 0.13, maxZ - 0.15);
  }
  glow(y + 0.013, (minX + maxX) / 2, (minZ + maxZ) / 2, 5, 4.4, dim('#ffb347', 0.12));
}

/** A standing board: two posts, a frame with a neon edge. The map on it: infoBoards.ts. */
function infoboard(s: Solid, { box, glow }: Tools): void {
  const { minX, maxX, minY: y, minZ, maxZ, maxY } = s;
  const bottom = y + INFO_BOARD.BOTTOM;
  for (const x of [minX + 0.15, maxX - 0.27]) {
    box('metal', '#5a6270', x, y, minZ + 0.02, x + 0.12, bottom, maxZ - 0.02);
    box('metal', '#5a6270', x - 0.12, y, minZ - 0.14, x + 0.24, y + 0.04, maxZ + 0.14);
  }
  box('dark', '#1d2130', minX, bottom, minZ, maxX, maxY, maxZ);
  box('light', '#4fd1ff', minX, maxY - 0.03, minZ - 0.01, maxX, maxY, maxZ + 0.01);
  glow(y + 0.013, (minX + maxX) / 2, (minZ + maxZ) / 2, 3.4, 2.6, dim('#4fd1ff', 0.14));
}

/** Tables, benches and the low tea tables: a wooden top on legs, with a pale runner on the tables. */
function table(s: Solid, { box }: Tools): void {
  const { minX, maxX, minY: y, minZ, maxZ, maxY } = s;
  const top = maxY - 0.07;
  box('wood', '#b9824c', minX, top, minZ, maxX, maxY, maxZ);
  for (const x of [minX + 0.06, maxX - 0.14]) {
    for (const z of [minZ + 0.06, maxZ - 0.14])
      box('dark', '#3a2a20', x, y, z, x + 0.08, top, z + 0.08);
  }
  if (s.kind === 'seat' || maxX - minX < 1) return;
  const z = (minZ + maxZ) / 2;
  const half = (maxZ - minZ) * 0.17;
  box('wood', '#e8d6a8', minX, maxY, z - half, maxX, maxY + 0.004, z + half);
  box('wood', '#c2185b', minX, maxY, z - half * 0.3, maxX, maxY + 0.006, z + half * 0.3);
}

/** A sealed box: a crate with metal bands and a seal in its zone's color. The lid is drawn elsewhere (it opens). */
function sealedbox(s: Solid, { layout, box, glow }: Tools): void {
  const { minX, maxX, minY: y, minZ, maxZ, maxY } = s;
  const info = layout.sealedBoxes.find((b) => b.minX === minX && b.minZ === minZ && b.minY === y);
  const neon = STORE_ZONES.find((zone) => zone.id === info?.zone)?.neon ?? '#ffd23f';
  const top = maxY - 0.1;
  const wall = 0.05;
  box('wood', '#6d4a2c', minX, y, minZ, maxX, y + 0.06, maxZ);
  box('wood', '#8a5f38', minX, y, minZ, maxX, top, minZ + wall);
  box('wood', '#8a5f38', minX, y, maxZ - wall, maxX, top, maxZ);
  box('wood', '#7b5432', minX, y, minZ, minX + wall, top, maxZ);
  box('wood', '#7b5432', maxX - wall, y, minZ, maxX, top, maxZ);
  for (const x of [minX + 0.2, maxX - 0.28]) {
    box('metal', '#5a6270', x, y, minZ - 0.012, x + 0.08, top, maxZ + 0.012);
  }
  box('light', neon, minX + 0.38, y + 0.2, minZ - 0.012, maxX - 0.38, y + 0.36, minZ);
  box('light', neon, minX + 0.38, y + 0.2, maxZ, maxX - 0.38, y + 0.36, maxZ + 0.012);
  glow(y + 0.013, (minX + maxX) / 2, (minZ + maxZ) / 2, 2.6, 2.4, dim(neon, 0.18));
}

/** The few things that shouldn't be boxes: clay domes, the kazan and its plov, pots. One mesh per floor. */
export function placeShapes(layout: MallLayout): { slot: number; geometry: BufferGeometry }[] {
  const bySlot = new Map<number, BufferGeometry[]>();
  const add = (geometry: BufferGeometry, color: string, y: number) => {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    if (flat !== geometry) geometry.dispose();
    flat.deleteAttribute('uv');
    const rgb = new Color(color);
    const count = flat.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) rgb.toArray(colors, i * 3);
    flat.setAttribute('color', new BufferAttribute(colors, 3));
    const slot = slotAt(layout, y);
    bySlot.set(slot, [...(bySlot.get(slot) ?? []), flat]);
  };
  for (const s of layout.solids) {
    const x = (s.minX + s.maxX) / 2;
    const z = (s.minZ + s.maxZ) / 2;
    const y = s.minY;
    if (s.kind === 'tandoor') {
      const r = (s.maxX - s.minX) / 2;
      add(
        new CylinderGeometry(r * 0.62, r * 0.98, 0.75, 20).translate(x, y + 0.82, z),
        '#c98f5a',
        y,
      );
      add(
        new TorusGeometry(r * 0.6, 0.09, 8, 20).rotateX(Math.PI / 2).translate(x, y + 1.2, z),
        '#a86f42',
        y,
      );
      add(
        new CylinderGeometry(r * 0.55, r * 0.55, 0.02, 20).translate(x, y + 1.2, z),
        '#2a120a',
        y,
      );
    } else if (s.kind === 'kazan') {
      const pot = new SphereGeometry(1.08, 24, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
      pot.scale(1, 0.62, 1).translate(x, y + 1.08, z);
      add(pot, '#2a2d33', y);
      add(
        new TorusGeometry(1.08, 0.06, 8, 28).rotateX(Math.PI / 2).translate(x, y + 1.08, z),
        '#3f444d',
        y,
      );
      const rice = new SphereGeometry(0.98, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2);
      rice.scale(1, 0.3, 1).translate(x, y + 1.02, z);
      add(rice, '#e8a33d', y);
      // Carrots and meat on top.
      for (let i = 0; i < 16; i++) {
        const a = i * 2.4;
        const r = 0.12 + (i / 16) * 0.68;
        const h = y + 1.02 + 0.3 * Math.sqrt(Math.max(0, 1 - (r / 0.98) ** 2));
        const bit = new SphereGeometry(0.07, 6, 5).translate(
          x + Math.cos(a) * r,
          h,
          z + Math.sin(a) * r,
        );
        add(bit, i % 3 ? '#ff7a1f' : '#6b3a22', y);
      }
    } else if (s.kind === 'grill' && s.color !== '#5a6270') {
      for (const dx of [-1.6, -0.5, 0.6, 1.7]) {
        add(
          new CylinderGeometry(0.32, 0.28, 0.36, 18).translate(x + dx, s.maxY + 0.18, z),
          '#aeb6c2',
          y,
        );
        add(
          new CylinderGeometry(0.29, 0.29, 0.02, 18).translate(x + dx, s.maxY + 0.34, z),
          '#c0502a',
          y,
        );
      }
    } else if (s.kind === 'table' && s.maxY - s.minY < 0.5) {
      // A teapot and two bowls on the low tea tables.
      add(
        new SphereGeometry(0.12, 12, 8).translate(x + 0.25, s.maxY + 0.11, z + 0.1),
        '#2f6fb3',
        y,
      );
      add(
        new CylinderGeometry(0.07, 0.045, 0.05, 12).translate(x + 0.3, s.maxY + 0.03, z - 0.2),
        '#e8eaef',
        y,
      );
    }
  }
  return [...bySlot].map(([slot, parts]) => {
    const geometry = mergeGeometries(parts);
    for (const part of parts) part.dispose();
    geometry.computeBoundingSphere();
    return { slot, geometry };
  });
}
