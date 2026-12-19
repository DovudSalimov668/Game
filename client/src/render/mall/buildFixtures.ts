/**
 * Store fixtures (shelves, tables, appliances, workbenches, arcade cabinets) and the
 * products on them.
 *
 * The fixture BOX (its collider) comes from the shared layout; this file only decides what
 * it looks like inside that box. Products are purely visual decoration for now. Real
 * pick-up-able loot arrives in Phase 3 and will come from the server.
 *
 * Products use GPU instancing: one box shape drawn thousands of times in a single draw call,
 * each copy with its own position, size and color.
 */
import {
  floorY,
  getZone,
  makeBox,
  storeAt,
  type FixtureLayout,
  type Rng,
  type ZoneId,
} from '@overclock/shared';
import type * as THREE from 'three';
import { addProduct, addScreen, color, mix, pickFrom, scale, type BuildContext } from './context';

/** Product colors per zone: what you'd see on the shelves of that kind of store. */
const PRODUCT_COLORS: Record<ZoneId, readonly number[]> = {
  pc: [0x1b1f2a, 0x2f8f4e, 0xb3262e, 0x3a4a6b, 0xd9dce6, 0x2b6fd6, 0x111111],
  mobile: [0x111317, 0xe8eaef, 0x9aa7ff, 0xffc1d9, 0x56d3a6, 0xf5d76e],
  solar: [0x1a2a5c, 0x23356f, 0xf3d34a, 0x6fcf5a, 0x2b2f36],
  appliances: [0xf2f4f7, 0xc9ced6, 0x2a2d33, 0xe8e2d4],
  repair: [0x8a5a2b, 0x3a3f4a, 0xd94f2b, 0xf1c232, 0x4b8f8c, 0x2c7a3f],
  arcade: [0x2b1d4d, 0xff3ad0, 0x3af2ff, 0xffe94a],
  audio: [0x1d1d22, 0x3a3a44, 0xa070ff, 0xb08a5a, 0x777b86, 0xc23b3b],
  drones: [0x2d3238, 0xe6e9ee, 0xff4a4a, 0xffb02e, 0x5a6270],
};

const SCREEN_COLORS = [0x4fd1ff, 0x7dffb0, 0xff5ad1, 0xfff27a, 0x9a8cff, 0xffffff] as const;

/**
 * Fixture-local frame: "along" is the fixture's long axis, "across" the short one. Shelves
 * run along Z today, but building in this frame keeps the code correct for any orientation.
 */
interface Frame {
  floor: number;
  zone: ZoneId;
  y0: number;
  height: number;
  alongZ: boolean;
  a0: number;
  a1: number;
  c0: number;
  c1: number;
  /** Fixture main color. */
  base: number;
}

function frameOf(f: FixtureLayout): Frame {
  const b = f.box;
  const alongZ = b.maxZ - b.minZ >= b.maxX - b.minX;
  return {
    floor: f.floor,
    zone: f.zone,
    y0: b.minY,
    height: b.maxY - b.minY,
    alongZ,
    a0: alongZ ? b.minZ : b.minX,
    a1: alongZ ? b.maxZ : b.maxX,
    c0: alongZ ? b.minX : b.minZ,
    c1: alongZ ? b.maxX : b.maxZ,
    base: getZone(f.zone).fixture,
  };
}

/** Box from frame coordinates. */
function frameBox(
  fr: Frame,
  a0: number,
  a1: number,
  c0: number,
  c1: number,
  y0: number,
  y1: number,
) {
  return fr.alongZ ? makeBox(c0, y0, a0, c1, y1, a1) : makeBox(a0, y0, c0, a1, y1, c1);
}

/** Instance from frame coordinates (center + size). */
function frameInstance(
  fr: Frame,
  a: number,
  c: number,
  y: number,
  sa: number,
  sc: number,
  sy: number,
) {
  return fr.alongZ ? { x: c, y, z: a, sx: sc, sy, sz: sa } : { x: a, y, z: c, sx: sa, sy, sz: sc };
}

function solid(
  ctx: BuildContext,
  fr: Frame,
  a0: number,
  a1: number,
  c0: number,
  c1: number,
  y0: number,
  y1: number,
  hex: number | THREE.Color,
): void {
  const box = frameBox(fr, a0, a1, c0, c1, y0, y1);
  const c = typeof hex === 'number' ? color(hex) : hex;
  ctx.builder.get('plain', fr.floor, box.minX, box.maxX).box(box, c);
}

function glowStrip(
  ctx: BuildContext,
  fr: Frame,
  a0: number,
  a1: number,
  c0: number,
  c1: number,
  y0: number,
  y1: number,
  hex: number,
): void {
  const box = frameBox(fr, a0, a1, c0, c1, y0, y1);
  ctx.builder.get('emissive', fr.floor, box.minX, box.maxX).box(box, color(hex));
}

function product(
  ctx: BuildContext,
  fr: Frame,
  a: number,
  c: number,
  bottom: number,
  sa: number,
  sc: number,
  sy: number,
  hex: number | THREE.Color,
): void {
  const inst = frameInstance(fr, a, c, bottom + sy / 2, sa, sc, sy);
  addProduct(ctx, fr.floor, { ...inst, color: typeof hex === 'number' ? color(hex) : hex });
}

function screen(
  ctx: BuildContext,
  fr: Frame,
  a: number,
  c: number,
  bottom: number,
  sa: number,
  sc: number,
  sy: number,
  hex: number,
): void {
  const inst = frameInstance(fr, a, c, bottom + sy / 2, sa, sc, sy);
  addScreen(ctx, fr.floor, { ...inst, color: color(hex) });
}

function range(rng: Rng, min: number, max: number): number {
  return min + rng() * (max - min);
}

export function buildFixtures(ctx: BuildContext): void {
  for (const fixture of ctx.layout.fixtures) {
    const fr = frameOf(fixture);
    switch (fixture.style) {
      case 'shelf':
        shelf(ctx, fr);
        break;
      case 'display':
        displayTable(ctx, fr);
        break;
      case 'appliance':
        appliance(ctx, fr);
        break;
      case 'workbench':
        workbench(ctx, fr);
        break;
      case 'cabinet':
        arcadeCabinet(ctx, fr);
        break;
    }
  }
  for (const prop of ctx.layout.props) {
    if (prop.kind === 'counter') checkoutCounter(ctx, prop.floor, prop.x, prop.y, prop.z);
  }
}

/** Gondola shelf: plinth, center spine, end panels, 4 shelf levels, products on both sides. */
function shelf(ctx: BuildContext, fr: Frame): void {
  const { rng } = ctx;
  const { a0, a1, c0, c1, y0, height } = fr;
  const cm = (c0 + c1) / 2;
  const plinth = 0.12;
  const plank = 0.035;
  const end = 0.05;
  const dark = scale(fr.base, 0.55);
  const neon = getZone(fr.zone).neon;

  solid(ctx, fr, a0, a1, c0 + 0.03, c1 - 0.03, y0, y0 + plinth, dark);
  solid(ctx, fr, a0 + end, a1 - end, cm - 0.04, cm + 0.04, y0 + plinth, y0 + height, fr.base);
  solid(ctx, fr, a0, a0 + end, c0, c1, y0, y0 + height, scale(fr.base, 0.8));
  solid(ctx, fr, a1 - end, a1, c0, c1, y0, y0 + height, scale(fr.base, 0.8));

  const levels = 4;
  const step = (height - plinth) / levels;
  const surfaces: { y: number; space: number }[] = [{ y: y0 + plinth, space: step - plank - 0.04 }];
  for (let k = 1; k <= levels; k++) {
    const top = y0 + plinth + k * step;
    solid(ctx, fr, a0 + end, a1 - end, c0, c1, top - plank, top, fr.base);
    if (k === 1) {
      // Price-tag strip along the front edge of the first shelf, in the zone's neon color.
      glowStrip(ctx, fr, a0 + end, a1 - end, c0 - 0.01, c0, top - plank, top - plank + 0.02, neon);
      glowStrip(ctx, fr, a0 + end, a1 - end, c1, c1 + 0.01, top - plank, top - plank + 0.02, neon);
    }
    if (k < levels) surfaces.push({ y: top, space: step - plank - 0.04 });
  }

  const palette = PRODUCT_COLORS[fr.zone];
  const halfDepth = (c1 - c0) / 2;
  for (const surface of surfaces) {
    for (const side of [-1, 1]) {
      for (let a = a0 + end + 0.22; a < a1 - end - 0.2; a += 0.42) {
        if (rng() > 0.8) continue; // gaps: the mall's been half looted already
        const sa = range(rng, 0.2, 0.36);
        const sc = range(rng, 0.2, Math.min(0.36, halfDepth - 0.1));
        const sy = range(rng, 0.14, Math.max(0.15, Math.min(0.42, surface.space)));
        const c = cm + side * (0.06 + sc / 2);
        product(ctx, fr, a, c, surface.y, sa, sc, sy, pickFrom(rng, palette));
      }
    }
  }
}

/** Display table with zone-specific gadgets on top. */
function displayTable(ctx: BuildContext, fr: Frame): void {
  const { rng } = ctx;
  const { a0, a1, c0, c1, y0, height } = fr;
  const top = y0 + height;
  const cm = (c0 + c1) / 2;
  const neon = getZone(fr.zone).neon;
  solid(ctx, fr, a0 + 0.15, a1 - 0.15, c0 + 0.15, c1 - 0.15, y0, top - 0.06, scale(fr.base, 0.6));
  solid(ctx, fr, a0, a1, c0, c1, top - 0.06, top, fr.base);
  // Thin neon line under the table top on both long sides.
  glowStrip(ctx, fr, a0 + 0.15, a1 - 0.15, c0 + 0.14, c0 + 0.15, top - 0.12, top - 0.09, neon);
  glowStrip(ctx, fr, a0 + 0.15, a1 - 0.15, c1 - 0.15, c1 - 0.14, top - 0.12, top - 0.09, neon);

  const palette = PRODUCT_COLORS[fr.zone];
  if (fr.zone === 'solar') {
    // Solar panels on low stands, with battery packs at the ends.
    for (let a = a0 + 0.6; a < a1 - 0.4; a += 1.15) {
      product(ctx, fr, a, cm, top, 0.12, 0.12, 0.12, 0x2b2f36);
      product(ctx, fr, a, cm, top + 0.12, 0.95, 0.62, 0.04, pickFrom(rng, [0x1a2a5c, 0x23356f]));
      screen(ctx, fr, a, cm, top + 0.161, 0.85, 0.02, 0.004, 0x8fb8ff);
    }
    product(
      ctx,
      fr,
      a1 - 0.2,
      cm + 0.3,
      top,
      0.22,
      0.16,
      0.18,
      pickFrom(rng, [0xf3d34a, 0x6fcf5a]),
    );
    return;
  }
  if (fr.zone === 'drones') {
    for (let a = a0 + 0.4; a < a1 - 0.3; a += 0.7) {
      for (const side of [-1, 1]) {
        if (rng() > 0.85) continue;
        const c = cm + side * 0.28;
        const body = pickFrom(rng, palette);
        product(ctx, fr, a, c, top, 0.2, 0.2, 0.07, body);
        for (const da of [-0.13, 0.13]) {
          for (const dc of [-0.13, 0.13]) {
            product(ctx, fr, a + da, c + dc, top + 0.05, 0.12, 0.12, 0.012, 0x15161c);
          }
        }
        screen(ctx, fr, a, c, top + 0.07, 0.04, 0.04, 0.01, rng() < 0.5 ? 0xff4a4a : 0x7dffb0);
      }
    }
    return;
  }
  // Phones and tablets lying on the table with their screens on.
  for (let a = a0 + 0.3; a < a1 - 0.2; a += 0.38) {
    for (const side of [-1, 1]) {
      if (rng() > 0.85) continue;
      const tablet = rng() < 0.2;
      const sa = tablet ? 0.18 : 0.09;
      const sc = tablet ? 0.26 : 0.17;
      const c = cm + side * 0.3;
      product(ctx, fr, a, c, top, sa, sc, 0.015, pickFrom(rng, palette));
      screen(ctx, fr, a, c, top + 0.015, sa - 0.02, sc - 0.03, 0.003, pickFrom(rng, SCREEN_COLORS));
    }
  }
}

/** Fridges and washer/dryer stacks. Their front faces a random aisle. */
function appliance(ctx: BuildContext, fr: Frame): void {
  const { rng } = ctx;
  const { a0, a1, c0, c1, y0, height } = fr;
  const front = rng() < 0.5 ? -1 : 1;
  const faceC = front < 0 ? c0 : c1;
  const out = (d: number) =>
    [Math.min(faceC, faceC + front * d), Math.max(faceC, faceC + front * d)] as const;
  const body = pickFrom(rng, PRODUCT_COLORS.appliances);
  const am = (a0 + a1) / 2;
  const [l0, l1] = out(0.025);

  if (rng() < 0.6) {
    // Fridge: one tall body, freezer split line, handle, small display.
    solid(ctx, fr, a0 + 0.02, a1 - 0.02, c0, c1, y0, y0 + height, body);
    solid(ctx, fr, a0 + 0.04, a1 - 0.04, l0, l1, y0 + 1.15, y0 + 1.17, 0x4a4e58);
    solid(ctx, fr, a1 - 0.14, a1 - 0.1, l0, l1, y0 + 0.5, y0 + 1.05, 0x9aa0ae);
    const [s0, s1] = out(0.03);
    glowStrip(ctx, fr, am - 0.12, am + 0.12, s0, s1, y0 + 1.45, y0 + 1.53, 0x4fd1ff);
  } else {
    // Washer below, dryer on top: round doors approximated by dark squares.
    for (const [b0, b1] of [
      [y0, y0 + height / 2 - 0.01],
      [y0 + height / 2, y0 + height],
    ] as const) {
      solid(ctx, fr, a0 + 0.02, a1 - 0.02, c0, c1, b0, b1, body);
      solid(ctx, fr, am - 0.22, am + 0.22, l0, l1, b0 + 0.2, b0 + 0.64, 0x2a3442);
      const [s0, s1] = out(0.03);
      glowStrip(ctx, fr, am - 0.15, am + 0.15, s0, s1, b1 - 0.14, b1 - 0.08, 0x7dffb0);
    }
  }
}

/** Repair workbench: wooden top, legs, a monitor and some parts. */
function workbench(ctx: BuildContext, fr: Frame): void {
  const { rng } = ctx;
  const { a0, a1, c0, c1, y0, height } = fr;
  const top = y0 + height;
  const leg = 0.08;
  solid(ctx, fr, a0, a1, c0, c1, top - 0.05, top, fr.base);
  for (const a of [a0 + 0.05, a1 - 0.05 - leg]) {
    for (const c of [c0 + 0.05, c1 - 0.05 - leg]) {
      solid(ctx, fr, a, a + leg, c, c + leg, y0, top - 0.05, 0x2a2d33);
    }
  }
  solid(ctx, fr, a0 + 0.1, a1 - 0.1, c0 + 0.1, c1 - 0.1, y0 + 0.22, y0 + 0.25, scale(fr.base, 0.7));

  const cm = (c0 + c1) / 2;
  const monitorA = range(rng, a0 + 0.5, a1 - 0.5);
  const back = rng() < 0.5 ? -1 : 1;
  const mc = cm + back * 0.25;
  product(ctx, fr, monitorA, mc, top, 0.1, 0.1, 0.2, 0x2a2d33);
  product(ctx, fr, monitorA, mc, top + 0.2, 0.55, 0.04, 0.34, 0x15161c);
  screen(
    ctx,
    fr,
    monitorA,
    mc - back * 0.025,
    top + 0.23,
    0.5,
    0.006,
    0.28,
    pickFrom(rng, SCREEN_COLORS),
  );

  const palette = PRODUCT_COLORS.repair;
  for (let i = 0; i < 5; i++) {
    const a = range(rng, a0 + 0.2, a1 - 0.2);
    if (Math.abs(a - monitorA) < 0.4) continue;
    product(
      ctx,
      fr,
      a,
      cm + range(rng, -0.3, 0.3),
      top,
      range(rng, 0.1, 0.3),
      range(rng, 0.1, 0.25),
      range(rng, 0.05, 0.2),
      pickFrom(rng, palette),
    );
  }
  // Soldering station with its red temperature display.
  const sa = rng() < 0.5 ? a0 + 0.3 : a1 - 0.3;
  product(ctx, fr, sa, cm - back * 0.25, top, 0.18, 0.14, 0.09, 0x3a3f4a);
  screen(ctx, fr, sa, cm - back * 0.25, top + 0.09, 0.08, 0.05, 0.005, 0xff4a4a);
}

/** Arcade cabinet: body, glowing screen, control panel and a marquee on top. */
function arcadeCabinet(ctx: BuildContext, fr: Frame): void {
  const { rng } = ctx;
  const { a0, a1, c0, c1, y0, height } = fr;
  const front = rng() < 0.5 ? -1 : 1;
  const faceC = front < 0 ? c0 : c1;
  const inset = 0.25;
  const bodyFront = faceC - front * inset;
  const neon = getZone(fr.zone).neon;
  const body = pickFrom(rng, [0x2a1f4a, 0x1f2a4a, 0x3a1f3a]);
  const am = (a0 + a1) / 2;

  // Upper body set back; lower body full depth; control panel sticking out between them.
  const [ub0, ub1] = front < 0 ? [bodyFront, c1] : [c0, bodyFront];
  solid(ctx, fr, a0 + 0.04, a1 - 0.04, ub0, ub1, y0 + 0.95, y0 + height, body);
  solid(ctx, fr, a0 + 0.04, a1 - 0.04, c0, c1, y0, y0 + 0.95, body);
  solid(ctx, fr, a0 + 0.06, a1 - 0.06, c0, c1, y0 + 0.95, y0 + 1.03, 0x15161c);
  // Screen on the front of the upper body and a lit marquee above it.
  const s0 = Math.min(bodyFront, bodyFront + front * 0.01);
  const s1 = Math.max(bodyFront, bodyFront + front * 0.01);
  const sc = pickFrom(rng, SCREEN_COLORS);
  glowStrip(ctx, fr, am - 0.36, am + 0.36, s0, s1, y0 + 1.12, y0 + 1.58, sc);
  glowStrip(ctx, fr, am - 0.42, am + 0.42, s0, s1, y0 + 1.64, y0 + height - 0.04, neon);
  // Two joysticks/buttons as tiny products on the panel.
  for (const da of [-0.18, 0.18]) {
    product(
      ctx,
      fr,
      am + da,
      faceC - front * 0.12,
      y0 + 1.03,
      0.05,
      0.05,
      0.08,
      rng() < 0.5 ? 0xff3a3a : 0xffe94a,
    );
  }
}

function checkoutCounter(ctx: BuildContext, floor: number, x: number, y: number, z: number): void {
  const store = storeAt(ctx.layout, x, floorY(floor), z);
  const zone = store ? getZone(store.zone) : null;
  const bodyColor = zone ? mix(zone.fixture, 0x202430, 0.5) : color(0x3a3f4a);
  const plain = ctx.builder.get('plain', floor, x);
  plain.box(makeBox(x - 1.5, y, z - 0.45, x + 1.5, y + 1.0, z + 0.45), bodyColor);
  plain.box(makeBox(x - 1.55, y + 1.0, z - 0.5, x + 1.55, y + 1.1, z + 0.5), color(0x1d2130));
  if (zone) {
    ctx.builder
      .get('emissive', floor, x)
      .box(makeBox(x - 1.5, y + 0.08, z - 0.46, x + 1.5, y + 0.12, z + 0.46), color(zone.neon));
  }
  // Cash register: a box with a screen facing up-ish.
  addProduct(ctx, floor, {
    x: x + 0.9,
    y: y + 1.1 + 0.09,
    z,
    sx: 0.4,
    sy: 0.18,
    sz: 0.35,
    color: color(0x2a2d33),
  });
  addScreen(ctx, floor, {
    x: x + 0.9,
    y: y + 1.1 + 0.3,
    z,
    sx: 0.3,
    sy: 0.2,
    sz: 0.02,
    color: color(0x7dffb0),
  });
}
