/** Axis-aligned rectangles on the floor plan (the X/Z plane). */
export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export function rect(minX: number, maxX: number, minZ: number, maxZ: number): Rect {
  return { minX, maxX, minZ, maxZ };
}

export function rectContainsPoint(r: Rect, x: number, z: number): boolean {
  return x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
}

function intersect(a: Rect, b: Rect): Rect | null {
  const r = {
    minX: Math.max(a.minX, b.minX),
    maxX: Math.min(a.maxX, b.maxX),
    minZ: Math.max(a.minZ, b.minZ),
    maxZ: Math.min(a.maxZ, b.maxZ),
  };
  return r.minX < r.maxX && r.minZ < r.maxZ ? r : null;
}

/**
 * Returns `base` with `holes` cut out, as a small set of non-overlapping rectangles.
 * Used for floor slabs: the full floor minus the atrium void (and, later, stairwells).
 *
 * Method: every hole edge becomes a grid line, which splits `base` into cells. Cells inside a
 * hole are dropped, and the rest are merged back into as few rectangles as possible: first
 * along each row, then rows with the same span are stacked.
 */
export function subtractRects(base: Rect, holes: readonly Rect[]): Rect[] {
  const clipped = holes.map((h) => intersect(base, h)).filter((h): h is Rect => h !== null);
  const xs = uniqueSorted([base.minX, base.maxX, ...clipped.flatMap((h) => [h.minX, h.maxX])]);
  const zs = uniqueSorted([base.minZ, base.maxZ, ...clipped.flatMap((h) => [h.minZ, h.maxZ])]);

  const rows: Rect[][] = [];
  for (let j = 0; j < zs.length - 1; j++) {
    const z0 = zs[j]!;
    const z1 = zs[j + 1]!;
    const row: Rect[] = [];
    for (let i = 0; i < xs.length - 1; i++) {
      const x0 = xs[i]!;
      const x1 = xs[i + 1]!;
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      if (clipped.some((h) => rectContainsPoint(h, cx, cz))) continue;
      const last = row[row.length - 1];
      if (last && last.maxX === x0) last.maxX = x1;
      else row.push(rect(x0, x1, z0, z1));
    }
    rows.push(row);
  }

  // Stack rows: a rectangle continues downward while the next row has the same X span.
  const result: Rect[] = [];
  const open: Rect[] = [];
  for (const row of rows) {
    const stillOpen: Rect[] = [];
    for (const r of row) {
      const above = open.find((o) => o.minX === r.minX && o.maxX === r.maxX && o.maxZ === r.minZ);
      if (above) {
        above.maxZ = r.maxZ;
        stillOpen.push(above);
      } else {
        stillOpen.push(r);
      }
    }
    for (const o of open) if (!stillOpen.includes(o)) result.push(o);
    open.length = 0;
    open.push(...stillOpen);
  }
  result.push(...open);
  return result;
}

function uniqueSorted(values: number[]): number[] {
  return [...new Set(values)].sort((a, b) => a - b);
}
