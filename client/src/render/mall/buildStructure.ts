/**
 * Builds the visual shell of the mall from the layout: floors, ceilings, walls, storefronts,
 * shutters, railings, light panels with their light pools, store signs and exit signs.
 *
 * Real-time lights are expensive (every light costs every pixel), so the mall uses almost
 * none. The "lighting" you see is faked: bright unlit panels on the ceiling plus soft
 * additive glow decals on the floor under them, and neon signs that spill colored glow onto
 * the corridor floor. Cheap, and it reads as light.
 */
import {
  MALL,
  floorY,
  getZone,
  makeBox,
  storeAt,
  type Box,
  type Piece,
  type StoreLayout,
} from '@overclock/shared';
import type * as THREE from 'three';
import { color, mix, scale, type BuildContext } from './context';
import { FACE, type GeometryBucket } from './meshBuilder';
import { exitSignTexture, signTexture } from './textures';

const COLORS = {
  corridorFloor: 0xc9c6da,
  ceiling: 0xc8cce0,
  slabEdge: 0xd0d4e2,
  exteriorWall: 0x3b4262,
  storeWall: 0xc3c7da,
  pillar: 0xe2e5f0,
  pillarNeon: 0x4fd1ff,
  header: 0x151927,
  metal: 0x8d93a6,
  shutter: 0x9aa0ae,
  railCap: 0xc9ced9,
  corridorPanel: 0xfff1d6,
  storePanel: 0xeef4ff,
  door: 0x2a2e3a,
} as const;

export function buildStructure(ctx: BuildContext): void {
  for (const piece of ctx.layout.pieces) addPiece(ctx, piece);
  for (const store of ctx.layout.stores) addStoreDetails(ctx, store);
  addLights(ctx);
  addExits(ctx);
}

/** A horizontal quad (facing up), for overlays and glows. */
function floorQuad(
  bucket: GeometryBucket,
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  y: number,
  c: THREE.Color,
  uv?: readonly number[],
): void {
  // Counter-clockwise seen from above (+Y): (x0,z1) → (x1,z1) → (x1,z0) → (x0,z0).
  bucket.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], c, uv);
}

const GLOW_UV = [0, 0, 1, 0, 1, 1, 0, 1] as const;

/** Soft additive glow decal lying on the floor. */
export function addFloorGlow(
  ctx: BuildContext,
  floor: number,
  x: number,
  z: number,
  y: number,
  sizeX: number,
  sizeZ: number,
  c: THREE.Color,
): void {
  const bucket = ctx.builder.get('glow', floor, x);
  floorQuad(bucket, x - sizeX / 2, x + sizeX / 2, z - sizeZ / 2, z + sizeZ / 2, y, c, GLOW_UV);
}

function addPiece(ctx: BuildContext, piece: Piece): void {
  const { builder, layout } = ctx;
  const b = piece.box;
  const f = piece.floor;
  const F = layout.floorCount;

  switch (piece.kind) {
    case 'slab': {
      // Top = floor of level f, bottom = ceiling of level f-1, sides = slab edge.
      if (f < F)
        builder.get('floor', f, b.minX, b.maxX).box(b, color(COLORS.corridorFloor), FACE.PY);
      if (f > 0) {
        builder.get('ceiling', f - 1, b.minX, b.maxX).box(b, color(COLORS.ceiling), FACE.NY);
        builder
          .get('wall', f - 1, b.minX, b.maxX)
          .box(b, color(COLORS.slabEdge), FACE.NX | FACE.PX | FACE.NZ | FACE.PZ);
      }
      break;
    }
    case 'exteriorWall':
      builder
        .get('wall', f, b.minX, b.maxX)
        .box(b, color(COLORS.exteriorWall), FACE.ALL & ~FACE.NY);
      break;
    case 'storeWall':
      builder
        .get('wall', f, b.minX, b.maxX)
        .box(b, color(COLORS.storeWall), FACE.NX | FACE.PX | FACE.NZ | FACE.PZ);
      break;
    case 'pillar': {
      builder.get('plain', f, b.minX, b.maxX).box(b, color(COLORS.pillar), FACE.ALL & ~FACE.NY);
      // Vertical neon strip on the corridor side.
      const cz = (b.minZ + b.maxZ) / 2;
      const towardCorridor = cz > 0 ? -1 : 1;
      const faceZ = towardCorridor < 0 ? b.minZ : b.maxZ;
      const cx = (b.minX + b.maxX) / 2;
      builder
        .get('emissive', f, cx)
        .box(
          makeBox(
            cx - 0.05,
            b.minY + 0.35,
            Math.min(faceZ, faceZ + towardCorridor * 0.03),
            cx + 0.05,
            b.maxY - 0.35,
            Math.max(faceZ, faceZ + towardCorridor * 0.03),
          ),
          color(COLORS.pillarNeon),
        );
      break;
    }
    case 'header':
      builder.get('plain', f, b.minX, b.maxX).box(b, color(COLORS.header));
      break;
    case 'glass':
      addGlassFront(ctx, f, b);
      break;
    case 'shutter':
      builder.get('shutter', f, b.minX, b.maxX).box(b, color(COLORS.shutter), FACE.NZ | FACE.PZ);
      // Bottom rail of the shutter.
      builder
        .get('plain', f, b.minX, b.maxX)
        .box(
          makeBox(b.minX, b.minY, b.minZ - 0.03, b.maxX, b.minY + 0.1, b.maxZ + 0.03),
          color(COLORS.header),
        );
      break;
    case 'railing': {
      const cap = 0.06;
      builder
        .get('glass', f, b.minX, b.maxX)
        .box(makeBox(b.minX, b.minY, b.minZ, b.maxX, b.maxY - cap, b.maxZ), color(0xffffff));
      builder
        .get('plain', f, b.minX, b.maxX)
        .box(
          makeBox(b.minX - 0.03, b.maxY - cap, b.minZ - 0.03, b.maxX + 0.03, b.maxY, b.maxZ + 0.03),
          color(COLORS.railCap),
        );
      break;
    }
    case 'skylight':
      // Drawn by buildAtrium (it needs its own textured mesh).
      break;
  }
}

/** Storefront glass with a metal frame: kick plate, top rail and mullions every ~2.5 m. */
function addGlassFront(ctx: BuildContext, floor: number, b: Box): void {
  const glass = ctx.builder.get('glass', floor, b.minX, b.maxX);
  const metal = ctx.builder.get('plain', floor, b.minX, b.maxX);
  const kick = 0.14;
  const rail = 0.07;
  const zMid = (b.minZ + b.maxZ) / 2;
  const z0 = zMid - 0.03;
  const z1 = zMid + 0.03;
  glass.box(
    makeBox(b.minX, b.minY + kick, z0, b.maxX, b.maxY - rail, z1),
    color(0xffffff),
    FACE.NZ | FACE.PZ,
  );
  metal.box(makeBox(b.minX, b.minY, b.minZ, b.maxX, b.minY + kick, b.maxZ), color(COLORS.metal));
  metal.box(makeBox(b.minX, b.maxY - rail, b.minZ, b.maxX, b.maxY, b.maxZ), color(COLORS.metal));
  const width = b.maxX - b.minX;
  const panels = Math.max(1, Math.round(width / 2.5));
  for (let i = 0; i <= panels; i++) {
    const x = b.minX + (width * i) / panels;
    const x0 = Math.max(b.minX, x - 0.04);
    const x1 = Math.min(b.maxX, x + 0.04);
    if (x1 - x0 < 0.01) continue;
    metal.box(makeBox(x0, b.minY + kick, b.minZ, x1, b.maxY - rail, b.maxZ), color(COLORS.metal));
  }
}

function addStoreDetails(ctx: BuildContext, store: StoreLayout): void {
  const { builder } = ctx;
  const zone = getZone(store.zone);
  const f = store.floor;
  const y0 = floorY(f);
  const r = store.interior;
  const open = store.entrance !== null;
  const north = store.side === 'north';

  if (open) {
    // Zone-colored floor inside the store, a hair above the corridor floor.
    const overlay = builder.get('floor', f, r.minX, r.maxX);
    floorQuad(overlay, r.minX, r.maxX, r.minZ, r.maxZ, y0 + 0.004, color(zone.floor));

    // Back wall: a painted accent band and a neon strip in the zone color.
    const backZ = north ? r.maxZ : r.minZ;
    const inward = north ? -1 : 1;
    const zA = backZ;
    const zB = backZ + inward * 0.03;
    builder
      .get('plain', f, r.minX, r.maxX)
      .box(
        makeBox(r.minX, y0, Math.min(zA, zB), r.maxX, y0 + 3.0, Math.max(zA, zB)),
        mix(zone.neon, 0x1a1d2e, 0.72),
        north ? FACE.NZ : FACE.PZ,
      );
    const zC = backZ + inward * 0.06;
    builder
      .get('emissive', f, r.minX, r.maxX)
      .box(
        makeBox(
          r.minX + 0.4,
          y0 + 3.1,
          Math.min(zA, zC),
          r.maxX - 0.4,
          y0 + 3.18,
          Math.max(zA, zC),
        ),
        color(zone.neon),
      );
  }

  // Neon sign on the header band, facing the corridor.
  const sign = store.sign;
  ctx.labels.push({
    floor: f,
    texture: signTexture(store.name, zone.neon, sign.width, sign.height),
    sharedTexture: false,
    x: sign.x,
    y: sign.y,
    z: sign.z,
    width: sign.width,
    height: sign.height,
    rotY: store.facing > 0 ? 0 : Math.PI,
    brightness: open ? 1 : 0.16,
    flicker: open && ctx.rng() < 0.15,
    phase: ctx.rng() * 100,
  });

  if (open) {
    // The sign's colored light spilling onto the corridor floor.
    addFloorGlow(
      ctx,
      f,
      sign.x,
      store.frontZ + store.facing * 2.2,
      y0 + 0.012,
      sign.width + 4,
      4.5,
      scale(zone.neon, 0.3),
    );
  }
}

function addLights(ctx: BuildContext): void {
  const { builder, layout, rng } = ctx;
  for (const light of layout.lights) {
    const isStore = light.kind === 'store';
    const store = isStore ? storeAt(layout, light.x, floorY(light.floor), light.z) : null;
    const panelColor = color(isStore ? COLORS.storePanel : COLORS.corridorPanel);
    const poolColor = store
      ? mix(0xffffff, getZone(store.zone).neon, 0.35).multiplyScalar(0.2)
      : scale(0xfff1d6, 0.17);
    const poolSize = isStore ? 4.6 : 5.2;
    const y0 = floorY(light.floor);

    if (light.flicker) {
      ctx.flickerLights.push({
        floor: light.floor,
        x: light.x,
        y: light.y,
        z: light.z,
        floorY: y0 + 0.014,
        panelColor: panelColor.clone(),
        poolColor,
        poolSize,
        phase: rng() * 1000,
      });
      continue;
    }

    builder
      .get('emissive', light.floor, light.x)
      .box(
        makeBox(
          light.x - 0.6,
          light.y - 0.03,
          light.z - 0.6,
          light.x + 0.6,
          light.y + 0.05,
          light.z + 0.6,
        ),
        panelColor,
        FACE.ALL & ~FACE.PY,
      );
    addFloorGlow(ctx, light.floor, light.x, light.z, y0 + 0.014, poolSize, poolSize, poolColor);
  }
}

function addExits(ctx: BuildContext): void {
  const exitTexture = exitSignTexture();
  const wallFace = MALL.halfLength - MALL.wallThickness;
  for (const exit of ctx.layout.exits) {
    ctx.labels.push({
      floor: exit.floor,
      texture: exitTexture,
      sharedTexture: true,
      x: exit.x + exit.facing * 0.02,
      y: exit.y,
      z: exit.z,
      width: 1.1,
      height: 0.41,
      rotY: exit.facing > 0 ? Math.PI / 2 : -Math.PI / 2,
      brightness: 1,
      flicker: false,
      phase: 0,
    });

    // Locked double doors painted on the end wall under the sign.
    const y0 = floorY(exit.floor);
    const side = exit.facing > 0 ? -1 : 1; // which end wall
    const x0 = side * wallFace;
    const x1 = x0 + exit.facing * 0.06;
    const xa = Math.min(x0, x1);
    const xb = Math.max(x0, x1);
    const plain = ctx.builder.get('plain', exit.floor, x0);
    plain.box(makeBox(xa, y0, -1.4, xb, y0 + 2.6, 1.4), color(COLORS.door));
    const xc = x0 + exit.facing * 0.1;
    plain.box(
      makeBox(Math.min(x1, xc), y0 + 1.0, -1.2, Math.max(x1, xc), y0 + 1.08, 1.2),
      color(COLORS.metal),
    );
    plain.box(
      makeBox(Math.min(x1, xc), y0, -0.02, Math.max(x1, xc), y0 + 2.6, 0.02),
      color(0x11141c),
    );
    addFloorGlow(
      ctx,
      exit.floor,
      x0 + exit.facing * 1.2,
      0,
      y0 + 0.013,
      2.4,
      3.5,
      scale(0x3dff7a, 0.18),
    );
  }
}
