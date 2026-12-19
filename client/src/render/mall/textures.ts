/**
 * Procedural textures, drawn on <canvas> at startup. No image files: nothing to download,
 * nothing copyrighted, and the whole game works offline on a LAN.
 *
 * All text is drawn with canvas fillText, which paints pixels. It can't run scripts or
 * inject HTML, so it's safe even for names that will later come from players.
 */
import { MALL, colorToCss, type MallLayout, getZone } from '@overclock/shared';
import * as THREE from 'three';
import type { Rng } from '@overclock/shared';

const FONT_STACK = `system-ui, 'Segoe UI', 'Roboto', 'Helvetica Neue', Arial, sans-serif`;

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is not available');
  return [canvas, ctx];
}

function toTexture(
  canvas: HTMLCanvasElement,
  repeat: boolean,
  anisotropy: number,
): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  if (repeat) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
  }
  return texture;
}

/** Sprinkles small grey dots for a terrazzo/concrete look. */
function speckle(
  ctx: CanvasRenderingContext2D,
  rng: Rng,
  size: number,
  count: number,
  alpha: number,
): void {
  for (let i = 0; i < count; i++) {
    const shade = Math.floor(rng() * 255);
    ctx.fillStyle = `rgba(${shade},${shade},${shade},${alpha})`;
    const r = 0.5 + rng() * 1.5;
    ctx.fillRect(rng() * size, rng() * size, r, r);
  }
}

/** Light floor tiles with grout lines (2 × 2 tiles per repeat). Tinted by vertex colors. */
export function floorTileTexture(rng: Rng, anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  speckle(ctx, rng, size, 1400, 0.16);
  // Slight brightness variation between tiles.
  for (let ty = 0; ty < 2; ty++) {
    for (let tx = 0; tx < 2; tx++) {
      ctx.fillStyle = `rgba(0,0,0,${0.02 + rng() * 0.05})`;
      ctx.fillRect(tx * 128, ty * 128, 128, 128);
    }
  }
  ctx.fillStyle = 'rgba(40,40,60,0.32)';
  for (const p of [0, 128]) {
    ctx.fillRect(p, 0, 2, size);
    ctx.fillRect(0, p, size, 2);
  }
  return toTexture(canvas, true, anisotropy);
}

/** Suspended ceiling: square acoustic tiles with tiny holes. */
export function ceilingTexture(rng: Rng, anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#f4f4f4';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  for (let i = 0; i < 900; i++) ctx.fillRect(rng() * size, rng() * size, 1.5, 1.5);
  ctx.fillStyle = 'rgba(60,60,70,0.7)';
  for (const p of [0, 128]) {
    ctx.fillRect(p, 0, 4, size);
    ctx.fillRect(0, p, size, 4);
  }
  return toTexture(canvas, true, anisotropy);
}

/** Painted wall panels with faint vertical seams. */
export function wallTexture(rng: Rng, anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  speckle(ctx, rng, size, 600, 0.06);
  // Panel seams. (No horizontal skirting band: the texture repeats every 4 m but floors are
  // 6 m apart, so a band would float at a different height on every floor.)
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.fillRect(0, 0, 2, size);
  ctx.fillRect(128, 0, 2, size);
  return toTexture(canvas, true, anisotropy);
}

/** Roll-down security shutter: horizontal ribs. */
export function shutterTexture(anisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(64, 128);
  for (let y = 0; y < 128; y += 16) {
    const gradient = ctx.createLinearGradient(0, y, 0, y + 16);
    gradient.addColorStop(0, '#ffffff');
    gradient.addColorStop(0.7, '#b8b8b8');
    gradient.addColorStop(1, '#6a6a6a');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, y, 64, 16);
  }
  return toTexture(canvas, true, anisotropy);
}

/** Soft round spot of light, used for light pools on the floor and neon glows. */
export function glowTexture(): THREE.CanvasTexture {
  const size = 128;
  const [canvas, ctx] = makeCanvas(size, size);
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Night sky seen through the atrium skylight: stars, a moon glow and the glazing frame. */
export function skylightTexture(
  rng: Rng,
  widthMeters: number,
  depthMeters: number,
): THREE.CanvasTexture {
  const width = 1024;
  const height = Math.round((1024 * depthMeters) / widthMeters);
  const [canvas, ctx] = makeCanvas(width, height);
  const sky = ctx.createLinearGradient(0, 0, width, height);
  sky.addColorStop(0, '#0a1030');
  sky.addColorStop(1, '#1a0f33');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  const moon = ctx.createRadialGradient(
    width * 0.72,
    height * 0.35,
    0,
    width * 0.72,
    height * 0.35,
    height * 0.6,
  );
  moon.addColorStop(0, 'rgba(200,215,255,0.55)');
  moon.addColorStop(0.08, 'rgba(160,180,255,0.25)');
  moon.addColorStop(1, 'rgba(120,140,255,0)');
  ctx.fillStyle = moon;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#e8eeff';
  ctx.beginPath();
  ctx.arc(width * 0.72, height * 0.35, height * 0.045, 0, Math.PI * 2);
  ctx.fill();

  for (let i = 0; i < 260; i++) {
    const brightness = 150 + Math.floor(rng() * 105);
    ctx.fillStyle = `rgb(${brightness},${brightness},255)`;
    const s = rng() < 0.1 ? 2.5 : 1.3;
    ctx.fillRect(rng() * width, rng() * height, s, s);
  }

  // Glazing bars every ~2.7 m.
  ctx.fillStyle = '#2b3048';
  const columns = Math.round(widthMeters / 2.7);
  const rows = Math.round(depthMeters / 2.7);
  for (let i = 0; i <= columns; i++) ctx.fillRect((i / columns) * width - 4, 0, 8, height);
  for (let j = 0; j <= rows; j++) ctx.fillRect(0, (j / rows) * height - 4, width, 8);
  return toTexture(canvas, false, 4);
}

/** Draws text in a neon-tube style: colored glow around a whitish core. */
function neonText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
  glow: number,
): void {
  ctx.shadowColor = color;
  ctx.fillStyle = color;
  ctx.shadowBlur = glow;
  ctx.fillText(text, x, y);
  ctx.shadowBlur = glow / 2;
  ctx.fillText(text, x, y);
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255,255,255,0.72)';
  ctx.fillText(text, x, y);
}

/** Picks the largest font size (up to maxSize) at which `text` fits in maxWidth. */
function fitFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxSize: number,
  weight = 800,
): number {
  let size = maxSize;
  ctx.font = `${weight} ${size}px ${FONT_STACK}`;
  const measured = ctx.measureText(text).width;
  if (measured > maxWidth) size = Math.max(12, Math.floor((size * maxWidth) / measured));
  ctx.font = `${weight} ${size}px ${FONT_STACK}`;
  return size;
}

/**
 * A store's neon sign. Transparent background: the sign hangs on the dark header band.
 * The canvas has the same aspect ratio as the sign in meters so text isn't squashed.
 */
export function signTexture(
  name: string,
  neon: number,
  widthMeters: number,
  heightMeters: number,
): THREE.CanvasTexture {
  const width = 1024;
  const height = Math.max(64, Math.round((width * heightMeters) / widthMeters));
  const [canvas, ctx] = makeCanvas(width, height);
  const color = colorToCss(neon);
  const pad = 28;

  // Thin neon frame.
  ctx.strokeStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 16;
  ctx.lineWidth = 5;
  ctx.globalAlpha = 0.85;
  ctx.strokeRect(pad / 2, pad / 2, width - pad, height - pad);
  ctx.globalAlpha = 1;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  fitFont(ctx, name.toUpperCase(), width - pad * 3, Math.floor(height * 0.52));
  neonText(ctx, name.toUpperCase(), width / 2, height / 2 + 2, color, 26);
  return toTexture(canvas, false, 4);
}

/** Green emergency exit sign with an arrow. */
export function exitSignTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 96);
  ctx.fillStyle = '#0b3d1f';
  ctx.fillRect(0, 0, 256, 96);
  ctx.fillStyle = '#3dff7a';
  ctx.shadowColor = '#3dff7a';
  ctx.shadowBlur = 12;
  ctx.font = `900 58px ${FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('EXIT', 24, 50);
  ctx.beginPath();
  ctx.moveTo(176, 30);
  ctx.lineTo(232, 48);
  ctx.lineTo(176, 66);
  ctx.closePath();
  ctx.fill();
  return toTexture(canvas, false, 4);
}

/** A small kiosk name board. */
export function kioskTexture(label: string, neon: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 96);
  ctx.fillStyle = '#101424';
  ctx.fillRect(0, 0, 512, 96);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  fitFont(ctx, label.toUpperCase(), 470, 52);
  neonText(ctx, label.toUpperCase(), 256, 50, colorToCss(neon), 14);
  return toTexture(canvas, false, 4);
}

/**
 * The mall directory board: lists every store per floor in its zone color. Built from the
 * generated layout, so it's always correct for the current seed.
 */
export function directoryTexture(layout: MallLayout): THREE.CanvasTexture {
  const width = 512;
  const height = 720;
  const [canvas, ctx] = makeCanvas(width, height);
  ctx.fillStyle = '#0c1020';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#4fd1ff';
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, width - 16, height - 16);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = `800 34px ${FONT_STACK}`;
  neonText(ctx, 'MALL DIRECTORY', width / 2, 24, '#4fd1ff', 10);
  ctx.font = `600 16px ${FONT_STACK}`;
  ctx.fillStyle = '#ff5a6e';
  ctx.fillText('• YOU ARE HERE: ATRIUM •', width / 2, 66);

  ctx.textAlign = 'left';
  let y = 100;
  for (let floor = layout.floorCount - 1; floor >= 0; floor--) {
    ctx.font = `800 20px ${FONT_STACK}`;
    ctx.fillStyle = '#e6ecff';
    ctx.fillText(`FLOOR ${floor}`, 28, y);
    y += 30;
    const stores = layout.stores.filter((s) => s.floor === floor);
    const lineHeight = Math.min(
      22,
      (height / layout.floorCount - 60) / Math.ceil(stores.length / 2),
    );
    ctx.font = `600 ${Math.floor(lineHeight * 0.72)}px ${FONT_STACK}`;
    stores.forEach((store, index) => {
      const column = index % 2;
      const row = Math.floor(index / 2);
      ctx.fillStyle = store.entrance ? colorToCss(getZone(store.zone).neon) : '#5b6380';
      const label = store.entrance ? store.name : `${store.name} (closed)`;
      ctx.fillText(label, 28 + column * 236, y + row * lineHeight, 224);
    });
    y += Math.ceil(stores.length / 2) * lineHeight + 26;
  }
  ctx.font = `500 13px ${FONT_STACK}`;
  ctx.fillStyle = '#8b95b5';
  ctx.fillText(
    `Open daily 10:00–22:00 · Escalators in the atrium · ${MALL.floorCount} floors`,
    28,
    height - 34,
  );
  return toTexture(canvas, false, 4);
}
