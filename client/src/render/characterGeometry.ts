import type { Appearance } from '@overclock/shared';
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  Matrix4,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Phase 7: turns an Appearance into 3D shapes.
 *
 * The figure is a small skeleton of joints (hips, neck, shoulders, elbows,
 * knees). Everything between two joints moves as one piece, so everything
 * between two joints is merged into ONE geometry with a color per vertex:
 * a forearm with a sleeve, a cuff and a hand is still a single draw call.
 * A whole character is 11 draw calls (10 body parts + the face), however many
 * accessories it wears. With 8 players that matters.
 *
 * Every geometry has its joint at the origin, so rotating the mesh swings the
 * limb around its shoulder, elbow, hip or knee. Models face -Z, like the camera.
 */

/** Where the joints are, in metres, for the "normal" body at height 1. */
export const RIG = {
  /** Hip joint above the ground = thigh + shin. */
  HIP: 0.78,
  THIGH: 0.38,
  SHIN: 0.4,
  HIP_X: 0.1,
  /** Relative to the hips: */
  SHOULDER_Y: 0.48,
  HEAD_Y: 0.77,
  UPPER_ARM: 0.24,
  /** Elbow to the middle of the hand. */
  FOREARM: 0.25,
  HEAD_RADIUS: 0.2,
} as const;

/** How wide each body type is. Purely visual: the hit box never changes. */
const BUILD = {
  slim: { torso: 0.88, depth: 0.88, limb: 0.86 },
  normal: { torso: 1, depth: 1, limb: 1 },
  bulky: { torso: 1.22, depth: 1.2, limb: 1.2 },
} as const;

/** What sits on the head: it decides which hair and which accessories still fit. */
export type Headwear = 'hat' | 'helmet';

export interface CharacterGeometry {
  torso: BufferGeometry;
  head: BufferGeometry;
  upperArmL: BufferGeometry;
  upperArmR: BufferGeometry;
  forearmL: BufferGeometry;
  forearmR: BufferGeometry;
  thighL: BufferGeometry;
  thighR: BufferGeometry;
  shinL: BufferGeometry;
  shinR: BufferGeometry;
  /** Distance of the shoulders and hips from the middle, for this body type. */
  shoulderX: number;
  hipX: number;
  /** Half the depth of the chest: gear is mounted in front of and behind it. */
  chestDepth: number;
  /** Radius of the trouser leg below the knee: greaves go around it. */
  shinRadius: number;
}

type Triple = [number, number, number];

/** Collects colored shapes and glues them together. */
class PartBuilder {
  private readonly pieces: BufferGeometry[] = [];

  add(
    geometry: BufferGeometry,
    color: string,
    position: Triple = [0, 0, 0],
    rotation: Triple = [0, 0, 0],
    scale: Triple = [1, 1, 1],
  ): this {
    // Non-indexed: shapes with and without an index can't be merged together.
    const piece = geometry.index ? geometry.toNonIndexed() : geometry;
    if (piece !== geometry) geometry.dispose();
    piece.applyMatrix4(
      new Matrix4().compose(
        new Vector3(...position),
        new Quaternion().setFromEuler(new Euler(...rotation)),
        new Vector3(...scale),
      ),
    );
    piece.deleteAttribute('uv'); // no textures here; less memory
    const rgb = new Color(color);
    const count = piece.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) rgb.toArray(colors, i * 3);
    piece.setAttribute('color', new BufferAttribute(colors, 3));
    this.pieces.push(piece);
    return this;
  }

  box(size: Triple, color: string, position: Triple, rotation?: Triple): this {
    return this.add(new BoxGeometry(...size), color, position, rotation);
  }

  ball(radius: number, color: string, position: Triple, scale?: Triple): this {
    return this.add(new SphereGeometry(radius, 14, 10), color, position, undefined, scale);
  }

  /** A limb segment hanging down from (0, -from) to (0, -to) with rounded ends. */
  limb(radius: number, from: number, to: number, color: string): this {
    const straight = Math.max(0.01, to - from - radius * 2);
    return this.add(new CapsuleGeometry(radius, straight, 3, 10), color, [0, -(from + to) / 2, 0]);
  }

  /** A ring, for collars, cuffs, straps. Lies flat (around the Y axis). */
  ring(radius: number, tube: number, color: string, position: Triple, scale?: Triple): this {
    const torus = new TorusGeometry(radius, tube, 6, 18).rotateX(Math.PI / 2);
    return this.add(torus, color, position, undefined, scale);
  }

  build(): BufferGeometry {
    const merged = mergeGeometries(this.pieces);
    for (const piece of this.pieces) piece.dispose();
    merged.computeBoundingSphere();
    return merged;
  }
}

/** The same color, darker (< 1) or lighter (> 1): folds, soles, seams. */
export function shade(color: string, factor: number): string {
  const c = new Color(color);
  // Black times anything stays black, so lightening mixes toward white instead.
  if (factor <= 1) c.multiplyScalar(factor);
  else c.lerp(new Color('#ffffff'), Math.min(1, factor - 1));
  return `#${c.getHexString()}`;
}

const METAL = '#c9ced6';
const DARK = '#1a1d26';
const WHITE = '#f4f5f7';

type Build = (typeof BUILD)[keyof typeof BUILD];

/** Half the chest's straight middle part, and the height of its center (see buildTorso). */
const CHEST_Y = 0.3;
const CHEST_HALF = 0.09;
const CHEST_R = 0.2;

/**
 * How far the shirt's surface is from the middle plane at (x, y). The chest is
 * a capsule (a cylinder with round ends), stretched to `w` and `d`. Straight
 * from x² + z² = r², with r shrinking in the round ends.
 */
function chestSurface(x: number, y: number, w: number, d: number): number {
  const along = Math.max(0, Math.abs(y - CHEST_Y) - CHEST_HALF);
  const inside = CHEST_R ** 2 - along ** 2 - (x / (1.05 * w)) ** 2;
  return d * Math.sqrt(Math.max(0, inside));
}

/**
 * A strap lying ON the chest or back between two points. One long flat box
 * would stick out like a plank where the body curves away, so it's made of
 * short pieces that each follow the surface.
 */
function addStrap(
  p: PartBuilder,
  color: string,
  body: { w: number; d: number },
  from: readonly [number, number],
  to: readonly [number, number],
  width: number,
  side: -1 | 1,
  lift = 0.006,
): void {
  const PIECES = 7;
  const at = (t: number): Vector3 => {
    const x = from[0] + (to[0] - from[0]) * t;
    const y = from[1] + (to[1] - from[1]) * t;
    return new Vector3(x, y, side * (chestSurface(x, y, body.w, body.d) + lift));
  };
  for (let i = 0; i < PIECES; i++) {
    const a = at(i / PIECES);
    const b = at((i + 1) / PIECES);
    const middle = new Vector3().addVectors(a, b).multiplyScalar(0.5);
    const along = new Vector3().subVectors(b, a);
    const length = along.length();
    along.normalize();
    // Which way the surface faces here: the gradient of the capsule's formula.
    const bend = Math.max(0, Math.abs(middle.y - CHEST_Y) - CHEST_HALF);
    const outward = new Vector3(
      middle.x / (1.05 * body.w) ** 2,
      Math.sign(middle.y - CHEST_Y) * bend,
      middle.z / body.d ** 2,
    );
    const across = new Vector3().crossVectors(along, outward).normalize();
    outward.crossVectors(across, along);
    const turn = new Euler().setFromRotationMatrix(new Matrix4().makeBasis(across, along, outward));
    // A bit longer than the gap, so there are no slits between the pieces.
    p.box([width, length + 0.012, 0.014], color, middle.toArray(), [turn.x, turn.y, turn.z]);
  }
}

/** Chest, belly, hips, neck, and what's worn on them. Origin: the middle of the hips. */
function buildTorso(a: Appearance, b: Build): BufferGeometry {
  const p = new PartBuilder();
  const w = b.torso;
  const d = 0.8 * b.depth;
  /** Surface of the chest at the front and back. */
  const front = 0.2 * d;
  const long = a.shirt === 'hoodie' || a.shirt === 'jacket';
  const body = { w, d };

  p.add(
    new CapsuleGeometry(CHEST_R, CHEST_HALF * 2, 6, 16),
    a.shirtColor,
    [0, CHEST_Y, 0],
    undefined,
    [1.05 * w, 1, d],
  );
  // Hips in the pants color, a little wider than the shirt so the edge shows.
  p.ball(0.2, a.pantsColor, [0, 0.03, 0], [1.03 * w, 0.62, d * 1.02]);
  p.add(new CylinderGeometry(0.065, 0.075, 0.12, 12), a.skin, [0, 0.59, 0]);

  if (a.shirt !== 'overalls') {
    // The bottom hem: long clothes hang lower.
    p.ring(0.196, 0.018, shade(a.shirtColor, 0.8), [0, long ? 0.07 : 0.11, 0], [1.05 * w, 1, d]);
  }
  if (a.shirt === 'tshirt') {
    p.ring(0.082, 0.016, shade(a.shirtColor, 0.75), [0, 0.545, 0]);
    // A bolt print on the chest: this is an electronics mall after all.
    const z = -front - 0.004;
    const bolt = shade(a.shirtColor, 1.7);
    p.box([0.028, 0.09, 0.012], bolt, [-0.012, 0.375, z], [0, 0, 0.45]);
    p.box([0.075, 0.022, 0.012], bolt, [0, 0.337, z], [0, 0, -0.2]);
    p.box([0.028, 0.09, 0.012], bolt, [0.012, 0.299, z], [0, 0, 0.45]);
  } else if (a.shirt === 'hoodie') {
    // Hood lying on the back, front pocket, two strings.
    p.ball(0.14, shade(a.shirtColor, 0.85), [0, 0.52, 0.1], [1.05, 0.62, 0.75]);
    p.ring(0.1, 0.03, shade(a.shirtColor, 0.9), [0, 0.54, 0.01]);
    p.box([0.2 * w, 0.1, 0.03], shade(a.shirtColor, 0.8), [0, 0.19, -front + 0.004]);
    for (const x of [-0.04, 0.04]) p.box([0.01, 0.11, 0.01], WHITE, [x, 0.44, -front - 0.002]);
  } else if (a.shirt === 'jacket') {
    // Open jacket: a light shirt shows in a strip down the middle, with a collar.
    addStrap(p, WHITE, body, [0, 0.11], [0, 0.52], 0.1, -1, 0);
    for (const side of [-1, 1]) {
      const x = side * 0.055;
      addStrap(p, METAL, body, [x, 0.11], [x, 0.51], 0.014, -1, 0.003);
      p.box(
        [0.075, 0.08, 0.03],
        shade(a.shirtColor, 0.75),
        [side * 0.07, 0.53, -0.07],
        [0.35, 0, side * 0.5],
      );
      p.box(
        [0.07, 0.012, 0.02],
        shade(a.shirtColor, 0.6),
        [side * 0.12 * w, 0.22, -front * 0.86],
        [0, side * -0.4, 0],
      );
    }
  } else {
    // Overalls: a bib and two straps over a t-shirt, with metal buckles.
    p.box([0.22 * w, 0.2, 0.05], a.pantsColor, [0, 0.29, -front + 0.012]);
    p.box([0.1, 0.07, 0.012], shade(a.pantsColor, 0.75), [0, 0.31, -front - 0.016]);
    p.add(new CapsuleGeometry(0.2, 0.02, 6, 16), a.pantsColor, [0, 0.13, 0], undefined, [
      1.08 * w,
      0.8,
      d * 1.05,
    ]);
    for (const side of [-1, 1]) {
      const x = side * 0.09 * w;
      addStrap(p, a.pantsColor, body, [x, 0.37], [x, 0.555], 0.04, -1);
      addStrap(p, a.pantsColor, body, [x, 0.14], [x, 0.555], 0.04, 1);
      p.box([0.045, 0.03, 0.03], METAL, [x, 0.385, -front - 0.004]);
    }
  }

  if (a.shirt !== 'overalls') {
    // Belt with a buckle.
    p.ring(0.2, 0.014, DARK, [0, 0.06, 0], [1.02 * w, 1, d]);
    if (!long) p.box([0.05, 0.035, 0.02], METAL, [0, 0.06, -front - 0.012]);
  }
  buildNeckwear(p, a, front);
  buildBag(p, a, body, front);
  return p.build();
}

function buildNeckwear(p: PartBuilder, a: Appearance, front: number): void {
  if (a.neck === 'scarf') {
    p.ring(0.095, 0.042, a.extraColor, [0, 0.565, 0]);
    p.box(
      [0.075, 0.24, 0.028],
      shade(a.extraColor, 0.88),
      [0.07, 0.44, -front - 0.012],
      [-0.08, 0, 0.12],
    );
    p.box([0.078, 0.02, 0.03], WHITE, [0.084, 0.345, -front - 0.004], [-0.08, 0, 0.12]);
  } else if (a.neck === 'bowtie') {
    for (const side of [-1, 1]) {
      p.add(
        new ConeGeometry(0.04, 0.07, 8),
        a.extraColor,
        [side * 0.036, 0.505, -front * 0.82],
        [0, 0, (side * Math.PI) / 2],
        [1, 1, 0.6],
      );
    }
    p.ball(0.018, shade(a.extraColor, 0.75), [0, 0.505, -front * 0.84 - 0.008]);
  }
}

/** Bags hang on the torso. A hover pack in the "back" slot replaces them (see `hideBag`). */
function buildBag(
  p: PartBuilder,
  a: Appearance,
  body: { w: number; d: number },
  front: number,
): void {
  const { w } = body;
  if (a.bag === 'backpack') {
    const back = front + 0.075;
    p.box([0.28, 0.34, 0.14], a.extraColor, [0, 0.31, back]);
    p.add(
      new CylinderGeometry(0.07, 0.07, 0.28, 12),
      shade(a.extraColor, 0.85),
      [0, 0.48, back],
      [0, 0, Math.PI / 2],
    );
    p.box([0.2, 0.14, 0.05], shade(a.extraColor, 0.75), [0, 0.23, back + 0.08]);
    p.box([0.03, 0.03, 0.02], METAL, [0, 0.31, back + 0.1]);
    for (const side of [-1, 1]) {
      const x = side * 0.115 * w;
      addStrap(p, shade(a.extraColor, 0.7), body, [x, 0.17], [x, 0.54], 0.045, -1, 0.009);
    }
  } else if (a.bag === 'satchel') {
    p.box([0.07, 0.17, 0.22], a.extraColor, [0.235 * w, 0.02, 0.02]);
    p.box([0.076, 0.09, 0.23], shade(a.extraColor, 0.8), [0.236 * w, 0.065, 0.02]);
    p.box([0.02, 0.03, 0.03], METAL, [0.275 * w, 0.02, 0.02]);
    // One strap from the left shoulder to the right hip, in front and behind.
    for (const side of [-1, 1] as const) {
      const strap = shade(a.extraColor, 0.7);
      addStrap(p, strap, body, [0.18 * w, 0.11], [-0.135 * w, 0.535], 0.035, side, 0.01);
    }
  }
}

const R = RIG.HEAD_RADIUS;

/** Head, ears, nose, hair, hat and eyewear. Origin: the middle of the head. The face is a texture. */
function buildHead(a: Appearance, headwear: Headwear | null): BufferGeometry {
  const p = new PartBuilder();
  p.add(new SphereGeometry(R, 20, 14), a.skin, [0, 0, 0]);
  for (const side of [-1, 1]) p.ball(0.035, shade(a.skin, 0.92), [side * R, -0.01, 0.01]);
  p.ball(0.022, shade(a.skin, 0.9), [0, -0.025, -R - 0.004], [1, 0.9, 1]);
  buildHair(p, a, headwear !== null);
  if (headwear !== 'helmet') buildHat(p, a);
  buildEyewear(p, a, headwear === 'helmet');
  return p.build();
}

/**
 * Hair is a tilted dome (so the face stays free) plus what makes each style.
 * `covered`: under a hat or helmet only the parts that would still show stay;
 * a mohawk sticking out of a steel helmet would look like a bug.
 */
function buildHair(p: PartBuilder, a: Appearance, covered: boolean): void {
  if (a.hair === 'bald') return;
  const color = a.hairColor;
  const dome = (radius: number, angle: number, tilt: number) =>
    p.add(new SphereGeometry(radius, 20, 10, 0, Math.PI * 2, 0, angle), color, undefined, [
      tilt,
      0,
      0,
    ]);
  if (a.hair !== 'mohawk') dome(R + 0.013, 1.52, 0.62);

  switch (a.hair) {
    case 'short':
      if (!covered) p.ball(0.07, color, [0.05, 0.16, -0.11], [1.5, 0.55, 0.8]);
      break;
    case 'spiky':
      if (covered) break;
      for (const [x, z, lean] of [
        [0, -0.1, -0.7],
        [0.09, -0.05, -0.3],
        [-0.09, -0.05, -0.3],
        [0.05, 0.05, 0.25],
        [-0.05, 0.05, 0.25],
        [0, 0.12, 0.7],
      ] as const) {
        p.add(new ConeGeometry(0.055, 0.15, 7), color, [x, 0.2, z], [lean, 0, -x * 5]);
      }
      break;
    case 'long':
      // Falls down the back to the shoulders, with a strand on each side.
      p.add(new CapsuleGeometry(0.16, 0.14, 5, 14), color, [0, -0.1, 0.09], undefined, [1, 1, 0.6]);
      for (const side of [-1, 1]) {
        p.add(new CapsuleGeometry(0.04, 0.16, 4, 8), color, [side * 0.19, -0.1, -0.01]);
      }
      break;
    case 'ponytail':
      p.ball(0.04, shade(color, 0.6), [0, 0.09, 0.21]);
      p.add(new CapsuleGeometry(0.055, 0.2, 4, 10), color, [0, -0.05, 0.27], [-0.3, 0, 0]);
      break;
    case 'bun':
      if (covered) break;
      p.ball(0.085, color, [0, 0.21, 0.09]);
      p.ring(0.05, 0.014, shade(color, 0.6), [0, 0.155, 0.075]);
      break;
    case 'mohawk':
      if (covered) break;
      for (let i = 0; i < 7; i++) {
        // A row of plates from the forehead to the neck, along the head's curve.
        const angle = -0.75 + i * 0.36;
        p.box(
          [0.045, 0.13, 0.085],
          color,
          [0, Math.cos(angle) * (R + 0.03), Math.sin(angle) * (R + 0.03)],
          [angle, 0, 0],
        );
      }
      break;
    case 'curly':
      for (let i = 0; i < 16; i++) {
        // Spread evenly with the golden angle (like sunflower seeds), then
        // skip the ones that would hang in front of the face.
        const angle = i * 2.39996;
        const down = 0.15 + (i / 16) * 1.5;
        const x = Math.sin(down) * Math.cos(angle);
        const z = Math.sin(down) * Math.sin(angle);
        const y = Math.cos(down);
        if (z < -0.25 && y < 0.72) continue;
        if (covered && y > 0.4) continue;
        p.ball(0.068, color, [x * (R + 0.01), y * (R + 0.01), z * (R + 0.01) + 0.015]);
      }
      break;
    default:
      break;
  }
}

function buildHat(p: PartBuilder, a: Appearance): void {
  const color = a.hatColor;
  const dark = shade(color, 0.75);
  switch (a.hat) {
    case 'cap':
      p.add(
        new SphereGeometry(R + 0.026, 20, 10, 0, Math.PI * 2, 0, 1.3),
        color,
        [0, 0.01, 0],
        [0.22, 0, 0],
      );
      // The brim: a flat disc pushed forward, half of it hidden inside the head.
      p.add(
        new CylinderGeometry(0.155, 0.155, 0.018, 20),
        dark,
        [0, 0.108, -0.19],
        [-0.12, 0, 0],
        [1, 1, 0.95],
      );
      p.ball(0.018, dark, [0, 0.232, 0.05]);
      break;
    case 'beanie':
      p.add(
        new SphereGeometry(R + 0.03, 20, 10, 0, Math.PI * 2, 0, 1.36),
        color,
        [0, 0.02, 0],
        [0.25, 0, 0],
        [1, 1.12, 1],
      );
      p.add(
        new TorusGeometry(R + 0.012, 0.03, 8, 22).rotateX(Math.PI / 2),
        dark,
        [0, 0.085, 0.02],
        [0.25, 0, 0],
      );
      p.ball(0.055, WHITE, [0, 0.29, 0.07]);
      break;
    case 'doppi': {
      // The Central Asian skullcap: low, slightly tapered, white embroidery.
      p.add(new CylinderGeometry(0.15, 0.185, 0.12, 20), color, [0, 0.155, 0.02]);
      p.add(new ConeGeometry(0.15, 0.03, 4), dark, [0, 0.229, 0.02], [0, Math.PI / 4, 0]);
      p.ring(0.183, 0.012, WHITE, [0, 0.105, 0.02]);
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2;
        p.add(
          new SphereGeometry(0.022, 6, 4),
          WHITE,
          [Math.sin(angle) * 0.168, 0.158, Math.cos(angle) * 0.168 + 0.02],
          [0, angle, 0],
          [0.8, 1.5, 0.35],
        );
      }
      break;
    }
    case 'headphones':
      p.add(new TorusGeometry(R + 0.045, 0.02, 8, 20, Math.PI), DARK, [0, 0, 0.01]);
      for (const side of [-1, 1]) {
        p.add(
          new CylinderGeometry(0.075, 0.075, 0.05, 16),
          color,
          [side * (R + 0.03), 0, 0.01],
          [0, 0, Math.PI / 2],
        );
        p.add(
          new CylinderGeometry(0.045, 0.045, 0.06, 12),
          DARK,
          [side * (R + 0.035), 0, 0.01],
          [0, 0, Math.PI / 2],
        );
      }
      break;
    default:
      break;
  }
}

function buildEyewear(p: PartBuilder, a: Appearance, helmet: boolean): void {
  const color = a.extraColor;
  // Height of the eyes in the face texture (characterFace.ts).
  const eyeY = 0.022;
  if (a.eyewear === 'glasses' || a.eyewear === 'shades') {
    const frame = a.eyewear === 'glasses' ? color : DARK;
    for (const side of [-1, 1]) {
      const x = side * 0.072;
      if (a.eyewear === 'glasses') {
        p.add(
          new TorusGeometry(0.052, 0.009, 6, 20),
          frame,
          [x, eyeY, -R - 0.006],
          [0, side * -0.3, 0],
        );
      } else {
        p.box([0.115, 0.07, 0.018], frame, [x, eyeY, -R + 0.002], [0, side * -0.32, 0]);
        p.box([0.05, 0.012, 0.02], color, [x, eyeY + 0.02, -R], [0, side * -0.32, 0]);
      }
      // The arm that goes back to the ear.
      p.box([0.01, 0.014, 0.17], frame, [side * 0.178, eyeY + 0.008, -0.085], [0, side * 0.36, 0]);
    }
    p.box([0.045, 0.01, 0.012], frame, [0, eyeY + 0.006, -R - 0.014]);
  } else if (a.eyewear === 'vr' && !helmet) {
    p.box([0.29, 0.135, 0.11], DARK, [0, eyeY + 0.005, -0.2]);
    p.box([0.25, 0.1, 0.02], color, [0, eyeY + 0.005, -0.257]);
    p.box([0.17, 0.018, 0.024], WHITE, [0, eyeY + 0.03, -0.259]);
    p.add(
      new TorusGeometry(R + 0.012, 0.018, 6, 22).rotateX(Math.PI / 2),
      DARK,
      [0, eyeY + 0.01, 0],
      undefined,
      [1, 1.6, 1],
    );
  }
}

/** Shoulder to elbow. Origin: the shoulder. */
function buildUpperArm(a: Appearance, b: Build): BufferGeometry {
  const p = new PartBuilder();
  const r = 0.055 * b.limb;
  if (a.shirt === 'hoodie' || a.shirt === 'jacket') {
    p.ball(r * 1.35, a.shirtColor, [0, -0.01, 0]);
    p.limb(r * 1.18, -0.03, RIG.UPPER_ARM + 0.04, a.shirtColor);
  } else {
    // Short sleeve: a wider piece over the top half of a bare arm.
    p.limb(r, 0, RIG.UPPER_ARM + 0.04, a.skin);
    p.ball(r * 1.35, a.shirtColor, [0, -0.01, 0]);
    p.add(new CylinderGeometry(r * 1.28, r * 1.42, 0.13, 12), a.shirtColor, [0, -0.07, 0]);
    p.ring(r * 1.34, 0.008, shade(a.shirtColor, 0.75), [0, -0.132, 0]);
  }
  return p.build();
}

/** Elbow to hand. Origin: the elbow. */
function buildForearm(a: Appearance, b: Build): BufferGeometry {
  const p = new PartBuilder();
  const r = 0.05 * b.limb;
  if (a.shirt === 'hoodie' || a.shirt === 'jacket') {
    p.limb(r * 1.18, -0.04, RIG.FOREARM - 0.02, a.shirtColor);
    p.ring(r * 1.05, 0.014, shade(a.shirtColor, 0.75), [0, -RIG.FOREARM + 0.055, 0]);
  } else {
    p.limb(r, -0.04, RIG.FOREARM, a.skin);
  }
  p.ball(0.058 * Math.sqrt(b.limb), a.skin, [0, -RIG.FOREARM, 0], [0.9, 1.1, 1]);
  return p.build();
}

/** Hip to knee. Origin: the hip. `side`: -1 left, 1 right (pockets are on the outside). */
function buildThigh(a: Appearance, b: Build, side: -1 | 1): BufferGeometry {
  const p = new PartBuilder();
  const r = 0.082 * b.limb;
  if (a.pants === 'shorts') {
    p.limb(r * 0.84, 0.05, RIG.THIGH + 0.05, a.skin);
    p.add(new CylinderGeometry(r * 1.08, r * 1.3, 0.3, 12), a.pantsColor, [0, -0.13, 0]);
    p.ring(r * 1.24, 0.01, shade(a.pantsColor, 0.75), [0, -0.275, 0]);
  } else {
    p.limb(r * 1.08, -0.05, RIG.THIGH + 0.06, a.pantsColor);
    if (a.pants === 'cargo') {
      p.box([0.035, 0.13, 0.12], shade(a.pantsColor, 0.85), [side * r * 1.12, -0.24, 0]);
      p.box([0.042, 0.035, 0.126], shade(a.pantsColor, 0.68), [side * r * 1.12, -0.19, 0]);
    }
  }
  return p.build();
}

/** Knee to the sole of the shoe. Origin: the knee. */
function buildShin(a: Appearance, b: Build): BufferGeometry {
  const p = new PartBuilder();
  const r = 0.07 * b.limb;
  const sole = -RIG.SHIN;
  const bare = a.pants === 'shorts';
  p.limb(bare ? r * 0.88 : r * 1.12, -0.05, RIG.SHIN - 0.05, bare ? a.skin : a.pantsColor);
  if (a.pants === 'cargo') {
    p.ring(r * 1.05, 0.016, shade(a.pantsColor, 0.68), [0, sole + 0.12, 0]);
  }
  const wide = 0.13 * Math.sqrt(b.limb);
  switch (a.shoes) {
    case 'sneakers':
      p.box([wide, 0.03, 0.27], WHITE, [0, sole + 0.015, -0.04]);
      p.ball(0.075, a.shoesColor, [0, sole + 0.05, -0.095], [0.84, 0.72, 1.05]);
      p.box([wide * 0.92, 0.075, 0.17], a.shoesColor, [0, sole + 0.065, 0]);
      p.box([wide * 0.5, 0.012, 0.07], WHITE, [0, sole + 0.103, -0.07], [0.25, 0, 0]);
      break;
    case 'boots':
      p.box([wide * 1.08, 0.04, 0.28], DARK, [0, sole + 0.02, -0.04]);
      p.ball(0.082, a.shoesColor, [0, sole + 0.065, -0.1], [0.85, 0.82, 1]);
      p.add(new CylinderGeometry(r * 1.22, r * 1.15, 0.17, 12), a.shoesColor, [
        0,
        sole + 0.125,
        0.005,
      ]);
      p.ring(r * 1.2, 0.012, shade(a.shoesColor, 0.7), [0, sole + 0.205, 0.005]);
      break;
    case 'sandals':
      p.box([wide, 0.025, 0.26], shade(a.shoesColor, 0.7), [0, sole + 0.0125, -0.04]);
      p.ball(0.062, a.skin, [0, sole + 0.045, -0.085], [0.88, 0.6, 1.25]);
      p.ball(0.055, a.skin, [0, sole + 0.05, 0.02], [0.9, 0.8, 1]);
      p.box([wide * 1.02, 0.045, 0.035], a.shoesColor, [0, sole + 0.05, -0.085]);
      p.box([wide * 0.98, 0.04, 0.03], a.shoesColor, [0, sole + 0.07, 0]);
      break;
  }
  return p.build();
}

export interface GeometryOptions {
  /** Gear or hat on the head: hair and hat are adapted to it. */
  helmet?: boolean;
  /** A hover pack or battery pack is on the back: the bag comes off. */
  hideBag?: boolean;
}

/** Builds every body part of one character. The caller disposes them (disposeCharacterGeometry). */
export function buildCharacterGeometry(
  appearance: Appearance,
  options: GeometryOptions = {},
): CharacterGeometry {
  const b = BUILD[appearance.body];
  const a = options.hideBag ? { ...appearance, bag: 'none' as const } : appearance;
  const wearsHat = a.hat !== 'none' && a.hat !== 'headphones';
  const headwear: Headwear | null = options.helmet ? 'helmet' : wearsHat ? 'hat' : null;
  return {
    torso: buildTorso(a, b),
    head: buildHead(a, headwear),
    upperArmL: buildUpperArm(a, b),
    upperArmR: buildUpperArm(a, b),
    forearmL: buildForearm(a, b),
    forearmR: buildForearm(a, b),
    thighL: buildThigh(a, b, -1),
    thighR: buildThigh(a, b, 1),
    shinL: buildShin(a, b),
    shinR: buildShin(a, b),
    shoulderX: 0.21 * b.torso + 0.055 * b.limb,
    hipX: RIG.HIP_X * b.torso,
    chestDepth: 0.2 * 0.8 * b.depth,
    shinRadius: 0.07 * 1.12 * b.limb,
  };
}

/** The keys of CharacterGeometry that are geometries (the rest are measurements). */
export const BODY_PARTS = [
  'torso',
  'head',
  'upperArmL',
  'upperArmR',
  'forearmL',
  'forearmR',
  'thighL',
  'thighR',
  'shinL',
  'shinR',
] as const;
export type BodyPart = (typeof BODY_PARTS)[number];

export function disposeCharacterGeometry(geometry: CharacterGeometry): void {
  for (const part of BODY_PARTS) geometry[part].dispose();
}
