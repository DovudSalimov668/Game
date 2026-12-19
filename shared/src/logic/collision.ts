/**
 * Collision geometry for the mall, shared by the client (to predict your own movement) and
 * the server (to decide where you really are). Both must give identical answers, which is
 * why this lives in `shared/` and contains only plain math.
 *
 * The world is made of two kinds of shapes:
 *   - Box:  an axis-aligned box (walls, floors, shelves, railings). "Axis-aligned" means its
 *           edges follow the X/Y/Z axes, never rotated. That makes overlap tests a handful of
 *           comparisons, which matters when the server checks 8 players 30 times a second.
 *   - Ramp: a walkable slope (escalators). Its height rises linearly along one axis.
 *
 * Coordinates are in meters. Y is up.
 */

export interface Box {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export type RampAxis = 'x' | 'z';

export interface Ramp {
  /** Footprint on the ground plane. */
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** The axis the ramp climbs along. */
  axis: RampAxis;
  /** +1: the high end is at the max side of `axis`; -1: at the min side. */
  rise: 1 | -1;
  bottomY: number;
  topY: number;
}

export function makeBox(
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
): Box {
  if (!(minX < maxX && minY < maxY && minZ < maxZ)) {
    throw new RangeError(
      `makeBox: empty or inverted box (${minX},${minY},${minZ}) → (${maxX},${maxY},${maxZ})`,
    );
  }
  return { minX, minY, minZ, maxX, maxY, maxZ };
}

/**
 * True when two boxes overlap by more than `eps` on every axis. Boxes that merely touch
 * (a player standing on a floor) don't count as overlapping.
 */
export function boxesOverlap(a: Box, b: Box, eps = 1e-4): boolean {
  return (
    a.minX < b.maxX - eps &&
    a.maxX > b.minX + eps &&
    a.minY < b.maxY - eps &&
    a.maxY > b.minY + eps &&
    a.minZ < b.maxZ - eps &&
    a.maxZ > b.minZ + eps
  );
}

/** Height of the ramp surface at (x, z), or null when (x, z) is outside its footprint. */
export function rampHeightAt(ramp: Ramp, x: number, z: number): number | null {
  if (x < ramp.minX || x > ramp.maxX || z < ramp.minZ || z > ramp.maxZ) {
    return null;
  }
  const along = ramp.axis === 'x' ? x : z;
  const lo = ramp.axis === 'x' ? ramp.minX : ramp.minZ;
  const hi = ramp.axis === 'x' ? ramp.maxX : ramp.maxZ;
  let t = (along - lo) / (hi - lo);
  if (ramp.rise < 0) t = 1 - t;
  return ramp.bottomY + t * (ramp.topY - ramp.bottomY);
}

/**
 * All the static collision shapes of one mall, plus a spatial grid to find nearby boxes fast.
 *
 * Why a grid? The mall has around a thousand boxes. Testing all of them for every player
 * every physics step would waste most of the work on boxes 100 m away. The grid splits the
 * floor plan into 4 m × 4 m cells and remembers which boxes touch each cell, so a query only
 * looks at the few cells around the player.
 */
export class CollisionWorld {
  private readonly cells = new Map<number, number[]>();
  /** Per-box "already returned in this query" marker, so a box in many cells appears once. */
  private readonly stamps: Uint32Array;
  private stamp = 0;
  private readonly scratch: Box[] = [];

  constructor(
    readonly boxes: readonly Box[],
    readonly ramps: readonly Ramp[],
    private readonly cellSize = 4,
  ) {
    this.stamps = new Uint32Array(boxes.length);
    boxes.forEach((box, index) => {
      const x0 = this.cellCoord(box.minX);
      const x1 = this.cellCoord(box.maxX);
      const z0 = this.cellCoord(box.minZ);
      const z1 = this.cellCoord(box.maxZ);
      for (let cx = x0; cx <= x1; cx++) {
        for (let cz = z0; cz <= z1; cz++) {
          const key = cellKey(cx, cz);
          const list = this.cells.get(key);
          if (list) list.push(index);
          else this.cells.set(key, [index]);
        }
      }
    });
  }

  /**
   * Fills `out` with every box whose footprint overlaps the rectangle [minX,maxX]×[minZ,maxZ]
   * (touching counts). `out` is cleared first; passing a reused array avoids garbage.
   */
  queryBoxes(minX: number, minZ: number, maxX: number, maxZ: number, out: Box[]): Box[] {
    out.length = 0;
    this.stamp = (this.stamp + 1) >>> 0;
    if (this.stamp === 0) {
      // The 32-bit counter wrapped around (after ~4 billion queries): reset the markers.
      this.stamps.fill(0);
      this.stamp = 1;
    }
    const x0 = this.cellCoord(minX);
    const x1 = this.cellCoord(maxX);
    const z0 = this.cellCoord(minZ);
    const z1 = this.cellCoord(maxZ);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const list = this.cells.get(cellKey(cx, cz));
        if (!list) continue;
        for (const index of list) {
          if (this.stamps[index] === this.stamp) continue;
          this.stamps[index] = this.stamp;
          const box = this.boxes[index]!;
          if (box.minX <= maxX && box.maxX >= minX && box.minZ <= maxZ && box.maxZ >= minZ) {
            out.push(box);
          }
        }
      }
    }
    return out;
  }

  /** True when `box` overlaps any solid box (touching doesn't count). */
  overlapsAny(box: Box, eps = 1e-4): boolean {
    const candidates = this.queryBoxes(box.minX, box.minZ, box.maxX, box.maxZ, this.scratch);
    return candidates.some((other) => boxesOverlap(box, other, eps));
  }

  /**
   * The highest ramp surface at (x, z) whose height lies within [minY, maxY], or null.
   * There are only a handful of ramps (escalators), so a plain loop is fastest.
   */
  rampHeightUnder(x: number, z: number, minY: number, maxY: number): number | null {
    let best: number | null = null;
    for (const ramp of this.ramps) {
      const h = rampHeightAt(ramp, x, z);
      if (h !== null && h >= minY && h <= maxY && (best === null || h > best)) {
        best = h;
      }
    }
    return best;
  }

  private cellCoord(value: number): number {
    return Math.floor(value / this.cellSize);
  }
}

/** Packs two cell coordinates (±32k) into one number, a cheap Map key. */
function cellKey(cx: number, cz: number): number {
  return (cx + 32768) * 65536 + (cz + 32768);
}
