import {
  createRng,
  placeAt,
  STORE_ZONES,
  type Decor,
  type MallLayout,
  type MaterialId,
  type Rng,
  type Sign,
  type Solid,
  type Store,
  type ZoneId,
} from '@overclock/shared';
import { Color } from 'three';
import type { ColoredBox } from './boxGeometry';
import { slotAt, slotCount, slotOfFloor } from './floorSlots';
import { addPlaces } from './placesStyle';

/**
 * The "after hours" look (Phase 3.1), taken from the style of Dovud's other
 * build of this game: a darker night palette, glowing floor pools under every
 * light, neon strips on pillars and gallery edges, colored floors inside the
 * stores, stocked gondola shelves, framed shop windows, food stalls with
 * canopies and name boards, and a few failing fluorescent lights.
 *
 * Everything here is DECORATION, computed in the browser from the layout. It
 * never changes collision: the shared generator still decides where every
 * solid box is, and the server never runs this file.
 */

/** Interior floor and fixture colors per store type (Dovud's palette). */
type StyledZone = ZoneId | 'foodcourt';

export const ZONE_STYLE: Record<StyledZone, { floor: string; fixture: string }> = {
  pc: { floor: '#1d2b45', fixture: '#dde6f5' },
  mobile: { floor: '#3a4150', fixture: '#ffffff' },
  solar: { floor: '#2f3b1f', fixture: '#f3d34a' },
  appliances: { floor: '#4a545c', fixture: '#f4f6f8' },
  repair: { floor: '#3b2f27', fixture: '#8a6a4a' },
  arcade: { floor: '#2a1d48', fixture: '#3a2f5a' },
  audio: { floor: '#241c33', fixture: '#3a3a44' },
  drones: { floor: '#3a4048', fixture: '#6b737c' },
  supermarket: { floor: '#23382c', fixture: '#e8efe9' },
  foodcourt: { floor: '#3a2a1f', fixture: '#e6e8f0' },
};

/** What you'd see stocked on the shelves of each kind of store. */
const PRODUCT_COLORS: Record<StyledZone, readonly string[]> = {
  pc: ['#1b1f2a', '#2f8f4e', '#b3262e', '#3a4a6b', '#d9dce6', '#2b6fd6', '#111111'],
  mobile: ['#111317', '#e8eaef', '#9aa7ff', '#ffc1d9', '#56d3a6', '#f5d76e'],
  solar: ['#1a2a5c', '#23356f', '#f3d34a', '#6fcf5a', '#2b2f36'],
  appliances: ['#f2f4f7', '#c9ced6', '#2a2d33', '#e8e2d4'],
  repair: ['#8a5a2b', '#3a3f4a', '#d94f2b', '#f1c232', '#4b8f8c', '#2c7a3f'],
  arcade: ['#2b1d4d', '#ff3ad0', '#3af2ff', '#ffe94a'],
  audio: ['#1d1d22', '#3a3a44', '#a070ff', '#b08a5a', '#777b86', '#c23b3b'],
  drones: ['#2d3238', '#e6e9ee', '#ff4a4a', '#ffb02e', '#5a6270'],
  supermarket: ['#7a4a2a', '#f4efe6', '#c2185b', '#ffd23f', '#3fa2ff', '#5aa04a', '#e0a54a'],
  foodcourt: ['#e0a54a', '#d99a4e'],
};

const PALETTE = {
  corridorFloor: '#c9c6da',
  basementWall: '#6f7688',
  storeWall: '#c3c7da',
  pillar: '#e2e5f0',
  pillarNeon: '#4fd1ff',
  header: '#151927',
  metal: '#8d93a6',
  kioskBody: '#e6e8f0',
  kioskPost: '#8d93a6',
  boardBack: '#101424',
  counterTop: '#1d2130',
  corridorPool: '#fff1d6',
  galleryCyan: '#4fd1ff',
  galleryMagenta: '#ff3ad0',
  skylightNeon: '#a070ff',
  register: '#2a2d33',
  registerScreen: '#7dffb0',
};

/** Food stall names for the kiosk boards (they sell what the food-court loot table has). */
const STALL_NAMES = [
  'Samsa House',
  'Tandoor Non',
  'Chaikhana',
  'Plov Center',
  'Lagman Bar',
  'Shashlik Grill',
  'Kompot & Co',
  'Silk Road Snacks',
];

/** A flat quad lying on the floor (glow pools, store floors). */
export interface FloorQuad {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  y: number;
  color: Color;
}

/** One small box drawn with instancing (products on shelves). */
export interface ProductBox {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  color: Color;
}

/** A ceiling light that flickers, with the pool of light under it. */
export interface FlickerLight {
  panel: Decor;
  pool: FloorQuad;
  panelColor: Color;
  poolColor: Color;
  phase: number;
}

export type StyledBox = ColoredBox & { material: MaterialId };

export interface MallDetails {
  /** New boxes to merge with the rest of the mall. */
  boxes: StyledBox[];
  /** Solids/decor drawn differently by this file (e.g. shelves become gondolas). */
  skipSolids: Set<Solid>;
  skipDecor: Set<Decor>;
  /** Zone-colored floors inside stores, per floor index. */
  overlays: FloorQuad[][];
  /** Additive light pools, per floor index. */
  glows: FloorQuad[][];
  products: ProductBox[][];
  flicker: FlickerLight[];
  /** Name boards on the food stall canopies (drawn like store signs). */
  kioskBoards: Sign[];
}

/** 0..1 brightness of a failing fluorescent tube: steady for a while, then stuttering. */
export function flickerLevel(time: number, phase: number): number {
  const badPeriod = Math.sin(time * 0.6 + phase) * 0.5 + 0.5;
  if (badPeriod < 0.6) return 1;
  const buzz = Math.sin(time * 31 + phase * 3) * Math.sin(time * 17.3 + phase);
  return buzz > 0.25 ? 0.08 : 1;
}

/** Render-only recoloring of the generator's boxes into the night palette. */
export function styleColor(box: Solid | Decor): string {
  if (!('kind' in box)) return box.color;
  switch (box.kind) {
    case 'slab':
      return box.material === 'floor' ? PALETTE.corridorFloor : box.color;
    case 'wall':
      return box.maxY <= 0 ? PALETTE.basementWall : PALETTE.storeWall;
    case 'stairs':
      return box.color;
    case 'shaft':
      return PALETTE.metal;
    case 'pillar':
      return box.maxY <= 0 ? '#8b90a0' : PALETTE.pillar;
    case 'storefront':
      return box.material === 'dark' ? PALETTE.header : PALETTE.metal;
    case 'kiosk':
      return PALETTE.kioskBody;
    default:
      return box.color;
  }
}

const c = (hex: string) => new Color(hex);
const mix = (a: string, b: string, t: number) => new Color(a).lerp(new Color(b), t);
const scaled = (hex: string, k: number) => new Color(hex).multiplyScalar(k);
const css = (color: Color) => `#${color.getHexString()}`;

export function buildMallDetails(layout: MallLayout): MallDetails {
  // Decoration randomness gets its own stream, so it can never change the layout.
  const rng = createRng(`decor:${layout.seed}`);
  const floorCount = slotCount(layout);
  const details: MallDetails = {
    boxes: [],
    skipSolids: new Set(),
    skipDecor: new Set(),
    overlays: Array.from({ length: floorCount }, () => []),
    glows: Array.from({ length: floorCount }, () => []),
    products: Array.from({ length: floorCount }, () => []),
    flicker: [],
    kioskBoards: [],
  };
  const floorOf = (y: number) => slotAt(layout, y);
  const box = (
    material: MaterialId,
    color: string | Color,
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number,
  ) => {
    details.boxes.push({
      material,
      color: typeof color === 'string' ? color : css(color),
      minX: Math.min(minX, maxX),
      minY: Math.min(minY, maxY),
      minZ: Math.min(minZ, maxZ),
      maxX: Math.max(minX, maxX),
      maxY: Math.max(minY, maxY),
      maxZ: Math.max(minZ, maxZ),
    });
  };
  const glow = (y: number, x: number, z: number, sx: number, sz: number, color: Color) => {
    details.glows[floorOf(y)]!.push({
      x0: x - sx / 2,
      x1: x + sx / 2,
      z0: z - sz / 2,
      z1: z + sz / 2,
      y,
      color,
    });
  };
  const storeAt = (x: number, y: number, z: number): Store | undefined => {
    const floor = Math.floor((y + 0.01) / layout.floorHeight);
    return layout.stores.find(
      (s) => s.floor === floor && x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ,
    );
  };
  const neonOf = (zone: StyledZone) => STORE_ZONES.find((z) => z.id === zone)?.neon ?? '#4fd1ff';

  addStores(layout, details, box, glow, neonOf);
  addLights(layout, details, rng, glow, storeAt, neonOf);
  addSignGlows(layout, glow);
  addPillarsAndGallery(layout, box);
  for (const solid of layout.solids) {
    if (solid.hidden) continue;
    if (solid.kind === 'shelf') {
      const store = storeAt(
        (solid.minX + solid.maxX) / 2,
        solid.minY,
        (solid.minZ + solid.maxZ) / 2,
      );
      details.skipSolids.add(solid);
      const slot = slotAt(layout, solid.minY);
      gondola(solid, store?.zone ?? 'pc', rng, details.products[slot]!, box, neonOf);
    } else if (solid.kind === 'counter') {
      const store = storeAt(
        (solid.minX + solid.maxX) / 2,
        solid.minY,
        (solid.minZ + solid.maxZ) / 2,
      );
      details.skipSolids.add(solid);
      counter(solid, store?.zone ?? 'pc', box, neonOf);
    } else if (solid.kind === 'kiosk') {
      foodStall(solid, rng, details, box, glow);
    } else if (solid.kind === 'glass') {
      windowFrame(solid, box);
    } else if (solid.kind === 'workbench') {
      details.skipSolids.add(solid);
      workbench(solid, details, box, glow);
    }
  }
  addSkylightRim(layout, box);
  addPlaces(layout, details, () => rng.next(), box, glow);
  return details;
}

export type BoxFn = (
  material: MaterialId,
  color: string | Color,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
) => void;
export type GlowFn = (
  y: number,
  x: number,
  z: number,
  sx: number,
  sz: number,
  color: Color,
) => void;

/** Zone-colored floor inside each store, plus a painted band and neon strip on the back wall. */
function addStores(
  layout: MallLayout,
  details: MallDetails,
  box: BoxFn,
  glow: GlowFn,
  neonOf: (zone: StyledZone) => string,
): void {
  for (const store of layout.stores) {
    const y0 = store.floor * layout.floorHeight;
    const style = ZONE_STYLE[store.zone];
    const neon = neonOf(store.zone);
    details.overlays[slotOfFloor(layout, store.floor)]!.push({
      x0: store.minX + 0.15,
      x1: store.maxX - 0.15,
      z0: store.minZ + 0.15,
      z1: store.maxZ - 0.15,
      y: y0 + 0.004,
      color: c(style.floor),
    });
    const backZ = store.side === 'north' ? store.maxZ : store.minZ;
    const inward = store.side === 'north' ? -1 : 1; // from the back wall into the store
    box(
      'paint',
      mix(neon, '#1a1d2e', 0.72),
      store.minX + 0.2,
      y0,
      backZ,
      store.maxX - 0.2,
      y0 + 3,
      backZ + inward * 0.008,
    );
    box(
      'light',
      neon,
      store.minX + 0.6,
      y0 + 3.1,
      backZ,
      store.maxX - 0.6,
      y0 + 3.18,
      backZ + inward * 0.03,
    );
    // The roll-down shutter over the door (spec 6.1). The mall is closed, but
    // somebody rolled them up tonight: a drum with the last slats hanging out.
    const frontZ = store.side === 'north' ? store.minZ : store.maxZ;
    const top = y0 + 3.2;
    const [x0, x1] = [store.doorMinX - 0.05, store.doorMaxX + 0.05];
    box('metal', '#6d7588', x0, top - 0.32, frontZ - inward * 0.1, x1, top, frontZ - inward * 0.42);
    for (let k = 0; k < 4; k++) {
      const y = top - 0.4 - k * 0.09;
      const color = k === 3 ? '#4a5164' : k % 2 ? '#8d95a8' : '#7b8396';
      box('metal', color, x0, y, frontZ - inward * 0.12, x1, y + 0.08, frontZ - inward * 0.15);
    }
    // A soft colored glow on the floor under the back-wall neon.
    glow(
      y0 + 0.012,
      (store.minX + store.maxX) / 2,
      backZ + inward * 1.2,
      store.maxX - store.minX - 2,
      2.4,
      scaled(neon, 0.12),
    );
  }
}

/**
 * Light pools: a soft additive glow on the floor under every ceiling light.
 * Real lights would cost every pixel; a glow decal costs almost nothing and
 * reads as light. About 6% of the lights are failing and flicker.
 */
function addLights(
  layout: MallLayout,
  details: MallDetails,
  rng: Rng,
  glow: GlowFn,
  storeAt: (x: number, y: number, z: number) => Store | undefined,
  neonOf: (zone: StyledZone) => string,
): void {
  for (const decor of layout.decor) {
    if (decor.material !== 'light') continue;
    const floor = Math.floor((decor.minY + 0.01) / layout.floorHeight);
    const floorY = floor * layout.floorHeight;
    if (decor.minY - floorY < 3) continue; // not a ceiling light (kiosk tops)
    const x = (decor.minX + decor.maxX) / 2;
    const z = (decor.minZ + decor.maxZ) / 2;
    const store = storeAt(x, floorY, z);
    // The food court and the basement have lamps of their own color.
    const own = !store && (floor < 0 || placeAt(layout, x, floorY, z) !== null);
    const color = store
      ? mix('#ffffff', neonOf(store.zone), 0.35).multiplyScalar(0.16)
      : scaled(own ? decor.color : PALETTE.corridorPool, floor < 0 ? 0.24 : 0.15);
    const sx = decor.maxX - decor.minX + (store ? 1.8 : own ? 4 : 1.6);
    const sz = store ? 2.6 : own ? 4.4 : 3.8;
    const y = floorY + 0.014;
    // More of them are broken in the basement.
    if (rng.chance(floor < 0 ? 0.2 : 0.06)) {
      details.skipDecor.add(decor);
      details.flicker.push({
        panel: decor,
        pool: { x0: x - sx / 2, x1: x + sx / 2, z0: z - sz / 2, z1: z + sz / 2, y, color },
        panelColor: c(decor.color),
        poolColor: color,
        phase: rng.range(0, 1000),
      });
      continue;
    }
    glow(y, x, z, sx, sz, color);
  }
}

/** Each neon sign spills its color onto the concourse floor in front of the store. */
function addSignGlows(layout: MallLayout, glow: GlowFn): void {
  for (const sign of layout.signs) {
    const floorY = Math.floor(sign.y / layout.floorHeight) * layout.floorHeight;
    glow(
      floorY + 0.012,
      sign.x,
      sign.z + sign.facing * 2.2,
      sign.width + 4,
      4.5,
      scaled(sign.color, 0.28),
    );
  }
}

/** Vertical neon on the atrium pillars and glowing strips along the upper-floor gallery edge. */
function addPillarsAndGallery(layout: MallLayout, box: BoxFn): void {
  const a = layout.atrium;
  const cz = (a.minZ + a.maxZ) / 2;
  for (const p of layout.solids) {
    // Only the four tall ones around the atrium.
    if (p.kind !== 'pillar' || p.maxY - p.minY < layout.floorHeight * 2) continue;
    const px = (p.minX + p.maxX) / 2;
    const away = (p.minZ + p.maxZ) / 2 < cz ? -1 : 1;
    const faceZ = away < 0 ? p.minZ : p.maxZ;
    for (let floor = 0; floor < layout.floors; floor++) {
      const y0 = floor * layout.floorHeight;
      box(
        'light',
        PALETTE.pillarNeon,
        px - 0.05,
        y0 + 0.35,
        faceZ,
        px + 0.05,
        y0 + layout.floorHeight - 0.65,
        faceZ + away * 0.03,
      );
    }
  }
  for (let floor = 1; floor < layout.floors; floor++) {
    const y0 = floor * layout.floorHeight - 0.24;
    const y1 = floor * layout.floorHeight - 0.14;
    box('light', PALETTE.galleryCyan, a.minX, y0, a.maxZ - 0.02, a.maxX, y1, a.maxZ + 0.005);
    box('light', PALETTE.galleryCyan, a.minX, y0, a.minZ - 0.005, a.maxX, y1, a.minZ + 0.02);
    box('light', PALETTE.galleryMagenta, a.maxX - 0.02, y0, a.minZ, a.maxX + 0.005, y1, a.maxZ);
    box('light', PALETTE.galleryMagenta, a.minX - 0.005, y0, a.minZ, a.minX + 0.02, y1, a.maxZ);
  }
}

/**
 * A gondola shelf drawn inside the shelf's collision box: plinth, center
 * spine, end panels, shelf planks at the loot levels, a neon price strip, and
 * stock on both sides (instanced boxes). Loot items stand just OUTSIDE the box
 * on the shelf boards, so the stock never hides them.
 */
function gondola(
  s: Solid,
  zone: StyledZone,
  rng: Rng,
  products: ProductBox[],
  box: BoxFn,
  neonOf: (zone: StyledZone) => string,
): void {
  const fixture = ZONE_STYLE[zone].fixture;
  const neon = neonOf(zone);
  const y0 = s.minY;
  const height = s.maxY - s.minY;
  const depthZ = s.maxZ - s.minZ;
  // Shelves against the back wall (2.4 m high, 0.6 deep) are one-sided.
  const wallShelf = height > 2.3 && depthZ < 0.65;
  const levels = [0.45, 1.05, ...(height >= 1.9 ? [1.55] : []), ...(height > 2.3 ? [2.0] : [])];
  const plinth = 0.12;
  const plank = 0.035;
  const end = 0.05;
  const zm = (s.minZ + s.maxZ) / 2;
  // For a wall shelf the "spine" is the back panel; find which side faces the room.
  const openSide = wallShelf ? (zm > 0 ? -1 : 1) : 0;
  const spineZ = wallShelf ? (openSide < 0 ? s.maxZ - 0.04 : s.minZ + 0.04) : zm;

  box(
    'shelf',
    scaled(fixture, 0.55),
    s.minX,
    y0,
    s.minZ + 0.03,
    s.maxX,
    y0 + plinth,
    s.maxZ - 0.03,
  );
  box(
    'shelf',
    fixture,
    s.minX + end,
    y0 + plinth,
    spineZ - 0.04,
    s.maxX - end,
    s.maxY,
    spineZ + 0.04,
  );
  box('shelf', scaled(fixture, 0.8), s.minX, y0, s.minZ, s.minX + end, s.maxY, s.maxZ);
  box('shelf', scaled(fixture, 0.8), s.maxX - end, y0, s.minZ, s.maxX, s.maxY, s.maxZ);
  for (const level of [...levels, height]) {
    box(
      'shelf',
      fixture,
      s.minX + end,
      y0 + level - plank,
      s.minZ,
      s.maxX - end,
      y0 + level,
      s.maxZ,
    );
  }
  // Neon price-tag strip along the front edge of the lowest loot board.
  const sides = wallShelf ? [openSide] : [-1, 1];
  for (const side of sides) {
    const face = side < 0 ? s.minZ : s.maxZ;
    const edge = face + side * 0.36;
    box(
      'light',
      neon,
      s.minX + end,
      y0 + 0.45 - 0.04,
      edge,
      s.maxX - end,
      y0 + 0.45 - 0.02,
      edge + side * 0.012,
    );
  }

  // Stock on every surface, both sides of the spine. Gaps = the mall's been half looted.
  const palette = PRODUCT_COLORS[zone];
  const surfaces = [plinth, ...levels];
  surfaces.forEach((bottom, i) => {
    const top = i + 1 < surfaces.length ? surfaces[i + 1]! - plank : height - plank;
    const space = top - bottom - 0.05;
    if (space < 0.12) return;
    for (const side of sides) {
      const inner = spineZ + side * 0.05;
      const outer = (side < 0 ? s.minZ : s.maxZ) - side * 0.02;
      const room = Math.abs(outer - inner);
      if (room < 0.12) continue;
      for (let x = s.minX + end + 0.22; x < s.maxX - end - 0.2; x += 0.5) {
        if (rng.chance(0.28)) continue;
        const sx = rng.range(0.18, 0.34);
        const sz = rng.range(0.12, Math.min(0.3, room));
        const sy = rng.range(0.12, Math.max(0.13, Math.min(0.42, space)));
        products.push({
          x,
          y: y0 + bottom + sy / 2,
          z: inner + side * (sz / 2),
          sx,
          sy,
          sz,
          color: c(rng.pick(palette)),
        });
      }
    }
  });
}

/** Checkout counter: dark top, neon strip near the floor, and a till with a glowing screen. */
function counter(
  s: Solid,
  zone: StyledZone,
  box: BoxFn,
  neonOf: (zone: StyledZone) => string,
): void {
  const body = mix(ZONE_STYLE[zone].fixture, '#202430', 0.5);
  const top = s.maxY;
  box('shelf', body, s.minX, s.minY, s.minZ, s.maxX, top - 0.05, s.maxZ);
  box(
    'shelf',
    PALETTE.counterTop,
    s.minX - 0.05,
    top - 0.05,
    s.minZ - 0.05,
    s.maxX + 0.05,
    top,
    s.maxZ + 0.05,
  );
  box(
    'light',
    neonOf(zone),
    s.minX,
    s.minY + 0.08,
    s.minZ - 0.01,
    s.maxX,
    s.minY + 0.12,
    s.maxZ + 0.01,
  );
  const zm = (s.minZ + s.maxZ) / 2;
  const tx = s.maxX - 0.25;
  box('shelf', PALETTE.register, tx - 0.18, top, zm - 0.16, tx + 0.18, top + 0.18, zm + 0.16);
  box(
    'light',
    PALETTE.registerScreen,
    tx - 0.14,
    top + 0.2,
    zm - 0.01,
    tx + 0.14,
    top + 0.38,
    zm + 0.01,
  );
}

/**
 * Concourse kiosks become food stalls: a neon band around the body, four posts,
 * a canopy and a name board on top. Loot (food) still stands on the counter top.
 */
function foodStall(s: Solid, rng: Rng, details: MallDetails, box: BoxFn, glow: GlowFn): void {
  const neon = s.color; // the generator gave every kiosk a bright accent color
  const y0 = s.minY;
  box(
    'light',
    neon,
    s.minX - 0.01,
    y0 + 0.85,
    s.minZ - 0.01,
    s.maxX + 0.01,
    y0 + 0.92,
    s.maxZ + 0.01,
  );
  for (const x of [s.minX + 0.04, s.maxX - 0.12]) {
    for (const z of [s.minZ + 0.04, s.maxZ - 0.12]) {
      box('metal', PALETTE.kioskPost, x, s.maxY, z, x + 0.08, y0 + 2.5, z + 0.08);
    }
  }
  box(
    'dark',
    scaled(neon, 0.25),
    s.minX - 0.1,
    y0 + 2.5,
    s.minZ - 0.1,
    s.maxX + 0.1,
    y0 + 2.7,
    s.maxZ + 0.1,
  );
  const cx = (s.minX + s.maxX) / 2;
  const cz = (s.minZ + s.maxZ) / 2;
  const width = Math.min(2.6, s.maxX - s.minX - 0.3);
  box(
    'dark',
    PALETTE.boardBack,
    cx - width / 2,
    y0 + 2.7,
    cz - 0.05,
    cx + width / 2,
    y0 + 3.02,
    cz + 0.05,
  );
  const name = rng.pick(STALL_NAMES);
  for (const facing of [1, -1] as const) {
    details.kioskBoards.push({
      text: name.toUpperCase(),
      color: neon,
      x: cx,
      y: y0 + 2.86,
      z: cz + facing * 0.052,
      width: width - 0.1,
      height: (width - 0.1) / 8,
      facing,
    });
  }
  glow(y0 + 0.013, cx, cz, s.maxX - s.minX + 2.5, s.maxZ - s.minZ + 2.5, scaled(neon, 0.2));
}

/**
 * Fusion Workbench (Phase 4): a steel table with a glowing fusion core, a
 * tool rack, and a "FUSION" sign on a pole so you can spot it from afar.
 */
function workbench(s: Solid, details: MallDetails, box: BoxFn, glow: GlowFn): void {
  const y0 = s.minY;
  const top = s.maxY;
  const leg = 0.08;
  for (const x of [s.minX + 0.05, s.maxX - 0.05 - leg]) {
    for (const z of [s.minZ + 0.05, s.maxZ - 0.05 - leg]) {
      box('metal', '#5a6270', x, y0, z, x + leg, top - 0.08, z + leg);
    }
  }
  box(
    'metal',
    '#3a404c',
    s.minX + 0.1,
    y0 + 0.25,
    s.minZ + 0.1,
    s.maxX - 0.1,
    y0 + 0.29,
    s.maxZ - 0.1,
  );
  box('dark', '#1d2130', s.minX, top - 0.08, s.minZ, s.maxX, top, s.maxZ);
  box('light', '#ff3ad0', s.minX, top - 0.07, s.minZ - 0.005, s.maxX, top - 0.04, s.maxZ + 0.005);
  const cx = (s.minX + s.maxX) / 2;
  const cz = (s.minZ + s.maxZ) / 2;
  // The fusion core: a glowing plate with a cyan frame in the middle of the table.
  box('light', '#4fd1ff', cx - 0.32, top, cz - 0.22, cx + 0.32, top + 0.012, cz + 0.22);
  box('dark', '#0b0d14', cx - 0.26, top + 0.004, cz - 0.16, cx + 0.26, top + 0.016, cz + 0.16);
  // Clamp arms on both sides of the core.
  for (const side of [-1, 1]) {
    const x = cx + side * 0.48;
    box('metal', '#8d93a6', x - 0.04, top, cz - 0.04, x + 0.04, top + 0.28, cz + 0.04);
    box(
      'metal',
      '#8d93a6',
      Math.min(x, x - side * 0.18),
      top + 0.24,
      cz - 0.03,
      Math.max(x, x - side * 0.18),
      top + 0.28,
      cz + 0.03,
    );
  }
  // Sign pole at one end with a FUSION board facing both ways.
  const px = s.maxX - 0.12;
  box('metal', '#5a6270', px - 0.03, top, cz - 0.03, px + 0.03, top + 1.5, cz + 0.03);
  box('dark', '#101424', px - 0.55, top + 1.5, cz - 0.04, px + 0.05, top + 1.72, cz + 0.04);
  for (const facing of [1, -1] as const) {
    details.kioskBoards.push({
      text: 'FUSION',
      color: '#ff3ad0',
      x: px - 0.25,
      y: top + 1.61,
      z: cz + facing * 0.042,
      width: 0.56,
      height: 0.07,
      facing,
    });
  }
  glow(
    y0 + 0.013,
    cx,
    cz,
    s.maxX - s.minX + 2.4,
    s.maxZ - s.minZ + 2.4,
    new Color('#ff3ad0').multiplyScalar(0.22),
  );
}

/** Shop windows get a metal frame: kick plate, top rail and mullions every ~2.5 m. */
function windowFrame(s: Solid, box: BoxFn): void {
  const kick = 0.14;
  const rail = 0.07;
  const z0 = s.minZ - 0.02;
  const z1 = s.maxZ + 0.02;
  box('metal', PALETTE.metal, s.minX, s.minY, z0, s.maxX, s.minY + kick, z1);
  box('metal', PALETTE.metal, s.minX, s.maxY - rail, z0, s.maxX, s.maxY, z1);
  const width = s.maxX - s.minX;
  const panels = Math.max(1, Math.round(width / 2.5));
  for (let i = 1; i < panels; i++) {
    const x = s.minX + (width * i) / panels;
    box('metal', PALETTE.metal, x - 0.04, s.minY + kick, z0, x + 0.04, s.maxY - rail, z1);
  }
}

/** Purple neon along the roof opening, under the night sky. */
function addSkylightRim(layout: MallLayout, box: BoxFn): void {
  const a = layout.atrium;
  const roofY = layout.floors * layout.floorHeight;
  const y0 = roofY - 0.3;
  box('light', PALETTE.skylightNeon, a.minX, y0, a.maxZ - 0.02, a.maxX, y0 + 0.06, a.maxZ + 0.005);
  box('light', PALETTE.skylightNeon, a.minX, y0, a.minZ - 0.005, a.maxX, y0 + 0.06, a.minZ + 0.02);
}
