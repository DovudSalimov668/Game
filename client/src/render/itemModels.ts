import type { ItemModel } from '@overclock/shared';
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  Matrix4,
  OctahedronGeometry,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Procedural item models (Section 6.5 and 7.3): every item is a handful of
 * boxes, cylinders and spheres glued together into ONE geometry, with the
 * colors stored per vertex. No model files to download, and every copy of the
 * same item can be drawn in a single draw call (an InstancedMesh).
 *
 * Each model stands on y = 0 and is roughly 0.3 m across, so it fits on a
 * shelf. `model.size` scales it (a subwoofer is bigger than a speaker).
 */

type Piece = BufferGeometry;

interface Builder {
  readonly color: string;
  readonly accent: string;
  box(
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    color: string,
    rot?: Rot,
  ): void;
  cyl(
    rTop: number,
    rBottom: number,
    h: number,
    x: number,
    y: number,
    z: number,
    color: string,
    rot?: Rot,
    segments?: number,
  ): void;
  torus(r: number, tube: number, x: number, y: number, z: number, color: string, rot?: Rot): void;
  sphere(
    r: number,
    x: number,
    y: number,
    z: number,
    color: string,
    scale?: [number, number, number],
  ): void;
  cone(
    r: number,
    h: number,
    x: number,
    y: number,
    z: number,
    color: string,
    rot?: Rot,
    segments?: number,
  ): void;
  octa(
    r: number,
    x: number,
    y: number,
    z: number,
    color: string,
    scale?: [number, number, number],
  ): void;
}

/** Rotation in radians around x, y, z. */
type Rot = [number, number, number];

const HALF_PI = Math.PI / 2;
const DARK = '#16181d';
const METAL = '#c0c6cc';
const WHITE = '#f2f2f2';

const SHAPES: Record<string, (b: Builder) => void> = {
  // ---------------------------------------------------------- compute ---
  chip(b) {
    b.box(0.26, 0.04, 0.26, 0, 0.02, 0, b.color);
    b.box(0.16, 0.025, 0.16, 0, 0.052, 0, b.accent);
    for (const x of [-0.11, 0.11]) b.box(0.02, 0.012, 0.22, x, 0.046, 0, METAL);
  },
  gpu(b) {
    b.box(0.42, 0.1, 0.18, 0, 0.05, 0, b.color);
    for (const x of [-0.1, 0.1]) {
      b.cyl(0.07, 0.07, 0.012, x, 0.104, 0, DARK, undefined, 16);
      b.cyl(0.025, 0.025, 0.016, x, 0.108, 0, b.accent);
    }
    b.box(0.012, 0.13, 0.18, 0.215, 0.065, 0, METAL);
    b.box(0.4, 0.012, 0.18, 0, 0.004, 0, '#1d5e3a');
    b.box(0.3, 0.01, 0.01, 0, 0.1, 0.085, b.accent);
  },
  stick(b) {
    b.box(0.34, 0.08, 0.016, 0, 0.05, 0, b.color);
    for (const x of [-0.12, -0.04, 0.04, 0.12]) b.box(0.05, 0.04, 0.024, x, 0.055, 0, DARK);
    b.box(0.3, 0.012, 0.018, 0, 0.012, 0, b.accent);
  },
  board(b) {
    b.box(0.32, 0.02, 0.26, 0, 0.01, 0, b.color);
    b.box(0.08, 0.035, 0.08, -0.04, 0.035, -0.02, b.accent);
    b.box(0.06, 0.03, 0.12, 0.09, 0.03, 0.04, DARK);
    b.box(0.18, 0.025, 0.02, 0, 0.03, 0.105, DARK);
    for (const x of [-0.12, -0.09, -0.06]) b.cyl(0.012, 0.012, 0.04, x, 0.04, 0.07, b.accent);
  },
  drive(b) {
    b.box(0.22, 0.05, 0.16, 0, 0.025, 0, b.color);
    b.box(0.14, 0.006, 0.1, 0, 0.052, 0, b.accent);
    b.box(0.02, 0.02, 0.1, 0.112, 0.015, 0, DARK);
  },
  // ------------------------------------------------------------ power ---
  box(b) {
    b.box(0.3, 0.18, 0.24, 0, 0.09, 0, b.color);
    b.box(0.305, 0.03, 0.245, 0, 0.13, 0, b.accent);
    b.cyl(0.07, 0.07, 0.008, 0, 0.183, 0, DARK, undefined, 16);
    b.box(0.06, 0.04, 0.01, -0.08, 0.06, -0.122, DARK);
  },
  cell(b) {
    b.cyl(0.06, 0.06, 0.22, 0, 0.11, 0, b.color, undefined, 16);
    b.cyl(0.035, 0.035, 0.02, 0, 0.23, 0, b.accent);
    b.cyl(0.061, 0.061, 0.035, 0, 0.02, 0, b.accent, undefined, 16);
  },
  capacitor(b) {
    for (const x of [-0.02, 0.02]) b.box(0.008, 0.04, 0.008, x, 0.02, 0, METAL);
    b.cyl(0.05, 0.05, 0.14, 0, 0.11, 0, b.color, undefined, 16);
    b.cyl(0.051, 0.051, 0.012, 0, 0.18, 0, b.accent, undefined, 16);
    b.box(0.012, 0.13, 0.03, 0.048, 0.11, 0, b.accent);
  },
  transformer(b) {
    b.box(0.24, 0.2, 0.12, 0, 0.1, 0, b.color);
    for (const x of [-0.07, 0.07]) b.box(0.09, 0.16, 0.17, x, 0.1, 0, b.accent);
    b.box(0.3, 0.02, 0.16, 0, 0.01, 0, DARK);
  },
  // ------------------------------------------------------- flat things ---
  sheet(b) {
    b.box(0.34, 0.025, 0.26, 0, 0.0125, 0, b.color);
    b.box(0.34, 0.03, 0.02, 0, 0.015, -0.12, b.accent);
    b.box(0.34, 0.03, 0.02, 0, 0.015, 0.12, b.accent);
    b.box(0.3, 0.004, 0.005, 0, 0.027, 0, b.accent);
  },
  panel(b) {
    for (const x of [-0.2, 0.2]) b.box(0.03, 0.06, 0.28, x, 0.03, 0, METAL);
    b.box(0.5, 0.025, 0.34, 0, 0.07, 0, b.color);
    for (const x of [-0.125, 0, 0.125]) b.box(0.006, 0.004, 0.32, x, 0.084, 0, b.accent);
    for (const z of [-0.06, 0.06]) b.box(0.48, 0.004, 0.006, 0, 0.084, z, b.accent);
    b.box(0.52, 0.03, 0.015, 0, 0.072, 0.17, METAL);
    b.box(0.52, 0.03, 0.015, 0, 0.072, -0.17, METAL);
  },
  // ---------------------------------------------------------- thermal ---
  fan(b) {
    const y = 0.13;
    b.box(0.26, 0.26, 0.06, 0, y, 0, b.color);
    b.cyl(0.11, 0.11, 0.062, 0, y, 0, DARK, [HALF_PI, 0, 0], 20);
    b.cyl(0.04, 0.04, 0.07, 0, y, 0, b.accent, [HALF_PI, 0, 0]);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      b.box(0.08, 0.03, 0.01, Math.cos(a) * 0.065, y + Math.sin(a) * 0.065, 0.02, b.accent, [
        0,
        0,
        a,
      ]);
    }
  },
  heatsink(b) {
    b.box(0.24, 0.03, 0.2, 0, 0.015, 0, b.accent);
    for (let i = 0; i < 8; i++) b.box(0.012, 0.16, 0.2, -0.105 + i * 0.03, 0.11, 0, b.color);
  },
  tube(b) {
    b.cyl(0.032, 0.03, 0.18, 0, 0.032, 0, b.color, [0, 0, HALF_PI], 14);
    b.cyl(0.018, 0.018, 0.04, 0.11, 0.032, 0, b.accent, [0, 0, HALF_PI]);
    b.box(0.012, 0.012, 0.07, -0.09, 0.032, 0, b.accent);
  },
  cooler(b) {
    b.box(0.32, 0.05, 0.13, 0, 0.025, -0.06, b.color);
    for (let i = 0; i < 6; i++) b.box(0.008, 0.052, 0.13, -0.13 + i * 0.052, 0.027, -0.06, DARK);
    b.cyl(0.06, 0.06, 0.05, 0.05, 0.025, 0.12, b.accent, undefined, 18);
    for (const x of [-0.04, 0.0]) b.cyl(0.012, 0.012, 0.13, x, 0.03, 0.06, DARK, [HALF_PI, 0, 0]);
  },
  compressor(b) {
    b.box(0.3, 0.02, 0.3, 0, 0.01, 0, b.accent);
    b.cyl(0.13, 0.13, 0.24, 0, 0.14, 0, b.color, undefined, 18);
    b.sphere(0.13, 0, 0.26, 0, b.color, [1, 0.45, 1]);
    b.cyl(0.02, 0.02, 0.12, 0.13, 0.2, 0, METAL, [0, 0, HALF_PI]);
  },
  // -------------------------------------------------- electromagnetic ---
  magnet(b) {
    b.cyl(0.1, 0.1, 0.05, 0, 0.025, 0, b.color, undefined, 20);
    b.cyl(0.04, 0.04, 0.052, 0, 0.026, 0, b.accent, undefined, 16);
    b.torus(0.1, 0.008, 0, 0.05, 0, b.accent, [HALF_PI, 0, 0]);
  },
  coil(b) {
    b.cyl(0.05, 0.05, 0.08, 0, 0.04, 0, b.accent, undefined, 14);
    for (const y of [0.02, 0.04, 0.06]) b.torus(0.075, 0.022, 0, y, 0, b.color, [HALF_PI, 0, 0]);
  },
  motor(b) {
    b.box(0.16, 0.02, 0.14, 0, 0.01, 0, DARK);
    b.cyl(0.1, 0.1, 0.2, 0, 0.115, 0, b.color, [0, 0, HALF_PI], 18);
    for (const x of [-0.105, 0.105])
      b.cyl(0.102, 0.102, 0.02, x, 0.115, 0, b.accent, [0, 0, HALF_PI], 18);
    b.cyl(0.015, 0.015, 0.08, 0.15, 0.115, 0, METAL, [0, 0, HALF_PI]);
  },
  servo(b) {
    b.box(0.2, 0.12, 0.1, 0, 0.06, 0, b.color);
    b.box(0.26, 0.012, 0.1, 0, 0.09, 0, b.color);
    b.cyl(0.025, 0.025, 0.03, 0.05, 0.135, 0, WHITE);
    b.box(0.13, 0.012, 0.025, 0.05, 0.152, 0, b.accent);
  },
  // ------------------------------------------------------ optic/signal ---
  laser(b) {
    b.box(0.12, 0.02, 0.06, 0, 0.01, 0, DARK);
    b.cyl(0.035, 0.035, 0.16, 0, 0.055, 0, b.color, [0, 0, HALF_PI], 14);
    b.cyl(0.026, 0.02, 0.025, 0.092, 0.055, 0, b.accent, [0, 0, HALF_PI], 14);
  },
  ledstrip(b) {
    b.cyl(0.11, 0.11, 0.03, 0, 0.015, 0, b.color, undefined, 22);
    b.cyl(0.04, 0.04, 0.034, 0, 0.017, 0, '#d0d4da', undefined, 14);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      b.box(0.02, 0.008, 0.02, Math.cos(a) * 0.085, 0.034, Math.sin(a) * 0.085, b.accent);
    }
  },
  lens(b) {
    b.box(0.08, 0.04, 0.08, 0, 0.02, 0, DARK);
    b.torus(0.1, 0.016, 0, 0.15, 0, b.accent);
    b.sphere(0.096, 0, 0.15, 0, b.color, [1, 1, 0.25]);
  },
  antenna(b) {
    b.box(0.1, 0.03, 0.1, 0, 0.015, 0, b.color);
    b.cyl(0.008, 0.01, 0.3, 0, 0.18, 0, b.accent);
    b.sphere(0.016, 0, 0.335, 0, b.color);
  },
  camera(b) {
    b.box(0.14, 0.08, 0.1, 0, 0.04, 0, b.color);
    b.cyl(0.036, 0.036, 0.05, 0, 0.04, -0.07, b.accent, [HALF_PI, 0, 0], 16);
    b.cyl(0.022, 0.022, 0.052, 0, 0.04, -0.072, DARK, [HALF_PI, 0, 0], 12);
    b.box(0.025, 0.015, 0.01, 0.045, 0.065, -0.052, WHITE);
  },
  gamepad(b) {
    b.box(0.22, 0.045, 0.1, 0, 0.03, 0, b.color);
    for (const x of [-0.1, 0.1]) b.cyl(0.05, 0.045, 0.045, x, 0.03, 0.035, b.color, undefined, 14);
    b.cyl(0.018, 0.018, 0.03, -0.06, 0.06, -0.01, DARK);
    for (const [x, z] of [
      [0.06, -0.025],
      [0.085, 0],
      [0.06, 0.025],
      [0.035, 0],
    ] as const) {
      b.cyl(0.011, 0.011, 0.012, x, 0.055, z, b.accent);
    }
  },
  iron(b) {
    b.box(0.14, 0.02, 0.08, 0.02, 0.01, 0, DARK);
    b.cyl(0.025, 0.025, 0.18, -0.03, 0.05, 0, b.color, [0, 0, HALF_PI], 12);
    b.cyl(0.009, 0.009, 0.1, 0.11, 0.05, 0, METAL, [0, 0, HALF_PI]);
    b.cone(0.009, 0.04, 0.18, 0.05, 0, b.accent, [0, 0, -HALF_PI]);
  },
  // ----------------------------------------------------------- audio ---
  speaker(b) {
    b.box(0.22, 0.3, 0.2, 0, 0.15, 0, b.color);
    b.cyl(0.075, 0.075, 0.02, 0, 0.11, -0.1, b.accent, [HALF_PI, 0, 0], 20);
    b.cyl(0.03, 0.03, 0.025, 0, 0.11, -0.104, DARK, [HALF_PI, 0, 0]);
    b.cyl(0.03, 0.03, 0.02, 0, 0.24, -0.1, b.accent, [HALF_PI, 0, 0], 14);
  },
  // ------------------------------------------------------ structural ---
  propeller(b) {
    b.cyl(0.03, 0.03, 0.03, 0, 0.015, 0, b.accent);
    b.box(0.38, 0.008, 0.05, 0, 0.026, 0, b.color, [0.25, 0, 0]);
  },
  frame(b) {
    b.box(0.36, 0.03, 0.03, 0, 0.015, -0.13, b.color);
    b.box(0.36, 0.03, 0.03, 0, 0.015, 0.13, b.color);
    b.box(0.03, 0.03, 0.26, -0.165, 0.015, 0, b.color);
    b.box(0.03, 0.03, 0.26, 0.165, 0.015, 0, b.color);
    b.box(0.4, 0.02, 0.02, 0, 0.035, 0, b.accent, [0, 0.62, 0]);
  },
  // ----------------------------------------------------------- special ---
  cable(b) {
    b.torus(0.1, 0.013, 0, 0.013, 0, b.color, [HALF_PI, 0, 0]);
    b.torus(0.075, 0.013, 0, 0.04, 0, b.color, [HALF_PI, 0, 0]);
    b.box(0.05, 0.03, 0.03, 0.12, 0.02, 0.03, b.accent);
    b.box(0.05, 0.03, 0.03, -0.11, 0.045, -0.04, b.accent);
  },
  usb(b) {
    b.box(0.1, 0.022, 0.036, 0, 0.011, 0, b.color);
    b.box(0.036, 0.014, 0.026, 0.066, 0.011, 0, METAL);
    b.box(0.012, 0.006, 0.012, -0.03, 0.024, 0, b.accent);
  },
  keycard(b) {
    b.box(0.16, 0.012, 0.1, 0, 0.006, 0, b.color);
    b.box(0.16, 0.014, 0.022, 0, 0.007, -0.03, b.accent);
    b.box(0.03, 0.015, 0.025, -0.045, 0.0075, 0.02, '#d9b44a');
  },
  // -------------------------------------------------------------- food ---
  carton(b) {
    b.box(0.12, 0.18, 0.12, 0, 0.09, 0, b.color);
    b.box(0.122, 0.06, 0.122, 0, 0.11, 0, b.accent);
    b.cyl(0.085, 0.085, 0.12, 0, 0.205, 0, b.accent, [HALF_PI, 0, HALF_PI], 3);
    b.cyl(0.006, 0.006, 0.12, 0.03, 0.25, 0, '#ff4d6d', [0, 0, 0.3]);
  },
  bar(b) {
    b.box(0.22, 0.04, 0.07, 0, 0.02, 0, b.color);
    b.box(0.07, 0.042, 0.072, 0.02, 0.02, 0, b.accent);
    for (const x of [-0.11, 0.11]) b.box(0.012, 0.03, 0.06, x, 0.02, 0, METAL);
  },
  bread(b) {
    // Non: round bread with a thick rim and a stamped, flatter middle.
    b.cyl(0.14, 0.14, 0.04, 0, 0.02, 0, b.accent, undefined, 24);
    b.torus(0.115, 0.03, 0, 0.045, 0, b.color, [HALF_PI, 0, 0]);
    b.cyl(0.085, 0.085, 0.02, 0, 0.045, 0, b.accent, undefined, 20);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      b.cyl(0.01, 0.01, 0.006, Math.cos(a) * 0.045, 0.057, Math.sin(a) * 0.045, b.color);
    }
    b.cyl(0.012, 0.012, 0.006, 0, 0.057, 0, b.color);
  },
  samsa(b) {
    // Golden triangle with sesame seeds.
    b.cyl(0.13, 0.12, 0.08, 0, 0.04, 0, b.color, [0, HALF_PI / 3, 0], 3);
    for (const [x, z] of [
      [0, 0],
      [0.03, 0.02],
      [-0.025, 0.03],
      [0.01, -0.04],
      [-0.035, -0.01],
    ] as const) {
      b.box(0.012, 0.006, 0.006, x, 0.083, z, b.accent);
    }
  },
  bowl(b) {
    b.cyl(0.14, 0.08, 0.08, 0, 0.04, 0, WHITE, undefined, 22);
    b.torus(0.125, 0.008, 0, 0.065, 0, '#2f6bd6', [HALF_PI, 0, 0]);
    b.sphere(0.12, 0, 0.08, 0, b.color, [1, 0.45, 1]);
    for (const [x, z] of [
      [0.03, 0.02],
      [-0.04, 0.01],
      [0.0, -0.05],
    ] as const) {
      b.box(0.03, 0.02, 0.02, x, 0.125, z, b.accent);
    }
  },
  skewer(b) {
    b.cyl(0.006, 0.006, 0.38, 0, 0.04, 0, b.accent, [0, 0, HALF_PI]);
    for (const x of [-0.11, -0.04, 0.03, 0.1])
      b.box(0.055, 0.055, 0.055, x, 0.04, 0, b.color, [0.4, 0, 0]);
    for (const x of [-0.075, -0.005, 0.065]) {
      b.cyl(0.03, 0.03, 0.012, x, 0.04, 0, '#f2eee0', [0, 0, HALF_PI], 12);
    }
  },
  jar(b) {
    b.cyl(0.07, 0.07, 0.17, 0, 0.085, 0, b.color, undefined, 18);
    b.cyl(0.073, 0.073, 0.03, 0, 0.18, 0, METAL, undefined, 18);
    for (const [x, y, z] of [
      [0.03, 0.06, -0.05],
      [-0.035, 0.11, -0.045],
      [0.0, 0.035, -0.06],
    ] as const) {
      b.sphere(0.022, x, y, z, b.accent);
    }
  },
  teacup(b) {
    // Piala: a small handle-less tea bowl.
    b.cyl(0.075, 0.045, 0.065, 0, 0.0325, 0, b.color, undefined, 20);
    b.torus(0.068, 0.006, 0, 0.045, 0, '#2f6bd6', [HALF_PI, 0, 0]);
    b.cyl(0.066, 0.066, 0.006, 0, 0.058, 0, b.accent, undefined, 20);
  },
  bottle(b) {
    b.cyl(0.05, 0.05, 0.18, 0, 0.09, 0, b.color, undefined, 16);
    b.cyl(0.051, 0.051, 0.07, 0, 0.09, 0, b.accent, undefined, 16);
    b.cyl(0.026, 0.04, 0.05, 0, 0.205, 0, b.color, undefined, 14);
    b.cyl(0.028, 0.028, 0.02, 0, 0.24, 0, b.accent, undefined, 14);
  },
  block(b) {
    b.box(0.16, 0.08, 0.12, 0, 0.04, 0, b.color);
    b.box(0.162, 0.012, 0.122, 0, 0.055, 0, b.accent);
    b.box(0.162, 0.01, 0.122, 0, 0.025, 0, b.accent);
  },
  crystal(b) {
    b.cyl(0.004, 0.004, 0.26, 0, 0.13, 0, b.accent);
    for (const [x, y, z, s] of [
      [0, 0.07, 0, 1],
      [0.035, 0.12, 0.01, 0.8],
      [-0.03, 0.16, -0.01, 0.75],
      [0.01, 0.2, 0.02, 0.6],
    ] as const) {
      b.octa(0.045 * s, x, y, z, b.color, [1, 1.5, 1]);
    }
  },

  // ================================================= Phase 4: fused items ===
  // Weapons lie on their side along X (that's how they rest on the floor);
  // armor and gadgets stand up. All stay under ~0.6 m so they fit the shelf test.

  // ------------------------------------------------------------- ranged ---
  rifle(b) {
    b.box(0.5, 0.07, 0.06, 0, 0.06, 0, b.color);
    b.cyl(0.025, 0.025, 0.22, 0.34, 0.07, 0, METAL, [0, 0, HALF_PI]);
    b.box(0.14, 0.1, 0.05, -0.28, 0.05, 0, DARK);
    b.box(0.06, 0.08, 0.04, -0.05, 0.0 + 0.04, 0, DARK, [0, 0, 0.3]);
    b.box(0.3, 0.015, 0.065, 0.05, 0.1, 0, b.accent);
    b.cyl(0.02, 0.02, 0.1, 0.06, 0.13, 0, DARK, [0, 0, HALF_PI]);
  },
  pistol(b) {
    b.box(0.2, 0.06, 0.045, 0.02, 0.1, 0, b.color);
    b.box(0.06, 0.1, 0.04, -0.05, 0.05, 0, DARK, [0, 0, -0.25]);
    b.cyl(0.018, 0.018, 0.06, 0.14, 0.1, 0, b.accent, [0, 0, HALF_PI]);
    b.box(0.15, 0.012, 0.05, 0.02, 0.132, 0, b.accent);
  },
  railgun(b) {
    for (const z of [-0.035, 0.035]) b.box(0.6, 0.02, 0.02, 0.05, 0.09, z, '#b87333');
    b.box(0.32, 0.09, 0.08, -0.12, 0.05, 0, b.color);
    for (const x of [0.05, 0.17, 0.29]) b.torus(0.045, 0.01, x, 0.09, 0, b.accent, [0, HALF_PI, 0]);
    b.box(0.08, 0.06, 0.06, -0.31, 0.04, 0, DARK);
  },
  whip(b) {
    b.cyl(0.022, 0.022, 0.16, -0.2, 0.03, 0, DARK, [0, 0, HALF_PI]);
    // Beads close enough to touch, so it reads as one flexible cord.
    for (let i = 0; i < 13; i++) {
      const at = i / 2.2;
      b.sphere(
        0.02,
        -0.11 + at * 0.063,
        0.027,
        Math.sin(at * 1.3) * 0.07,
        i % 2 ? b.accent : b.color,
      );
    }
    b.octa(0.03, 0.27, 0.03, Math.sin(7.8) * 0.08, b.accent);
  },
  launcher(b) {
    b.cyl(0.07, 0.07, 0.46, 0, 0.08, 0, b.color, [0, 0, HALF_PI], 14);
    b.cyl(0.075, 0.075, 0.04, 0.21, 0.08, 0, b.accent, [0, 0, HALF_PI], 14);
    b.box(0.06, 0.1, 0.04, -0.06, 0.06, 0.0, DARK);
    b.box(0.12, 0.04, 0.03, 0.0, 0.16, 0.0, b.accent);
  },
  shotgun(b) {
    for (const z of [-0.022, 0.022]) b.cyl(0.02, 0.02, 0.38, 0.12, 0.08, z, METAL, [0, 0, HALF_PI]);
    b.box(0.2, 0.08, 0.07, -0.12, 0.06, 0, b.color);
    for (const x of [-0.18, -0.12, -0.06]) b.cyl(0.018, 0.018, 0.06, x, 0.12, 0, b.accent);
    b.box(0.14, 0.06, 0.05, -0.28, 0.04, 0, DARK);
  },
  disk(b) {
    b.box(0.26, 0.06, 0.16, 0, 0.03, 0, b.color);
    b.cyl(0.075, 0.075, 0.008, 0.02, 0.066, 0, '#e8eaef', undefined, 24);
    b.cyl(0.075, 0.075, 0.004, 0.02, 0.07, 0, b.accent, undefined, 24);
    b.cyl(0.015, 0.015, 0.012, 0.02, 0.072, 0, DARK);
    b.box(0.05, 0.08, 0.04, -0.1, 0.07, 0, DARK);
  },
  minigun(b) {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      b.cyl(0.014, 0.014, 0.38, 0.12, 0.1 + Math.sin(a) * 0.04, Math.cos(a) * 0.04, METAL, [
        0,
        0,
        HALF_PI,
      ]);
    }
    b.cyl(0.07, 0.07, 0.12, -0.12, 0.1, 0, b.color, [0, 0, HALF_PI], 14);
    b.box(0.12, 0.08, 0.06, -0.25, 0.06, 0, DARK);
    b.torus(0.05, 0.01, 0.3, 0.1, 0, b.accent, [0, HALF_PI, 0]);
  },
  bow(b) {
    b.torus(0.22, 0.012, 0, 0.012, 0, b.color, [HALF_PI, 0, 0]);
    b.box(0.012, 0.01, 0.42, -0.0, 0.012, 0, b.accent);
    b.box(0.06, 0.03, 0.05, -0.21, 0.02, 0, DARK);
    for (const z of [-0.2, 0.2]) b.sphere(0.02, 0.06, 0.02, z, b.accent);
  },
  twincannon(b) {
    for (const z of [-0.06, 0.06]) {
      b.cyl(0.045, 0.045, 0.48, 0.05, 0.1, z, b.color, [0, 0, HALF_PI], 14);
      b.cyl(0.05, 0.05, 0.03, 0.28, 0.1, z, b.accent, [0, 0, HALF_PI], 14);
    }
    b.box(0.2, 0.12, 0.2, -0.18, 0.07, 0, DARK);
    b.box(0.3, 0.02, 0.12, 0.05, 0.16, 0, b.accent);
  },
  pointer(b) {
    b.cyl(0.018, 0.018, 0.22, 0, 0.02, 0, b.color, [0, 0, HALF_PI], 12);
    b.cyl(0.02, 0.02, 0.03, 0.1, 0.02, 0, b.accent, [0, 0, HALF_PI], 12);
    b.box(0.02, 0.006, 0.012, -0.03, 0.04, 0, '#ff3a3a');
    b.sphere(0.012, 0.125, 0.02, 0, '#ff3a3a');
  },
  // -------------------------------------------------------------- melee ---
  hammer(b) {
    b.cyl(0.018, 0.018, 0.4, -0.04, 0.03, 0, '#5a4630', [0, 0, HALF_PI]);
    b.box(0.1, 0.12, 0.16, 0.18, 0.06, 0, b.color);
    for (const z of [-0.06, -0.02, 0.02, 0.06]) b.box(0.12, 0.13, 0.01, 0.18, 0.065, z, METAL);
    b.box(0.03, 0.125, 0.165, 0.24, 0.0625, 0, b.accent);
  },
  mace(b) {
    b.cyl(0.018, 0.018, 0.3, -0.08, 0.04, 0, DARK, [0, 0, HALF_PI]);
    b.box(0.2, 0.05, 0.12, 0.14, 0.04, 0, b.color);
    for (let x = 0; x < 4; x++) {
      for (let z = 0; z < 3; z++)
        b.box(
          0.035,
          0.02,
          0.03,
          0.07 + x * 0.045,
          0.074,
          -0.04 + z * 0.04,
          z === 1 && x === 2 ? b.accent : '#2a2f3a',
        );
    }
  },
  cablewhip(b) {
    b.box(0.08, 0.03, 0.03, -0.2, 0.015, 0, DARK);
    b.torus(0.1, 0.012, -0.02, 0.012, 0, b.color, [HALF_PI, 0, 0]);
    b.torus(0.06, 0.012, 0.12, 0.012, 0.05, b.color, [HALF_PI, 0, 0]);
    b.box(0.04, 0.02, 0.03, 0.2, 0.012, 0.05, b.accent);
  },
  blade(b) {
    b.cyl(0.02, 0.02, 0.12, -0.18, 0.025, 0, DARK, [0, 0, HALF_PI]);
    b.box(0.03, 0.05, 0.08, -0.11, 0.025, 0, METAL);
    b.box(0.34, 0.012, 0.04, 0.08, 0.012, 0, b.accent);
    b.box(0.3, 0.008, 0.02, 0.08, 0.02, 0, '#ffffff');
  },
  baton(b) {
    b.cyl(0.022, 0.022, 0.4, 0, 0.022, 0, b.color, [0, 0, HALF_PI], 12);
    b.cyl(0.026, 0.026, 0.12, -0.13, 0.022, 0, DARK, [0, 0, HALF_PI], 12);
    for (const x of [0.12, 0.17]) b.torus(0.024, 0.006, x, 0.022, 0, b.accent, [0, HALF_PI, 0]);
  },
  axe(b) {
    b.cyl(0.018, 0.018, 0.44, -0.02, 0.02, 0, '#5a4630', [0, 0, HALF_PI]);
    b.box(0.14, 0.012, 0.22, 0.17, 0.02, 0.06, b.color);
    b.box(0.05, 0.016, 0.05, 0.14, 0.028, 0.02, b.accent);
    b.box(0.03, 0.016, 0.03, 0.2, 0.028, 0.1, DARK);
  },
  // -------------------------------------------------------------- armor ---
  helmet(b) {
    b.box(0.24, 0.22, 0.26, 0, 0.11, 0, b.color);
    b.box(0.2, 0.08, 0.012, 0, 0.13, 0.131, '#9fd8ff');
    b.box(0.012, 0.12, 0.18, 0.121, 0.13, -0.02, b.accent);
    b.cyl(0.03, 0.03, 0.01, -0.08, 0.225, 0, b.accent);
  },
  visor(b) {
    b.torus(0.12, 0.015, 0, 0.06, 0, b.color, [HALF_PI, 0, 0]);
    // In front of the headband (which reaches to 0.135), or it would poke through.
    b.box(0.22, 0.07, 0.012, 0, 0.07, 0.142, b.accent);
    b.box(0.22, 0.01, 0.014, 0, 0.1, 0.142, '#ffffff');
  },
  chestplate(b) {
    b.box(0.34, 0.36, 0.08, 0, 0.18, 0, b.color);
    b.box(0.12, 0.12, 0.012, -0.07, 0.24, 0.045, b.accent);
    for (const y of [0.08, 0.12, 0.16]) b.box(0.12, 0.012, 0.012, 0.08, y, 0.045, METAL);
    for (const x of [-0.12, 0.12]) b.box(0.06, 0.05, 0.1, x, 0.36, 0, DARK);
  },
  vest(b) {
    b.box(0.32, 0.34, 0.1, 0, 0.17, 0, b.color);
    for (const [x, y] of [
      [-0.08, 0.24],
      [0.08, 0.24],
      [-0.08, 0.1],
      [0.08, 0.1],
    ] as const) {
      b.cyl(0.05, 0.05, 0.012, x, y, 0.055, DARK, [HALF_PI, 0, 0], 16);
      b.cyl(0.015, 0.015, 0.016, x, y, 0.058, b.accent, [HALF_PI, 0, 0]);
    }
  },
  shield(b) {
    b.box(0.36, 0.42, 0.03, 0, 0.21, 0, b.color);
    for (let x = 0; x < 3; x++) {
      for (let y = 0; y < 4; y++)
        b.box(0.1, 0.09, 0.006, -0.11 + x * 0.11, 0.07 + y * 0.1, 0.017, b.accent);
    }
    b.box(0.37, 0.02, 0.035, 0, 0.42, 0, METAL);
  },
  greaves(b) {
    for (const x of [-0.07, 0.07]) {
      b.cyl(0.05, 0.045, 0.3, x, 0.15, 0, b.color, undefined, 12);
      for (const y of [0.07, 0.13, 0.19, 0.25])
        b.torus(0.052, 0.008, x, y, 0, b.accent, [HALF_PI, 0, 0]);
    }
  },
  // --------------------------------------------------------------- back ---
  jetpack(b) {
    b.box(0.26, 0.3, 0.12, 0, 0.17, 0, b.color);
    for (const x of [-0.07, 0.07]) {
      for (const y of [0.1, 0.24]) {
        b.cyl(0.055, 0.055, 0.03, x, y, 0.07, DARK, [HALF_PI, 0, 0], 16);
        b.cyl(0.02, 0.02, 0.035, x, y, 0.07, b.accent, [HALF_PI, 0, 0]);
      }
    }
    b.box(0.03, 0.26, 0.02, 0, 0.17, -0.07, METAL);
  },
  wings(b) {
    b.box(0.08, 0.24, 0.08, 0, 0.12, 0, DARK);
    for (const s of [-1, 1]) {
      b.box(0.26, 0.012, 0.16, s * 0.17, 0.2, 0, b.color, [0, 0, s * 0.35]);
      b.box(0.24, 0.014, 0.012, s * 0.17, 0.2, 0, b.accent, [0, 0, s * 0.35]);
    }
  },
  batterypack(b) {
    b.box(0.28, 0.32, 0.14, 0, 0.16, 0, b.color);
    for (const x of [-0.08, 0, 0.08])
      b.cyl(0.03, 0.03, 0.22, x, 0.17, 0.075, b.accent, undefined, 10);
    b.box(0.2, 0.04, 0.02, 0, 0.3, 0.075, DARK);
  },
  arm(b) {
    b.box(0.12, 0.06, 0.1, -0.18, 0.03, 0, DARK);
    b.cyl(0.03, 0.03, 0.2, -0.06, 0.05, 0, b.color, [0, 0, HALF_PI]);
    b.sphere(0.04, 0.05, 0.05, 0, b.accent);
    b.cyl(0.025, 0.025, 0.16, 0.14, 0.05, 0, b.color, [0, 0, HALF_PI]);
    for (const z of [-0.025, 0.025]) b.box(0.06, 0.02, 0.012, 0.25, 0.05, z, METAL);
  },
  rucksack(b) {
    b.box(0.26, 0.34, 0.16, 0, 0.17, 0, b.color);
    b.box(0.2, 0.16, 0.012, 0, 0.2, 0.086, '#9fd8ff');
    b.box(0.22, 0.02, 0.02, 0, 0.35, 0, b.accent);
    for (const x of [-0.08, 0.08]) b.box(0.03, 0.28, 0.02, x, 0.18, -0.09, DARK);
  },
  kazan(b) {
    b.sphere(0.17, 0, 0.12, 0, b.color, [1, 0.62, 1]);
    b.torus(0.17, 0.014, 0, 0.2, 0, b.accent, [HALF_PI, 0, 0]);
    for (const x of [-0.19, 0.19]) b.torus(0.03, 0.008, x, 0.19, 0, b.accent);
    b.sphere(0.12, 0, 0.21, 0, '#e0a54a', [1, 0.25, 1]);
  },
  // ------------------------------------------------------------- gadgets ---
  grenade(b) {
    b.sphere(0.07, 0, 0.075, 0, b.color);
    b.torus(0.07, 0.008, 0, 0.075, 0, b.accent, [HALF_PI, 0, 0]);
    b.cyl(0.02, 0.02, 0.04, 0, 0.15, 0, METAL);
    b.torus(0.018, 0.004, 0.03, 0.16, 0, METAL);
  },
  bluebomb(b) {
    b.box(0.2, 0.14, 0.14, 0, 0.07, 0, b.color);
    b.box(0.16, 0.1, 0.006, 0, 0.075, 0.073, '#ffffff');
    b.box(0.03, 0.03, 0.007, -0.05, 0.1, 0.075, b.color);
    b.cyl(0.02, 0.02, 0.06, 0, 0.17, 0, b.accent);
  },
  scanner(b) {
    b.box(0.14, 0.22, 0.03, 0, 0.11, 0, b.color);
    b.box(0.11, 0.12, 0.006, 0, 0.14, 0.016, '#0b1030');
    for (const r of [0.025, 0.045]) b.torus(r, 0.004, 0, 0.14, 0.02, b.accent);
    b.cyl(0.006, 0.006, 0.1, 0.05, 0.27, 0, METAL);
  },
  decoy(b) {
    b.cyl(0.08, 0.1, 0.04, 0, 0.02, 0, DARK, undefined, 16);
    b.cone(0.08, 0.34, 0, 0.21, 0, b.accent, undefined, 12);
    b.sphere(0.04, 0, 0.42, 0, b.accent);
  },
  turret(b) {
    for (const a of [0, 2.1, 4.2])
      b.box(0.02, 0.16, 0.02, Math.cos(a) * 0.08, 0.07, Math.sin(a) * 0.08, METAL, [
        Math.sin(a) * 0.4,
        0,
        -Math.cos(a) * 0.4,
      ]);
    b.box(0.14, 0.1, 0.12, 0, 0.19, 0, b.color);
    b.cyl(0.02, 0.02, 0.16, 0.13, 0.2, 0, DARK, [0, 0, HALF_PI]);
    b.sphere(0.02, 0.04, 0.24, 0.05, b.accent);
  },
  router(b) {
    b.box(0.26, 0.05, 0.16, 0, 0.025, 0, b.color);
    for (const x of [-0.09, 0, 0.09]) b.cyl(0.008, 0.008, 0.2, x, 0.15, -0.06, DARK);
    for (const x of [-0.08, -0.05, -0.02, 0.01])
      b.box(0.012, 0.008, 0.008, x, 0.052, 0.08, b.accent);
  },
  vacuum(b) {
    b.cyl(0.16, 0.16, 0.06, 0, 0.035, 0, b.color, undefined, 24);
    b.cyl(0.08, 0.08, 0.012, 0, 0.07, 0, DARK, undefined, 20);
    b.box(0.03, 0.012, 0.03, 0, 0.078, 0.11, b.accent);
    b.torus(0.16, 0.008, 0, 0.035, 0, b.accent, [HALF_PI, 0, 0]);
  },
  smoke(b) {
    b.cyl(0.05, 0.05, 0.16, 0, 0.08, 0, b.color, undefined, 14);
    b.cyl(0.03, 0.03, 0.02, 0, 0.17, 0, b.accent);
    for (const [x, y, z, r] of [
      [0.02, 0.22, 0, 0.04],
      [-0.03, 0.26, 0.02, 0.035],
      [0.01, 0.3, -0.01, 0.03],
    ] as const) {
      b.sphere(r, x, y, z, '#8a8f99');
    }
  },
  powerbankgadget(b) {
    b.box(0.18, 0.05, 0.1, 0, 0.025, 0, b.color);
    for (const x of [-0.05, -0.02, 0.01, 0.04])
      b.box(0.02, 0.008, 0.012, x, 0.052, 0.035, b.accent);
    b.box(0.06, 0.012, 0.06, -0.02, 0.055, -0.01, '#ff5a6e');
    b.box(0.012, 0.03, 0.012, -0.02, 0.06, -0.01, '#ffffff');
  },
  injector(b) {
    b.cyl(0.02, 0.02, 0.18, 0, 0.02, 0, '#e8eaef', [0, 0, HALF_PI], 12);
    b.cyl(0.016, 0.016, 0.12, 0.01, 0.02, 0, b.accent, [0, 0, HALF_PI], 12);
    b.cyl(0.003, 0.003, 0.06, 0.12, 0.02, 0, METAL, [0, 0, HALF_PI]);
    b.box(0.012, 0.05, 0.05, -0.1, 0.025, 0, DARK);
  },
  ctrlz(b) {
    b.box(0.22, 0.05, 0.22, 0, 0.025, 0, b.color);
    b.box(0.18, 0.012, 0.18, 0, 0.056, 0, '#2a2f3a');
    b.torus(0.05, 0.01, 0, 0.07, 0, b.accent, [HALF_PI, 0, 0]);
    b.cone(0.025, 0.04, -0.05, 0.07, 0.03, b.accent, [HALF_PI, 0, 0]);
  },
  // -------------------------------------------------------------- makers ---
  samovar(b) {
    b.cyl(0.08, 0.1, 0.04, 0, 0.02, 0, DARK, undefined, 16);
    b.sphere(0.12, 0, 0.18, 0, b.color, [1, 1.1, 1]);
    b.cyl(0.04, 0.06, 0.06, 0, 0.32, 0, b.color, undefined, 14);
    b.sphere(0.035, 0, 0.37, 0, b.accent);
    b.cyl(0.012, 0.012, 0.08, 0.13, 0.12, 0, b.accent, [0, 0, HALF_PI]);
    for (const s of [-1, 1]) b.torus(0.03, 0.007, s * 0.125, 0.24, 0, b.accent);
  },
  tandoor(b) {
    b.cyl(0.11, 0.15, 0.26, 0, 0.13, 0, b.color, undefined, 16);
    b.cyl(0.06, 0.06, 0.02, 0, 0.265, 0, DARK, undefined, 16);
    b.box(0.08, 0.06, 0.012, 0, 0.07, 0.14, b.accent);
    b.box(0.2, 0.012, 0.2, 0, 0.006, 0, '#1d5e3a');
  },
  fridge(b) {
    b.box(0.2, 0.3, 0.18, 0, 0.15, 0, b.color);
    b.box(0.01, 0.12, 0.012, 0.07, 0.17, 0.095, METAL);
    b.box(0.2, 0.006, 0.182, 0, 0.21, 0, '#c9ced6');
    b.box(0.04, 0.02, 0.006, -0.05, 0.25, 0.092, b.accent);
  },
  // --------------------------------------------------------------- junk ---
  blob(b) {
    b.sphere(0.11, 0, 0.07, 0, b.color, [1.2, 0.6, 1]);
    b.sphere(0.05, 0.07, 0.11, 0.03, b.color);
    for (const [x, z] of [
      [-0.05, 0.05],
      [0.04, -0.06],
      [0.08, 0.06],
    ] as const)
      b.box(0.03, 0.02, 0.02, x, 0.12, z, b.accent);
    b.cyl(0.006, 0.006, 0.1, -0.06, 0.12, -0.02, METAL, [0.6, 0, 0.4]);
  },
  cableball(b) {
    for (let i = 0; i < 6; i++) {
      b.torus(0.08, 0.01, 0, 0.09, 0, i % 3 === 0 ? b.accent : b.color, [
        i * 0.5,
        i * 1.1,
        i * 0.3,
      ]);
    }
    b.box(0.03, 0.015, 0.02, 0.1, 0.06, 0.02, METAL);
  },
  /** Phase 5: the loot bag someone drops when knocked out. */
  lootbag(b) {
    b.sphere(0.2, 0, 0.18, 0, b.color, [1, 0.85, 1]);
    b.cyl(0.07, 0.11, 0.1, 0, 0.36, 0, b.color);
    b.torus(0.07, 0.018, 0, 0.36, 0, b.accent, [Math.PI / 2, 0, 0]);
    b.box(0.12, 0.08, 0.01, 0, 0.2, -0.19, b.accent);
  },
  pixel(b) {
    b.box(0.14, 0.14, 0.02, 0, 0.07, 0, b.accent);
    b.box(0.12, 0.12, 0.022, 0, 0.07, 0, '#0b0d12');
    b.box(0.03, 0.03, 0.024, 0.01, 0.075, 0, b.color === '#111111' ? '#ff3ad0' : b.color);
    b.box(0.1, 0.02, 0.05, 0, 0.01, -0.02, DARK);
  },
};

/** Builds the merged, vertex-colored geometry for one item model. */
export function buildItemGeometry(model: ItemModel): BufferGeometry {
  const pieces: Piece[] = [];
  const matrix = new Matrix4();
  const quaternion = new Quaternion();
  const euler = new Euler();
  const position = new Vector3();
  const scale = new Vector3();
  const color = new Color();

  const add = (
    geometry: BufferGeometry,
    x: number,
    y: number,
    z: number,
    hex: string,
    rot: Rot = [0, 0, 0],
    s: [number, number, number] = [1, 1, 1],
  ): void => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    euler.set(rot[0], rot[1], rot[2]);
    quaternion.setFromEuler(euler);
    matrix.compose(position.set(x, y, z), quaternion, scale.set(s[0], s[1], s[2]));
    g.applyMatrix4(matrix);
    // Color.set() converts the sRGB hex code into Three.js's linear working
    // space, which is what vertex colors are expected to be in.
    color.set(hex);
    const count = g.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }
    g.setAttribute('color', new BufferAttribute(colors, 3));
    // Only keep what the material needs, so every piece has the same attributes (merge requirement).
    g.deleteAttribute('uv');
    pieces.push(g);
    if (g !== geometry) geometry.dispose();
  };

  const builder: Builder = {
    color: model.color,
    accent: model.accent,
    box: (w, h, d, x, y, z, c, rot) => add(new BoxGeometry(w, h, d), x, y, z, c, rot),
    cyl: (rt, rb, h, x, y, z, c, rot, seg = 12) =>
      add(new CylinderGeometry(rt, rb, h, seg), x, y, z, c, rot),
    torus: (r, tube, x, y, z, c, rot) => add(new TorusGeometry(r, tube, 8, 24), x, y, z, c, rot),
    sphere: (r, x, y, z, c, s) => add(new SphereGeometry(r, 14, 10), x, y, z, c, undefined, s),
    cone: (r, h, x, y, z, c, rot, seg = 10) => add(new ConeGeometry(r, h, seg), x, y, z, c, rot),
    octa: (r, x, y, z, c, s) => add(new OctahedronGeometry(r), x, y, z, c, undefined, s),
  };

  (SHAPES[model.shape] ?? SHAPES.box)!(builder);
  const merged = mergeGeometries(pieces, false);
  for (const p of pieces) p.dispose();
  if (!merged) throw new Error(`could not build item model "${model.shape}"`);
  const size = model.size ?? 1;
  if (size !== 1) merged.scale(size, size, size);
  merged.computeBoundingSphere();
  return merged;
}

/** Every shape name the client knows (tests check the JSON only uses these). */
export const ITEM_SHAPES: readonly string[] = Object.keys(SHAPES);
