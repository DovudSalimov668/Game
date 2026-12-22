import type { Appearance } from '@overclock/shared';
import {
  CanvasTexture,
  MeshLambertMaterial,
  SphereGeometry,
  SRGBColorSpace,
  type Texture,
} from 'three';
import { RIG } from './characterGeometry';

/**
 * Phase 7: faces are drawn on a small canvas and wrapped around the front of
 * the head (spec 10.1). Drawing an eye is five lines of canvas code; modelling
 * one in 3D would be many more, and a texture can change expression (blink,
 * knocked out) by just swapping the picture.
 */

const WIDTH = 192;
const HEIGHT = 160;
/** Where things sit on the canvas. The head shape and the glasses line up with these. */
const EYE_Y = 60;
const EYE_DX = 38;
const MOUTH_Y = 116;
const INK = '#1a1420';

/**
 * A patch of a sphere, a hair bigger than the head, covering just the face.
 * In three.js a sphere's `phi` angle runs around the vertical axis, and
 * phi = 270° looks along -Z, the direction characters face.
 */
const PHI_WIDTH = 1.75;
export const FACE_GEOMETRY = new SphereGeometry(
  RIG.HEAD_RADIUS + 0.003,
  16,
  12,
  Math.PI * 1.5 - PHI_WIDTH / 2,
  PHI_WIDTH,
  0.93,
  1.4,
);

/** `open` is the normal look, `closed` a blink, `out` knocked out (X X). */
export type FaceMood = 'open' | 'closed' | 'out';

type Ctx = CanvasRenderingContext2D;

function line(ctx: Ctx, points: readonly (readonly [number, number])[], width: number): void {
  ctx.lineWidth = width;
  ctx.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.stroke();
}

/** An arc like a smile (`bend` > 0) or an upside-down one (`bend` < 0). */
function curve(ctx: Ctx, x: number, y: number, half: number, bend: number, width: number): void {
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x - half, y);
  ctx.quadraticCurveTo(x, y + bend * 2, x + half, y);
  ctx.stroke();
}

function oval(ctx: Ctx, x: number, y: number, rx: number, ry: number, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

function openEye(ctx: Ctx, x: number, side: -1 | 1): void {
  oval(ctx, x, EYE_Y, 15, 18, '#ffffff');
  oval(ctx, x - side * 2, EYE_Y + 2, 9, 12, INK);
  oval(ctx, x - side * 2 + 3, EYE_Y - 3, 3.5, 4.5, '#ffffff');
}

function drawEye(ctx: Ctx, style: Appearance['eyes'], side: -1 | 1): void {
  const x = WIDTH / 2 + side * EYE_DX;
  switch (style) {
    case 'round':
      openEye(ctx, x, side);
      break;
    case 'happy':
      curve(ctx, x, EYE_Y + 8, 15, -11, 7);
      break;
    case 'sleepy':
      openEye(ctx, x, side);
      // A heavy eyelid over the top half: erased first, then its edge drawn.
      ctx.clearRect(x - 20, EYE_Y - 22, 40, 21);
      line(
        ctx,
        [
          [x - 17, EYE_Y - 1],
          [x + 17, EYE_Y - 1],
        ],
        6,
      );
      break;
    case 'angry':
      openEye(ctx, x, side);
      // Eyebrow sloping down toward the nose.
      line(
        ctx,
        [
          [x - side * 19, EYE_Y - 13],
          [x + side * 17, EYE_Y - 27],
        ],
        8,
      );
      break;
    case 'wink':
      if (side === 1) curve(ctx, x, EYE_Y + 6, 15, -9, 7);
      else openEye(ctx, x, side);
      break;
    case 'pixel':
      ctx.fillStyle = INK;
      ctx.fillRect(x - 12, EYE_Y - 16, 24, 32);
      ctx.fillStyle = '#4fd1ff';
      ctx.fillRect(x - 6, EYE_Y - 10, 8, 10);
      break;
  }
}

function drawMouth(ctx: Ctx, style: Appearance['mouth']): void {
  const x = WIDTH / 2;
  switch (style) {
    case 'smile':
      curve(ctx, x, MOUTH_Y - 4, 24, 11, 6);
      break;
    case 'grin':
      ctx.fillStyle = '#ffffff';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(x - 28, MOUTH_Y - 8);
      ctx.lineTo(x + 28, MOUTH_Y - 8);
      ctx.quadraticCurveTo(x, MOUTH_Y + 34, x - 28, MOUTH_Y - 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    case 'flat':
      line(
        ctx,
        [
          [x - 19, MOUTH_Y],
          [x + 19, MOUTH_Y],
        ],
        6,
      );
      break;
    case 'open':
      oval(ctx, x, MOUTH_Y + 2, 13, 16, INK);
      oval(ctx, x, MOUTH_Y + 11, 8, 6, '#e8637a');
      break;
    case 'tongue':
      oval(ctx, x + 9, MOUTH_Y + 11, 10, 13, '#e8637a');
      curve(ctx, x, MOUTH_Y - 3, 24, 9, 6);
      break;
    case 'mustache':
      ctx.fillStyle = INK;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(x, MOUTH_Y - 14);
        ctx.quadraticCurveTo(x + side * 26, MOUTH_Y - 20, x + side * 40, MOUTH_Y - 2);
        ctx.quadraticCurveTo(x + side * 18, MOUTH_Y + 6, x, MOUTH_Y - 4);
        ctx.fill();
      }
      curve(ctx, x, MOUTH_Y + 10, 12, 4, 5);
      break;
  }
}

function drawFace(ctx: Ctx, eyes: Appearance['eyes'], mouth: Appearance['mouth'], mood: FaceMood) {
  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  ctx.strokeStyle = INK;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Rosy cheeks: soft enough to work on every skin tone.
  oval(ctx, WIDTH / 2 - 56, 92, 14, 9, 'rgba(255, 90, 110, 0.22)');
  oval(ctx, WIDTH / 2 + 56, 92, 14, 9, 'rgba(255, 90, 110, 0.22)');
  for (const side of [-1, 1] as const) {
    const x = WIDTH / 2 + side * EYE_DX;
    if (mood === 'open') drawEye(ctx, eyes, side);
    else if (mood === 'closed') curve(ctx, x, EYE_Y + 2, 14, 5, 6);
    else {
      line(
        ctx,
        [
          [x - 12, EYE_Y - 12],
          [x + 12, EYE_Y + 12],
        ],
        7,
      );
      line(
        ctx,
        [
          [x + 12, EYE_Y - 12],
          [x - 12, EYE_Y + 12],
        ],
        7,
      );
    }
  }
  drawMouth(ctx, mood === 'out' ? 'open' : mouth);
}

/**
 * Textures are shared between characters with the same face and kept forever:
 * at most 6 eyes × 6 mouths × 3 moods, and in practice a handful.
 */
const cache = new Map<string, Texture>();

export function faceTexture(
  eyes: Appearance['eyes'],
  mouth: Appearance['mouth'],
  mood: FaceMood,
): Texture {
  const key = `${eyes}|${mouth}|${mood}`;
  let texture = cache.get(key);
  if (!texture) {
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    drawFace(ctx, eyes, mouth, mood);
    texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    cache.set(key, texture);
  }
  return texture;
}

/** Each character needs its own material: they blink at different moments. */
export function createFaceMaterial(texture: Texture): MeshLambertMaterial {
  return new MeshLambertMaterial({
    map: texture,
    transparent: true,
    // The patch lies almost on the head: pull it toward the camera so the two
    // never flicker through each other at a distance ("z-fighting").
    polygonOffset: true,
    polygonOffsetFactor: -2,
    depthWrite: false,
  });
}
