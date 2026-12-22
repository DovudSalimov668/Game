/**
 * Basic geometry used by collision and the mall generator.
 *
 * Coordinate system (same as Three.js): Y is up, X is east, Z is south.
 * Units are meters. All boxes are axis-aligned (AABB): their edges follow the
 * X/Y/Z axes. A mall is mostly rectangles, so AABBs fit it well and the math
 * stays simple and fast.
 */

/** A rectangle on the ground plane (X/Z). */
export interface Rect {
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
}

/** An axis-aligned box in 3D. */
export interface Box extends Rect {
  readonly minY: number;
  readonly maxY: number;
}

export function makeRect(minX: number, minZ: number, maxX: number, maxZ: number): Rect {
  return { minX, minZ, maxX, maxZ };
}

export function makeBox(
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
): Box {
  return { minX, minY, minZ, maxX, maxY, maxZ };
}

/** Grows (or shrinks, with a negative margin) a rectangle on every side. */
export function expandRect(r: Rect, margin: number): Rect {
  return makeRect(r.minX - margin, r.minZ - margin, r.maxX + margin, r.maxZ + margin);
}

/** True if the two rectangles overlap with a positive area (touching edges don't count). */
export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
}

export function rectContainsPoint(r: Rect, x: number, z: number): boolean {
  return x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;
}

/**
 * True if a circle (the player's footprint) overlaps the rectangle.
 * We find the point of the rectangle closest to the circle's center and check
 * whether it is closer than the radius. Strict `<`: just touching is not overlapping.
 */
export function circleOverlapsRect(cx: number, cz: number, radius: number, r: Rect): boolean {
  const nearestX = Math.max(r.minX, Math.min(cx, r.maxX));
  const nearestZ = Math.max(r.minZ, Math.min(cz, r.maxZ));
  const dx = cx - nearestX;
  const dz = cz - nearestZ;
  return dx * dx + dz * dz < radius * radius;
}

/**
 * Cuts holes out of a rectangle and returns the remaining area as rectangles.
 * Used for floors with openings (the atrium) and railings with gaps.
 *
 * Method: draw a grid line at every hole edge, which splits the base into
 * cells. Drop the cells inside a hole, then merge neighbouring cells back into
 * as few rectangles as possible (fewer boxes = cheaper collision and rendering).
 */
export function subtractRects(base: Rect, holes: readonly Rect[]): Rect[] {
  const clipped = holes
    .map((h) =>
      makeRect(
        Math.max(h.minX, base.minX),
        Math.max(h.minZ, base.minZ),
        Math.min(h.maxX, base.maxX),
        Math.min(h.maxZ, base.maxZ),
      ),
    )
    .filter((h) => h.maxX > h.minX && h.maxZ > h.minZ);
  if (clipped.length === 0) return [base];

  const xs = uniqueSorted([base.minX, base.maxX, ...clipped.flatMap((h) => [h.minX, h.maxX])]);
  const zs = uniqueSorted([base.minZ, base.maxZ, ...clipped.flatMap((h) => [h.minZ, h.maxZ])]);

  // 1) Merge kept cells horizontally inside each Z band.
  const rows: Rect[][] = [];
  for (let j = 0; j < zs.length - 1; j++) {
    const z0 = zs[j]!;
    const z1 = zs[j + 1]!;
    const row: Rect[] = [];
    let runStart: number | null = null;
    for (let i = 0; i < xs.length - 1; i++) {
      const x0 = xs[i]!;
      const x1 = xs[i + 1]!;
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      const inHole = clipped.some((h) => cx > h.minX && cx < h.maxX && cz > h.minZ && cz < h.maxZ);
      if (!inHole && runStart === null) runStart = x0;
      if (inHole && runStart !== null) {
        row.push(makeRect(runStart, z0, x0, z1));
        runStart = null;
      }
    }
    if (runStart !== null) row.push(makeRect(runStart, z0, xs[xs.length - 1]!, z1));
    rows.push(row);
  }

  // 2) Merge identical X spans of consecutive rows vertically.
  const result: Rect[] = [];
  let open: Rect[] = [];
  for (const row of rows) {
    const nextOpen: Rect[] = [];
    for (const piece of row) {
      const above = open.find(
        (o) => o.minX === piece.minX && o.maxX === piece.maxX && o.maxZ === piece.minZ,
      );
      if (above) {
        open = open.filter((o) => o !== above);
        nextOpen.push(makeRect(above.minX, above.minZ, above.maxX, piece.maxZ));
      } else {
        nextOpen.push(piece);
      }
    }
    result.push(...open);
    open = nextOpen;
  }
  result.push(...open);
  return result;
}

/** Splits the 1D range [min, max] into the parts not covered by `gaps`. */
export function subtractRanges(
  min: number,
  max: number,
  gaps: readonly (readonly [number, number])[],
): [number, number][] {
  let pieces: [number, number][] = [[min, max]];
  for (const [g0, g1] of gaps) {
    const next: [number, number][] = [];
    for (const [a, b] of pieces) {
      if (g1 <= a || g0 >= b) {
        next.push([a, b]);
        continue;
      }
      if (g0 > a) next.push([a, g0]);
      if (g1 < b) next.push([g1, b]);
    }
    pieces = next;
  }
  return pieces.filter(([a, b]) => b - a > 1e-6);
}

function uniqueSorted(values: number[]): number[] {
  return [...new Set(values)].sort((a, b) => a - b);
}
