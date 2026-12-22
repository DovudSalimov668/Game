import type { Box, Rect } from './geometry';

/**
 * A walkable slope, used for escalators (and later stairs). Not a solid: you
 * stand ON it, and solid side panels stop you from walking under or off it.
 */
export interface Ramp extends Rect {
  /** Height at the low end. */
  readonly lowY: number;
  /** Height at the high end. */
  readonly highY: number;
  /** The axis the ramp climbs along. */
  readonly axis: 'x' | 'z';
  /** +1: height grows as the coordinate grows. -1: height grows as it shrinks. */
  readonly ascending: 1 | -1;
  /** Phase 8: how it's drawn, and how robots use it. Default: escalator. */
  readonly kind?: 'escalator' | 'stairs';
}

/** Height of the ramp surface at (x, z). Only meaningful inside the ramp's rectangle. */
export function rampHeightAt(ramp: Ramp, x: number, z: number): number {
  const t =
    ramp.axis === 'x'
      ? (x - ramp.minX) / (ramp.maxX - ramp.minX)
      : (z - ramp.minZ) / (ramp.maxZ - ramp.minZ);
  const clamped = Math.max(0, Math.min(1, t));
  const along = ramp.ascending === 1 ? clamped : 1 - clamped;
  return ramp.lowY + along * (ramp.highY - ramp.lowY);
}

/**
 * All the solid boxes and ramps of a level, organised for fast lookups.
 *
 * Checking the player against every one of ~600 boxes each step would work,
 * but in Phase 2 the server does this for up to 8 players and many robots.
 * So we use a "uniform grid" broadphase: the floor plan is cut into 8 m cells,
 * each cell remembers which boxes touch it, and a query only looks at the few
 * boxes in the cells around the player.
 */
export class CollisionWorld {
  readonly boxes: readonly Box[];
  readonly ramps: readonly Ramp[];
  /**
   * Phase 8: the moment (server clock, ms) the moving parts are looked at.
   * A plain CollisionWorld has none; MallWorld has elevators and doors.
   */
  time = 0;
  private readonly cellSize: number;
  private readonly cells = new Map<number, number[]>();
  /** stamp[i] === queryId means box i was already returned by the current query. */
  private readonly stamp: Uint32Array;
  private queryId = 0;

  constructor(boxes: readonly Box[], ramps: readonly Ramp[] = [], cellSize = 8) {
    this.boxes = boxes;
    this.ramps = ramps;
    this.cellSize = cellSize;
    this.stamp = new Uint32Array(boxes.length);
    boxes.forEach((box, index) => {
      this.forEachCell(box, (key) => {
        const list = this.cells.get(key);
        if (list) list.push(index);
        else this.cells.set(key, [index]);
      });
    });
  }

  /**
   * Phase 8: the height of a moving platform someone at (x, y, z) stands on,
   * or null. A plain world has none; MallWorld answers for its elevators.
   */
  carry(_x: number, _y: number, _z: number): number | null {
    return null;
  }

  /** Fills `out` with every box whose X/Z footprint may touch `area`. Returns `out`. */
  queryBoxes(area: Rect, out: Box[]): Box[] {
    out.length = 0;
    this.queryId++;
    this.forEachCell(area, (key) => {
      const list = this.cells.get(key);
      if (!list) return;
      for (const index of list) {
        if (this.stamp[index] === this.queryId) continue;
        this.stamp[index] = this.queryId;
        out.push(this.boxes[index]!);
      }
    });
    return out;
  }

  /** Fills `out` with the ramps whose rectangle contains the point (x, z). */
  rampsAt(x: number, z: number, out: Ramp[]): Ramp[] {
    out.length = 0;
    for (const ramp of this.ramps) {
      if (x >= ramp.minX && x <= ramp.maxX && z >= ramp.minZ && z <= ramp.maxZ) out.push(ramp);
    }
    return out;
  }

  private forEachCell(area: Rect, visit: (key: number) => void): void {
    const x0 = Math.floor(area.minX / this.cellSize);
    const x1 = Math.floor(area.maxX / this.cellSize);
    const z0 = Math.floor(area.minZ / this.cellSize);
    const z1 = Math.floor(area.maxZ / this.cellSize);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        // Pack two small integers into one number key (faster than a string key).
        visit((cx + 32768) * 65536 + (cz + 32768));
      }
    }
  }
}
