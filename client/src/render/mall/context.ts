/**
 * Shared state for the mall build steps (structure, fixtures, atrium). Each step adds
 * triangles to the MeshBuilder and small repeated objects to the instance lists; MallView
 * turns everything into meshes at the end.
 */
import type { MallLayout, Rng } from '@overclock/shared';
import * as THREE from 'three';
import type { MallMaterialKey } from './materials';
import type { MeshBuilder } from './meshBuilder';

/** Floor index for things that must stay visible from every floor (atrium, escalators). */
export const ALWAYS_VISIBLE = -1;

/** One small axis-aligned box drawn with instancing (products, screens). */
export interface BoxInstance {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  color: THREE.Color;
}

/** A light whose panel and floor glow flicker (the "after hours" mood). */
export interface FlickerLight {
  floor: number;
  x: number;
  y: number;
  z: number;
  floorY: number;
  panelColor: THREE.Color;
  poolColor: THREE.Color;
  poolSize: number;
  phase: number;
}

/** A textured plane: store signs, kiosk boards, directories, exit signs. */
export interface LabelPlane {
  floor: number;
  texture: THREE.Texture;
  /** Shared textures (exit, directory) are not owned by a single label. */
  sharedTexture: boolean;
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  /** Rotation around Y. 0 = facing +Z. */
  rotY: number;
  /** Brightness multiplier (closed stores have dim signs). */
  brightness: number;
  /** Neon signs that buzz on and off. */
  flicker: boolean;
  phase: number;
}

export interface BuildContext {
  layout: MallLayout;
  builder: MeshBuilder<MallMaterialKey>;
  /** Decoration randomness: separate from the layout generator's sequence. */
  rng: Rng;
  products: BoxInstance[][];
  screens: BoxInstance[][];
  flickerLights: FlickerLight[];
  labels: LabelPlane[];
}

/** Index into per-floor instance lists; ALWAYS_VISIBLE maps to the last slot. */
export function floorSlot(layout: MallLayout, floor: number): number {
  return floor === ALWAYS_VISIBLE ? layout.floorCount : floor;
}

export function addProduct(ctx: BuildContext, floor: number, instance: BoxInstance): void {
  ctx.products[floorSlot(ctx.layout, floor)]!.push(instance);
}

export function addScreen(ctx: BuildContext, floor: number, instance: BoxInstance): void {
  ctx.screens[floorSlot(ctx.layout, floor)]!.push(instance);
}

// ---------------------------------------------------------------------------
// Colors. THREE.Color stores LINEAR values; `new THREE.Color(hex)` converts from the sRGB hex
// we write by hand, so the colors below look the same as in a color picker.
// ---------------------------------------------------------------------------

const colorCache = new Map<number, THREE.Color>();

/** A shared Color for a hex value. Callers must never modify it. */
export function color(hex: number): THREE.Color {
  let c = colorCache.get(hex);
  if (!c) {
    c = new THREE.Color(hex);
    colorCache.set(hex, c);
  }
  return c;
}

/** A new color between a and b (t = 0 gives a). */
export function mix(a: number, b: number, t: number): THREE.Color {
  return new THREE.Color(a).lerp(color(b), t);
}

/** A new color with every channel multiplied by k (k < 1 darkens). */
export function scale(hex: number, k: number): THREE.Color {
  return new THREE.Color(hex).multiplyScalar(k);
}

export function pickFrom<T>(rng: Rng, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)]!;
}
