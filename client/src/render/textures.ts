import { CanvasTexture, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';
import { createRng, type Sign } from '@overclock/shared';

/**
 * Textures drawn with the Canvas 2D API at startup. No image files: the spec
 * wants everything procedural, and it keeps the download tiny.
 */

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is not available');
  return [canvas, ctx];
}

function finish(canvas: HTMLCanvasElement, repeat: boolean): Texture {
  const texture = new CanvasTexture(canvas);
  // Canvas colors are sRGB; telling Three.js avoids washed-out colors.
  texture.colorSpace = SRGBColorSpace;
  if (repeat) {
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
  }
  texture.anisotropy = 4; // keeps floor tiles sharp at grazing angles
  return texture;
}

/**
 * Mall floor tiles: one texture = 2 × 2 tiles (the mesh UVs repeat it every 2 m).
 * Drawn white-ish with grey terrazzo speckles; the vertex color tints it (light
 * lilac in the concourse, the zone color inside stores). Seeded, so every
 * player sees the same speckles.
 */
export function createFloorTexture(): Texture {
  const rng = createRng('texture:floor');
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 1400; i++) {
    const shade = Math.floor(rng.next() * 255);
    ctx.fillStyle = `rgba(${shade}, ${shade}, ${shade}, 0.16)`;
    const r = 0.5 + rng.next() * 1.5;
    ctx.fillRect(rng.next() * size, rng.next() * size, r, r);
  }
  // Each tile a slightly different brightness, like real stone.
  for (let ty = 0; ty < 2; ty++) {
    for (let tx = 0; tx < 2; tx++) {
      ctx.fillStyle = `rgba(0, 0, 0, ${0.02 + rng.next() * 0.05})`;
      ctx.fillRect(tx * 128, ty * 128, 128, 128);
    }
  }
  // Grout lines.
  ctx.fillStyle = 'rgba(40, 40, 60, 0.32)';
  for (const p of [0, 128]) {
    ctx.fillRect(p, 0, 2, size);
    ctx.fillRect(0, p, size, 2);
  }
  return finish(canvas, true);
}

/** Suspended ceiling: square acoustic tiles with tiny holes and dark frames. */
export function createCeilingTexture(): Texture {
  const rng = createRng('texture:ceiling');
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#f4f4f4';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
  for (let i = 0; i < 900; i++) ctx.fillRect(rng.next() * size, rng.next() * size, 1.5, 1.5);
  ctx.fillStyle = 'rgba(60, 60, 70, 0.7)';
  for (const p of [0, 128]) {
    ctx.fillRect(p, 0, 4, size);
    ctx.fillRect(0, p, size, 4);
  }
  return finish(canvas, true);
}

/**
 * A soft round spot of light. Drawn ADDITIVELY on the floor under each lamp, it
 * looks like the lamp lights the floor, for the cost of one textured quad.
 */
export function createGlowTexture(): Texture {
  const size = 128;
  const [canvas, ctx] = makeCanvas(size, size);
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
  gradient.addColorStop(0.35, 'rgba(255, 255, 255, 0.45)');
  gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  return finish(canvas, false);
}

/**
 * The night sky through the atrium skylight: deep blue with stars, a hazy moon
 * glow and the dark glazing bars of the roof window.
 */
export function createSkylightTexture(seed: string, widthM: number, depthM: number): Texture {
  const rng = createRng(`texture:sky:${seed}`);
  const pxPerM = 24;
  const w = Math.min(2048, Math.round(widthM * pxPerM));
  const h = Math.min(1024, Math.round(depthM * pxPerM));
  const [canvas, ctx] = makeCanvas(w, h);
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#0b1030');
  sky.addColorStop(1, '#141a44');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  const moonX = w * (0.2 + rng.next() * 0.6);
  const moonY = h * (0.3 + rng.next() * 0.4);
  const moon = ctx.createRadialGradient(moonX, moonY, 0, moonX, moonY, h * 0.6);
  moon.addColorStop(0, 'rgba(200, 210, 255, 0.35)');
  moon.addColorStop(1, 'rgba(200, 210, 255, 0)');
  ctx.fillStyle = moon;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < (w * h) / 900; i++) {
    const big = rng.next() < 0.08;
    ctx.fillStyle = `rgba(255, 255, ${200 + Math.floor(rng.next() * 55)}, ${0.4 + rng.next() * 0.6})`;
    const r = big ? 2.2 : 1 + rng.next();
    ctx.fillRect(rng.next() * w, rng.next() * h, r, r);
  }
  // Glazing bars: one every 3 m, plus a frame.
  ctx.fillStyle = '#05060c';
  const bar = 5;
  for (let x = 0; x <= w; x += 3 * pxPerM) ctx.fillRect(x - bar / 2, 0, bar, h);
  for (let y = 0; y <= h; y += 3 * pxPerM) ctx.fillRect(0, y - bar / 2, w, bar);
  ctx.strokeStyle = '#05060c';
  ctx.lineWidth = 10;
  ctx.strokeRect(0, 0, w, h);
  return finish(canvas, false);
}

/** Escalator steps: dark metal with bright grooves. Repeats along the slope. */
export function createStepTexture(): Texture {
  const [canvas, ctx] = makeCanvas(64, 64);
  ctx.fillStyle = '#3a404c';
  ctx.fillRect(0, 0, 64, 64);
  // U runs along the slope (one repeat per step), V across it.
  ctx.fillStyle = '#5d6676';
  for (let y = 0; y < 64; y += 8) ctx.fillRect(0, y, 64, 3); // grooves along the slope
  ctx.fillStyle = '#ffd23f'; // yellow safety edge at the front of each step
  ctx.fillRect(0, 0, 5, 64);
  return finish(canvas, true);
}

/** Subtle grain for walls and other painted surfaces. */
export function createWallTexture(): Texture {
  const size = 128;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  const rng = createRng('texture:wall');
  for (let i = 0; i < 400; i++) {
    ctx.fillStyle = `rgba(0, 0, 0, ${rng.next() * 0.035})`;
    ctx.fillRect(rng.next() * size, rng.next() * size, 3, 3);
  }
  // Faint vertical panel seams every half repeat.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
  ctx.fillRect(0, 0, 2, size);
  ctx.fillRect(size / 2, 0, 2, size);
  return finish(canvas, true);
}

export interface SignAtlas {
  texture: Texture;
  /** UV rectangle [u0, v0, u1, v1] of each sign, same order as the input. */
  uvs: [number, number, number, number][];
}

const SIGN_CELL_W = 768;
const SIGN_CELL_H = 96; // 8:1, the same ratio the generator gives every sign
const SIGN_COLUMNS = 4;

/**
 * Draws every store's neon sign into ONE big texture (a "texture atlas").
 * All signs then share one material and one mesh per floor, so the GPU draws
 * them in a single draw call instead of one per sign. Signs with the same text
 * and color (both sides of a food stall, every FUSION board) share a cell:
 * the full mall has over 200 signs, but only about 120 different ones.
 */
export function createSignAtlas(signs: readonly Sign[]): SignAtlas {
  const cellOf = new Map<string, number>();
  const unique: Sign[] = [];
  const cells = signs.map((sign) => {
    const key = `${sign.text}|${sign.color}`;
    let cell = cellOf.get(key);
    if (cell === undefined) {
      cell = unique.length;
      cellOf.set(key, cell);
      unique.push(sign);
    }
    return cell;
  });
  const rows = Math.max(1, Math.ceil(unique.length / SIGN_COLUMNS));
  const width = SIGN_CELL_W * SIGN_COLUMNS;
  const height = SIGN_CELL_H * rows;
  const [canvas, ctx] = makeCanvas(width, height);
  ctx.fillStyle = '#0d1020';
  ctx.fillRect(0, 0, width, height);

  const cellUvs: SignAtlas['uvs'] = [];
  unique.forEach((sign, index) => {
    const col = index % SIGN_COLUMNS;
    const row = Math.floor(index / SIGN_COLUMNS);
    const x = col * SIGN_CELL_W;
    const y = row * SIGN_CELL_H;

    // Neon tube border.
    ctx.save();
    ctx.shadowColor = sign.color;
    ctx.shadowBlur = 14;
    ctx.strokeStyle = sign.color;
    ctx.lineWidth = 5;
    ctx.strokeRect(x + 10, y + 10, SIGN_CELL_W - 20, SIGN_CELL_H - 20);

    // Text, shrunk to fit if the name is long.
    let fontSize = 57;
    ctx.font = `800 ${fontSize}px "Segoe UI", system-ui, sans-serif`;
    const maxText = SIGN_CELL_W - 68;
    const measured = ctx.measureText(sign.text).width;
    if (measured > maxText) {
      fontSize = Math.floor((fontSize * maxText) / measured);
      ctx.font = `800 ${fontSize}px "Segoe UI", system-ui, sans-serif`;
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowBlur = 21;
    ctx.fillStyle = sign.color;
    ctx.fillText(sign.text, x + SIGN_CELL_W / 2, y + SIGN_CELL_H / 2 + 3);
    // A white core on top makes the letters look like glowing tubes.
    ctx.shadowBlur = 6;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.fillText(sign.text, x + SIGN_CELL_W / 2, y + SIGN_CELL_H / 2 + 3);
    ctx.restore();

    // Canvas y grows downward, texture v grows upward, so flip.
    cellUvs.push([
      x / width,
      1 - (y + SIGN_CELL_H) / height,
      (x + SIGN_CELL_W) / width,
      1 - y / height,
    ]);
  });

  const texture = finish(canvas, false);
  texture.anisotropy = 8;
  return { texture, uvs: cells.map((cell) => cellUvs[cell]!) };
}
