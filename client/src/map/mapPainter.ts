import type { MallLayout, Rect } from '@overclock/shared';
import { buildFloorMap, type FloorMap, type MapIcon } from './floorMap';

/** Pixels per metre of the stored floor pictures. */
const SCALE = 8;

const COLOR = {
  outside: '#070a14',
  floor: '#1b2340',
  basement: '#1a1e2b',
  hole: '#070a14',
  wall: '#7d8cc0',
  furniture: '#3d4a78',
  escalator: '#8e9ccc',
  bench: '#ff3ad0',
} as const;

/**
 * Draws the floors of the mall onto hidden canvases, once each. The minimap
 * and the full map then only copy a piece of the picture every frame, which
 * is one of the cheapest things a browser can do.
 */
export class MapPainter {
  private readonly floors = new Map<number, FloorMap>();
  private readonly pictures = new Map<string, HTMLCanvasElement>();

  constructor(readonly layout: MallLayout) {}

  floor(floor: number): FloorMap {
    let map = this.floors.get(floor);
    if (!map) {
      map = buildFloorMap(this.layout, floor);
      this.floors.set(floor, map);
    }
    return map;
  }

  /** The picture of a floor. `secretKnown`: the Server Room has been opened. */
  picture(floor: number, secretKnown: boolean): HTMLCanvasElement {
    const key = `${floor}:${secretKnown}`;
    let canvas = this.pictures.get(key);
    if (!canvas) {
      canvas = this.paint(this.floor(floor), secretKnown);
      this.pictures.set(key, canvas);
    }
    return canvas;
  }

  /** World metres → pixels of the stored picture. */
  toPicture(x: number, z: number): [number, number] {
    return [(x + this.layout.width / 2) * SCALE, (z + this.layout.depth / 2) * SCALE];
  }

  get scale(): number {
    return SCALE;
  }

  private paint(map: FloorMap, secretKnown: boolean): HTMLCanvasElement {
    const { width, depth } = this.layout;
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(width * SCALE);
    canvas.height = Math.ceil(depth * SCALE);
    const ctx = canvas.getContext('2d')!;
    const fill = (r: Rect, color: string, grow = 0) => {
      const [x, y] = this.toPicture(r.minX, r.minZ);
      ctx.fillStyle = color;
      ctx.fillRect(
        x - grow,
        y - grow,
        (r.maxX - r.minX) * SCALE + grow * 2,
        (r.maxZ - r.minZ) * SCALE + grow * 2,
      );
    };
    ctx.fillStyle = map.floor < 0 ? COLOR.basement : COLOR.floor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (const p of map.places) {
      if (p.secret) continue;
      ctx.globalAlpha = 0.3;
      fill(p, p.color);
      ctx.globalAlpha = 1;
    }
    for (const f of map.furniture) fill(f, COLOR.furniture);
    for (const h of map.holes) fill(h, COLOR.hole);
    for (const e of map.escalators) {
      fill(e, COLOR.escalator);
      // Steps, so it reads as an escalator at a glance.
      ctx.fillStyle = '#5a679c';
      const alongX = e.maxX - e.minX > e.maxZ - e.minZ;
      const [x, y] = this.toPicture(e.minX, e.minZ);
      const w = (e.maxX - e.minX) * SCALE;
      const h = (e.maxZ - e.minZ) * SCALE;
      for (let i = 0; i < (alongX ? w : h); i += 5)
        ctx.fillRect(alongX ? x + i : x, alongX ? y : y + i, alongX ? 2 : w, alongX ? h : 2);
    }
    for (const w of map.walls) fill(w, COLOR.wall, 0.8);
    for (const p of map.places) {
      if (!p.secret) continue;
      // A block of concrete, until you know better.
      if (!secretKnown) fill(p, COLOR.wall, 2);
      else {
        ctx.globalAlpha = 0.3;
        fill(p, p.color);
        ctx.globalAlpha = 1;
      }
    }
    return canvas;
  }
}

/** An icon at (x, y) in pixels of the target canvas, about `size` pixels big. */
export function drawIcon(
  ctx: CanvasRenderingContext2D,
  icon: MapIcon,
  x: number,
  y: number,
  size: number,
  mapAngle = 0,
): void {
  ctx.save();
  ctx.translate(x, y);
  const r = size / 2;
  if (icon.kind === 'bench') {
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = COLOR.bench;
    ctx.fillRect(-r * 0.75, -r * 0.75, r * 1.5, r * 1.5);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1, size / 12);
    ctx.strokeRect(-r * 0.75, -r * 0.75, r * 1.5, r * 1.5);
  } else if (icon.kind === 'up' || icon.kind === 'down') {
    ctx.rotate(icon.angle + mapAngle);
    ctx.fillStyle = icon.kind === 'up' ? '#7dffb0' : '#ffd23f';
    triangle(ctx, r);
  } else {
    ctx.fillStyle = '#e6ecff';
    ctx.strokeStyle = '#0b1020';
    ctx.lineWidth = Math.max(1, size / 12);
    ctx.fillRect(-r, -r, size, size);
    ctx.strokeRect(-r, -r, size, size);
    ctx.fillStyle = '#0b1020';
    if (icon.kind === 'elevator') {
      // ▲▼ like on the button next to the door.
      ctx.save();
      ctx.translate(0, -r * 0.42);
      ctx.rotate(-Math.PI / 2);
      triangle(ctx, r * 0.42);
      ctx.restore();
      ctx.translate(0, r * 0.42);
      ctx.rotate(Math.PI / 2);
      triangle(ctx, r * 0.42);
    } else {
      // Stairs: three steps.
      for (let i = 0; i < 3; i++)
        ctx.fillRect(
          -r * 0.7 + i * r * 0.47,
          r * 0.25 - i * r * 0.42,
          r * 0.47,
          r * 0.45 + i * r * 0.42,
        );
    }
  }
  ctx.restore();
}

/** Points to the right (angle 0). */
function triangle(ctx: CanvasRenderingContext2D, r: number): void {
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(-r * 0.7, -r * 0.8);
  ctx.lineTo(-r * 0.7, r * 0.8);
  ctx.closePath();
  ctx.fill();
}

/** You: an arrow with a dark edge. `angle` 0 = pointing up. */
export function drawPlayerArrow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  size: number,
  color: string,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, -size);
  ctx.lineTo(size * 0.7, size * 0.8);
  ctx.lineTo(0, size * 0.4);
  ctx.lineTo(-size * 0.7, size * 0.8);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, size / 5);
  ctx.strokeStyle = '#0b1020';
  ctx.stroke();
  ctx.restore();
}

/** Text with a dark outline, readable on any color. */
export function drawLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  px: number,
  color: string,
  maxWidth: number,
): void {
  ctx.font = `700 ${px}px "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(2, px / 4);
  ctx.strokeStyle = 'rgba(7, 10, 20, 0.85)';
  // Two lines when it doesn't fit in one: "Heliox Solar Center" → 2 rows.
  const lines = wrap(ctx, text, maxWidth);
  lines.forEach((line, i) => {
    const ly = y + (i - (lines.length - 1) / 2) * px * 1.12;
    ctx.strokeText(line, x, ly, maxWidth);
    ctx.fillStyle = color;
    ctx.fillText(line, x, ly, maxWidth);
  });
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(' ');
  if (words.length < 2 || ctx.measureText(text).width <= maxWidth) return [text];
  let best = [text];
  let bestWidth = Infinity;
  for (let i = 1; i < words.length; i++) {
    const lines = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    const width = Math.max(...lines.map((l) => ctx.measureText(l).width));
    if (width < bestWidth) {
      best = lines;
      bestWidth = width;
    }
  }
  return best;
}
