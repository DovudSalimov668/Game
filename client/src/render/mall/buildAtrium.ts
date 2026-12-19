/**
 * The atrium and corridor props: escalators, the glowing gallery edges, the fountain,
 * benches, planters, kiosks, directory boards and the skylight with its night sky.
 *
 * As everywhere, the shapes follow the shared colliders: an escalator is drawn as a solid
 * wedge down to the floor because that's exactly what its collision boxes are.
 */
import { MALL, floorY, makeBox, type EscalatorLayout, type PropLayout } from '@overclock/shared';
import * as THREE from 'three';
import { addFloorGlow } from './buildStructure';
import { ALWAYS_VISIBLE, addProduct, color, pickFrom, scale, type BuildContext } from './context';
import { FACE } from './meshBuilder';
import { directoryTexture, kioskTexture, skylightTexture } from './textures';

/** Everything except the bottom face, for objects standing on the floor. */
const NO_BOTTOM = FACE.ALL & ~FACE.NY;

const KIOSK_NEONS = [0xff3ad0, 0x4fd1ff, 0xc6ff3a, 0xffa51f, 0xa070ff] as const;

export interface AtriumExtras {
  /** The night sky above the skylight (its own mesh: textured, unaffected by fog). */
  sky: THREE.Mesh;
}

export function buildAtrium(ctx: BuildContext): AtriumExtras {
  addGalleryEdges(ctx);
  addEscalators(ctx);
  const directory = directoryTexture(ctx.layout);
  let directoryUsed = false;
  for (const prop of ctx.layout.props) {
    if (prop.kind === 'directory') directoryUsed = true;
    addProp(ctx, prop, directory);
  }
  if (!directoryUsed) directory.dispose();
  return { sky: buildSky(ctx) };
}

/** Neon strips along the slab edges around the void, on every upper floor. */
function addGalleryEdges(ctx: BuildContext): void {
  const A = ctx.layout.atrium;
  const emissive = ctx.builder.get('emissive', ALWAYS_VISIBLE, 0);
  for (let f = 1; f < ctx.layout.floorCount; f++) {
    const y0 = floorY(f) - 0.24;
    const y1 = floorY(f) - 0.14;
    const cyan = color(0x4fd1ff);
    const magenta = color(0xff3ad0);
    emissive.box(makeBox(A.minX, y0, A.maxZ - 0.02, A.maxX, y1, A.maxZ), cyan);
    emissive.box(makeBox(A.minX, y0, A.minZ, A.maxX, y1, A.minZ + 0.02), cyan);
    emissive.box(makeBox(A.maxX - 0.02, y0, A.minZ, A.maxX, y1, A.maxZ), magenta);
    emissive.box(makeBox(A.minX, y0, A.minZ, A.minX + 0.02, y1, A.maxZ), magenta);
  }
}

function addEscalators(ctx: BuildContext): void {
  const { escalators } = ctx.layout;
  for (const esc of escalators) addEscalator(ctx, esc);

  // Each side of the atrium has a pair of escalators; fill the narrow gap between them and
  // close the high end, which is visible from the ground-floor corridor.
  const bw = MALL.escalator.balustradeWidth;
  for (const side of [-1, 1]) {
    const pair = escalators
      .filter((e) => Math.sign(e.ramp.minX + e.ramp.maxX) === side)
      .sort((a, b) => a.ramp.minZ - b.ramp.minZ);
    if (pair.length === 0) continue;
    const first = pair[0]!.ramp;
    const last = pair[pair.length - 1]!.ramp;
    const xLow = first.rise > 0 ? first.minX : first.maxX;
    const xHigh = first.rise > 0 ? first.maxX : first.minX;
    const plain = ctx.builder.get(
      'plain',
      ALWAYS_VISIBLE,
      Math.min(xLow, xHigh),
      Math.max(xLow, xHigh),
    );
    for (let i = 0; i + 1 < pair.length; i++) {
      const g0 = pair[i]!.ramp.maxZ + bw;
      const g1 = pair[i + 1]!.ramp.minZ - bw;
      if (g1 - g0 > 0.01) {
        plain.slopedBoxX(
          xLow,
          xHigh,
          g0,
          g1,
          first.bottomY,
          first.bottomY,
          first.bottomY + 0.1,
          first.topY + 0.1,
          color(0xa7adbd),
        );
      }
    }
    const slabBottom = first.topY - MALL.slabThickness;
    const e0 = xHigh - first.rise * 0.05;
    plain.box(
      makeBox(
        Math.min(e0, xHigh),
        first.bottomY,
        first.minZ - bw,
        Math.max(e0, xHigh),
        slabBottom,
        last.maxZ + bw,
      ),
      color(0x8f95a6),
    );
  }
}

function addEscalator(ctx: BuildContext, esc: EscalatorLayout): void {
  const r = esc.ramp;
  const s = r.rise;
  const xLow = s > 0 ? r.minX : r.maxX;
  const xHigh = s > 0 ? r.maxX : r.minX;
  const run = Math.abs(xHigh - xLow);
  const height = (x: number) => r.bottomY + (((x - xLow) * s) / run) * (r.topY - r.bottomY);
  const bw = MALL.escalator.balustradeWidth;
  const minX = Math.min(xLow, xHigh);
  const maxX = Math.max(xLow, xHigh);
  const plain = ctx.builder.get('plain', ALWAYS_VISIBLE, minX, maxX);
  const glass = ctx.builder.get('glass', ALWAYS_VISIBLE, minX, maxX);
  const emissive = ctx.builder.get('emissive', ALWAYS_VISIBLE, minX, maxX);

  // Steps: stair-shaped treads that follow the (smooth) collision ramp within ±12 cm.
  const steps = Math.round(run / 0.4);
  const stepColor = color(0x3a3d48);
  const noseColor = color(0xffc93a);
  for (let i = 0; i < steps; i++) {
    const xa = xLow + (s * run * i) / steps;
    const xb = xLow + (s * run * (i + 1)) / steps;
    const top = height((xa + xb) / 2) + 0.1;
    const bottom = Math.max(r.bottomY, top - 0.3);
    plain.box(makeBox(Math.min(xa, xb), bottom, r.minZ, Math.max(xa, xb), top, r.maxZ), stepColor);
    const xn = xa + s * 0.05;
    plain.box(
      makeBox(
        Math.min(xa, xn),
        top - 0.01,
        r.minZ + 0.03,
        Math.max(xa, xn),
        top + 0.004,
        r.maxZ - 0.03,
      ),
      noseColor,
    );
  }

  // Balustrades on both sides: solid cladding to the floor, glass, black handrail, LED line.
  const steel = color(0xa7adbd);
  const rubber = color(0x15161c);
  const led = color(esc.direction === 'up' ? 0x4fd1ff : 0xff3ad0);
  const hl = height(xLow);
  const hh = height(xHigh);
  for (const [z0, z1, outward] of [
    [r.minZ - bw, r.minZ, -1],
    [r.maxZ, r.maxZ + bw, 1],
  ] as const) {
    const zc = (z0 + z1) / 2;
    plain.slopedBoxX(xLow, xHigh, z0, z1, r.bottomY, r.bottomY, hl + 0.1, hh + 0.1, steel);
    glass.slopedBoxX(
      xLow,
      xHigh,
      zc - 0.02,
      zc + 0.02,
      hl + 0.1,
      hh + 0.1,
      hl + 0.95,
      hh + 0.95,
      color(0xffffff),
    );
    plain.slopedBoxX(
      xLow,
      xHigh,
      zc - 0.06,
      zc + 0.06,
      hl + 0.95,
      hh + 0.95,
      hl + 1.05,
      hh + 1.05,
      rubber,
    );
    const faceZ = outward < 0 ? z0 : z1;
    const zl0 = Math.min(faceZ, faceZ + outward * 0.01);
    const zl1 = Math.max(faceZ, faceZ + outward * 0.01);
    emissive.slopedBoxX(xLow, xHigh, zl0, zl1, hl - 0.1, hh - 0.1, hl - 0.04, hh - 0.04, led);
  }

  // Comb plates at both ends.
  const plate = color(0x8f95a6);
  const landing = esc.landingLength;
  const xb0 = xLow - s * landing;
  plain.box(
    makeBox(
      Math.min(xb0, xLow),
      r.bottomY,
      r.minZ - bw,
      Math.max(xb0, xLow),
      r.bottomY + 0.015,
      r.maxZ + bw,
    ),
    plate,
  );
  const xt1 = xHigh + s * landing;
  plain.box(
    makeBox(
      Math.min(xHigh, xt1),
      r.topY,
      r.minZ - bw,
      Math.max(xHigh, xt1),
      r.topY + 0.015,
      r.maxZ + bw,
    ),
    plate,
  );
}

function addProp(ctx: BuildContext, prop: PropLayout, directory: THREE.Texture): void {
  switch (prop.kind) {
    case 'fountain':
      fountain(ctx, prop);
      break;
    case 'bench':
      bench(ctx, prop);
      break;
    case 'planter':
      planter(ctx, prop);
      break;
    case 'kiosk':
      kiosk(ctx, prop);
      break;
    case 'directory':
      directoryBoard(ctx, prop, directory);
      break;
    case 'counter':
      // Store counters are drawn with the store fixtures.
      break;
  }
}

function fountain(ctx: BuildContext, p: PropLayout): void {
  const { x, y, z } = p;
  const stone = color(0xc9cbd6);
  const plain = ctx.builder.get('plain', p.floor, x);
  const emissive = ctx.builder.get('emissive', p.floor, x);
  // Cross-shaped basin, matching the two collider boxes.
  plain.box(makeBox(x - 2.6, y, z - 1.6, x + 2.6, y + 0.6, z + 1.6), stone, NO_BOTTOM);
  // The second arm as two separate pieces, so no faces overlap (overlaps flicker).
  plain.box(makeBox(x - 1.6, y, z + 1.6, x + 1.6, y + 0.6, z + 2.6), stone, NO_BOTTOM & ~FACE.NZ);
  plain.box(makeBox(x - 1.6, y, z - 2.6, x + 1.6, y + 0.6, z - 1.6), stone, NO_BOTTOM & ~FACE.PZ);
  // Water surface: three non-overlapping rectangles (overlaps would flicker).
  const water = color(0x1b6f9c);
  const wy = y + 0.61;
  emissive.box(makeBox(x - 2.45, wy - 0.01, z - 1.45, x + 2.45, wy, z + 1.45), water, FACE.PY);
  emissive.box(makeBox(x - 1.45, wy - 0.01, z + 1.45, x + 1.45, wy, z + 2.45), water, FACE.PY);
  emissive.box(makeBox(x - 1.45, wy - 0.01, z - 2.45, x + 1.45, wy, z - 1.45), water, FACE.PY);
  // Center column with a bowl and a glowing jet.
  plain.box(makeBox(x - 0.35, y, z - 0.35, x + 0.35, y + 2.2, z + 0.35), stone);
  plain.box(makeBox(x - 0.7, y + 1.6, z - 0.7, x + 0.7, y + 1.75, z + 0.7), stone);
  emissive.box(makeBox(x - 0.08, y + 2.2, z - 0.08, x + 0.08, y + 2.9, z + 0.08), color(0x9fe8ff));
  addFloorGlow(ctx, p.floor, x, z, y + 0.012, 9, 9, scale(0x4fd1ff, 0.22));
}

function bench(ctx: BuildContext, p: PropLayout): void {
  const { x, y, z } = p;
  const plain = ctx.builder.get('plain', p.floor, x);
  plain.box(makeBox(x - 1.1, y + 0.4, z - 0.3, x + 1.1, y + 0.5, z + 0.3), color(0x9b6b43));
  for (const dx of [-0.9, 0.8]) {
    plain.box(makeBox(x + dx, y, z - 0.25, x + dx + 0.1, y + 0.4, z + 0.25), color(0x2a2d33));
  }
}

const foliageShape = new THREE.IcosahedronGeometry(1, 0);
const matrix = new THREE.Matrix4();

function planter(ctx: BuildContext, p: PropLayout): void {
  const { x, y, z } = p;
  const { rng } = ctx;
  ctx.builder
    .get('wall', p.floor, x)
    .box(makeBox(x - 0.7, y, z - 0.7, x + 0.7, y + 0.8, z + 0.7), color(0x8f93a3), NO_BOTTOM);
  const plain = ctx.builder.get('plain', p.floor, x);
  plain.box(
    makeBox(x - 0.62, y + 0.78, z - 0.62, x + 0.62, y + 0.81, z + 0.62),
    color(0x3b2a20),
    FACE.PY,
  );
  const greens = [0x2f9e5a, 0x3fbf6a, 0x247a46, 0x58c46d];
  const count = 2 + Math.floor(rng() * 3);
  for (let i = 0; i < count; i++) {
    const radius = 0.35 + rng() * 0.3;
    matrix.compose(
      new THREE.Vector3(
        x + (rng() - 0.5) * 0.6,
        y + 0.8 + radius * 0.8 + rng() * 0.5,
        z + (rng() - 0.5) * 0.6,
      ),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rng() * 3, rng() * 3, 0)),
      new THREE.Vector3(radius, radius * 1.15, radius),
    );
    plain.geometry(foliageShape, matrix, color(pickFrom(rng, greens)));
  }
}

function kiosk(ctx: BuildContext, p: PropLayout): void {
  const { x, y, z } = p;
  const neon = pickFrom(ctx.rng, KIOSK_NEONS);
  const plain = ctx.builder.get('plain', p.floor, x);
  const emissive = ctx.builder.get('emissive', p.floor, x);
  plain.box(makeBox(x - 1.6, y, z - 1.1, x + 1.6, y + 1.05, z + 1.1), color(0xe6e8f0), NO_BOTTOM);
  emissive.box(makeBox(x - 1.61, y + 0.85, z - 1.11, x + 1.61, y + 0.92, z + 1.11), color(neon));
  plain.box(makeBox(x - 1.65, y + 1.05, z - 1.15, x + 1.65, y + 1.1, z + 1.15), color(0x1d2130));
  for (const dx of [-1.55, 1.47]) {
    for (const dz of [-1.05, 0.97]) {
      plain.box(
        makeBox(x + dx, y + 1.1, z + dz, x + dx + 0.08, y + 2.5, z + dz + 0.08),
        color(0x8d93a6),
      );
    }
  }
  plain.box(makeBox(x - 1.7, y + 2.5, z - 1.2, x + 1.7, y + 2.7, z + 1.2), scale(neon, 0.25));
  // Name board standing on the canopy, readable from both long sides.
  plain.box(makeBox(x - 1.25, y + 2.7, z - 0.05, x + 1.25, y + 3.18, z + 0.05), color(0x101424));
  const texture = kioskTexture(p.label ?? 'Kiosk', neon);
  for (const side of [-1, 1]) {
    ctx.labels.push({
      floor: p.floor,
      texture,
      // Both boards show the same texture; only one of them "owns" it for dispose().
      sharedTexture: side > 0,
      x,
      y: y + 2.94,
      z: z + side * 0.056,
      width: 2.4,
      height: 0.45,
      rotY: side > 0 ? 0 : Math.PI,
      brightness: 1,
      flicker: false,
      phase: 0,
    });
  }
  // A few gadgets on the counter.
  for (let i = 0; i < 6; i++) {
    const px = x - 1.3 + i * 0.52;
    addProduct(ctx, p.floor, {
      x: px,
      y: y + 1.1 + 0.04,
      z: z + (ctx.rng() - 0.5) * 1.2,
      sx: 0.18,
      sy: 0.08,
      sz: 0.14,
      color: color(pickFrom(ctx.rng, [0x111317, 0xe8eaef, 0x9aa7ff, 0xffc1d9])),
    });
  }
}

function directoryBoard(ctx: BuildContext, p: PropLayout, texture: THREE.Texture): void {
  const { x, y, z } = p;
  const plain = ctx.builder.get('plain', p.floor, x);
  plain.box(makeBox(x - 0.9, y, z - 0.2, x + 0.9, y + 0.2, z + 0.2), color(0x2a2e3a));
  plain.box(makeBox(x - 0.9, y + 0.2, z - 0.15, x + 0.9, y + 2.5, z + 0.15), color(0x1a1f33));
  for (const side of [-1, 1]) {
    ctx.labels.push({
      floor: p.floor,
      texture,
      sharedTexture: true,
      x,
      y: y + 1.35,
      z: z + side * 0.155,
      width: 1.6,
      height: 2.2,
      rotY: side > 0 ? 0 : Math.PI,
      brightness: 1,
      flicker: false,
      phase: 0,
    });
  }
}

/** The skylight: a night-sky plane above the roof opening, and the short shaft around it. */
function buildSky(ctx: BuildContext): THREE.Mesh {
  const A = ctx.layout.atrium;
  const roofY = floorY(ctx.layout.floorCount);
  const wall = ctx.builder.get('wall', ALWAYS_VISIBLE, 0);
  const shaft = color(0x2a3048);
  const t = 0.1;
  const top = roofY + 0.55;
  wall.box(makeBox(A.minX - t, roofY, A.maxZ, A.maxX + t, top, A.maxZ + t), shaft);
  wall.box(makeBox(A.minX - t, roofY, A.minZ - t, A.maxX + t, top, A.minZ), shaft);
  wall.box(makeBox(A.maxX, roofY, A.minZ, A.maxX + t, top, A.maxZ), shaft);
  wall.box(makeBox(A.minX - t, roofY, A.minZ, A.minX, top, A.maxZ), shaft);
  const purple = color(0xa070ff);
  const emissive = ctx.builder.get('emissive', ALWAYS_VISIBLE, 0);
  const sy0 = roofY - MALL.slabThickness;
  emissive.box(makeBox(A.minX, sy0, A.maxZ - 0.02, A.maxX, sy0 + 0.06, A.maxZ), purple);
  emissive.box(makeBox(A.minX, sy0, A.minZ, A.maxX, sy0 + 0.06, A.minZ + 0.02), purple);

  const width = A.maxX - A.minX;
  const depth = A.maxZ - A.minZ;
  const geometry = new THREE.PlaneGeometry(width, depth);
  const material = new THREE.MeshBasicMaterial({
    map: skylightTexture(ctx.rng, width, depth),
    fog: false,
    toneMapped: false,
  });
  const sky = new THREE.Mesh(geometry, material);
  sky.name = 'sky';
  sky.position.set((A.minX + A.maxX) / 2, roofY + 0.5, (A.minZ + A.maxZ) / 2);
  sky.rotation.x = Math.PI / 2; // face down into the atrium
  return sky;
}
