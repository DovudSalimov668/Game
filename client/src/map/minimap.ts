import type { MarkPayload } from '@overclock/shared';
import { floorOf } from '@overclock/shared';
import { byId } from '../ui/dom';
import { drawIcon, drawLabel, drawPlayerArrow, type MapPainter } from './mapPainter';

/** What both maps show besides the building. */
export interface MapView {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly color: string;
  readonly secretKnown: boolean;
  readonly marks: readonly (MarkPayload & { color: string })[];
  /** Your private marker (click on the full map). */
  readonly waypoint: { readonly x: number; readonly y: number; readonly z: number } | null;
  /** Workbenches you hear someone use: a ring that grows, for 3 seconds. */
  readonly pulses: readonly {
    readonly x: number;
    readonly z: number;
    readonly y: number;
    readonly age: number;
  }[];
  /** Golden jackpot beams: the whole mall sees those. */
  readonly beams: readonly { readonly x: number; readonly y: number; readonly z: number }[];
}

/** Metres from you to the edge of the minimap. */
const REACH = 23;
/** The minimap is redrawn this often: every frame would be wasted work. */
const INTERVAL_MS = 50;

/**
 * Phase 9: the minimap in the corner: your floor around you, with store
 * names, workbenches and pings. It never shows other players: in a free for
 * all that would be a wallhack for everybody.
 */
export class Minimap {
  private readonly canvas = byId<HTMLCanvasElement>('hud-minimap');
  private readonly ctx = this.canvas.getContext('2d')!;
  rotate = false;
  private drawnAt = -Infinity;

  draw(painter: MapPainter, view: MapView, nowMs: number): void {
    if (nowMs - this.drawnAt < INTERVAL_MS) return;
    this.drawnAt = nowMs;
    const css = this.canvas.clientWidth;
    if (css === 0) return;
    const ratio = Math.min(window.devicePixelRatio, 2);
    const size = Math.round(css * ratio);
    if (this.canvas.width !== size) this.canvas.width = this.canvas.height = size;
    const { ctx } = this;
    const { layout } = painter;
    const floor = floorOf(layout, view.y);
    const map = painter.floor(floor);
    const zoom = size / 2 / REACH; // canvas pixels per metre
    const turn = this.rotate ? view.yaw : 0;
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const at = (x: number, z: number): [number, number] => {
      const dx = (x - view.x) * zoom;
      const dz = (z - view.z) * zoom;
      return [size / 2 + dx * cos - dz * sin, size / 2 + dx * sin + dz * cos];
    };

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#070a14';
    ctx.fillRect(0, 0, size, size);
    ctx.save();
    ctx.translate(size / 2, size / 2);
    ctx.rotate(turn);
    const k = zoom / painter.scale;
    const [px, py] = painter.toPicture(view.x, view.z);
    ctx.scale(k, k);
    ctx.drawImage(painter.picture(floor, view.secretKnown), -px, -py);
    ctx.restore();

    const near = (x: number, z: number, extra = 0) =>
      Math.abs(x - view.x) < REACH * 1.45 + extra && Math.abs(z - view.z) < REACH * 1.45 + extra;
    for (const p of map.places) {
      if (p.secret && !view.secretKnown) continue;
      // The name goes to the middle of the part of the place you can see.
      const x = clampMiddle(p.minX, p.maxX, view.x, REACH);
      const z = clampMiddle(p.minZ, p.maxZ, view.z, REACH);
      if (!near(x, z)) continue;
      // A sliver at the edge gets no name: there's no room for it, and it would
      // cover its neighbour's.
      const wide = Math.min(p.maxX, view.x + REACH) - Math.max(p.minX, view.x - REACH);
      const deep = Math.min(p.maxZ, view.z + REACH) - Math.max(p.minZ, view.z - REACH);
      if (wide < 7 || deep < 3) continue;
      const [lx, ly] = at(x, z);
      const room = (this.rotate ? 13 : Math.min(wide, 24)) * zoom * 0.96;
      // Whole words only: keep the text inside the frame.
      const keep = (v: number, half: number) => Math.max(half, Math.min(size - half, v));
      drawLabel(ctx, p.name, keep(lx, room / 2), keep(ly, 11 * ratio), 8.5 * ratio, p.color, room);
    }
    for (const icon of map.icons) {
      if (!near(icon.x, icon.z)) continue;
      const [ix, iy] = at(icon.x, icon.z);
      drawIcon(ctx, icon, ix, iy, 9 * ratio, turn);
    }

    for (const pulse of view.pulses) {
      if (floorOf(layout, pulse.y) !== floor) continue;
      const [x, y] = this.edge(at(pulse.x, pulse.z), size, 6 * ratio);
      ring(
        ctx,
        x,
        y,
        (4 + pulse.age * 9) * ratio,
        '#ff3ad0',
        Math.max(0, 1 - pulse.age / 3),
        ratio,
      );
    }
    const spot = (p: { x: number; y: number; z: number }, color: string, star = false) => {
      const [x, y] = this.edge(at(p.x, p.z), size, 8 * ratio);
      const level = floorOf(layout, p.y) - floor;
      ctx.beginPath();
      ctx.arc(x, y, (star ? 5 : 4) * ratio, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 1.5 * ratio;
      ctx.strokeStyle = '#0b1020';
      ctx.stroke();
      // On another floor: a small arrow says up or down.
      if (level !== 0)
        drawLabel(ctx, level > 0 ? '▲' : '▼', x, y - 9 * ratio, 8 * ratio, color, 99);
    };
    for (const beam of view.beams) spot(beam, '#ffd700', true);
    for (const mark of view.marks) spot(mark, mark.color);
    if (view.waypoint) spot(view.waypoint, '#ffffff');

    // Angle 0 = up = looking along -Z, and yaw turns the other way than the canvas.
    drawPlayerArrow(ctx, size / 2, size / 2, this.rotate ? 0 : -view.yaw, 7 * ratio, view.color);
  }

  /** Things outside the minimap stick to its edge. */
  private edge([x, y]: [number, number], size: number, margin: number): [number, number] {
    const half = size / 2 - margin;
    const dx = x - size / 2;
    const dy = y - size / 2;
    const over = Math.max(Math.abs(dx), Math.abs(dy)) / half;
    return over <= 1 ? [x, y] : [size / 2 + dx / over, size / 2 + dy / over];
  }
}

/** The middle of [min, max] ∩ [at - reach, at + reach]; the plain middle if they don't overlap. */
export function clampMiddle(min: number, max: number, at: number, reach: number): number {
  const lo = Math.max(min, at - reach);
  const hi = Math.min(max, at + reach);
  return lo < hi ? (lo + hi) / 2 : (min + max) / 2;
}

export function ring(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  alpha: number,
  width: number,
): void {
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2 * width;
  ctx.stroke();
  ctx.globalAlpha = 1;
}
