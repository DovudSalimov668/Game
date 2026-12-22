import type { CollisionWorld } from './collisionWorld';
import type { Box } from './geometry';

/**
 * Ray vs boxes. Returns the distance to the first box hit along the ray, or
 * `maxDistance` if nothing is in the way.
 *
 * Used for the third-person camera (don't put the camera inside a wall), and
 * later for line of sight (name tags, robots seeing you) and hitscan weapons.
 *
 * Method: the "slab" test. A box is the overlap of three slabs (between minX
 * and maxX, minY and maxY, minZ and maxZ). For each axis we compute where the
 * ray enters and leaves that slab; the ray hits the box if the latest entry
 * comes before the earliest exit.
 */
export function raycastBoxes(
  world: CollisionWorld,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDistance: number,
  ignore?: (box: Box) => boolean,
): number {
  const length = Math.hypot(dx, dy, dz);
  if (length < 1e-9) return maxDistance;
  dx /= length;
  dy /= length;
  dz /= length;
  const ex = ox + dx * maxDistance;
  const ez = oz + dz * maxDistance;
  const area = {
    minX: Math.min(ox, ex),
    minZ: Math.min(oz, ez),
    maxX: Math.max(ox, ex),
    maxZ: Math.max(oz, ez),
  };
  let nearest = maxDistance;
  for (const box of world.queryBoxes(area, scratch)) {
    if (ignore?.(box)) continue;
    const t = rayBox(ox, oy, oz, dx, dy, dz, box);
    if (t !== null && t < nearest) nearest = t;
  }
  return nearest;
}

const scratch: Box[] = [];

/** Distance along a normalized ray to `box`, or null if missed. Starting inside counts as 0. */
export function rayBox(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  box: Box,
): number | null {
  let tMin = 0;
  let tMax = Infinity;
  const axes: [number, number, number, number][] = [
    [ox, dx, box.minX, box.maxX],
    [oy, dy, box.minY, box.maxY],
    [oz, dz, box.minZ, box.maxZ],
  ];
  for (const [origin, dir, min, max] of axes) {
    if (Math.abs(dir) < 1e-12) {
      // Parallel to this slab: miss unless the origin is already between its walls.
      if (origin < min || origin > max) return null;
      continue;
    }
    let t1 = (min - origin) / dir;
    let t2 = (max - origin) / dir;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }
  return tMin;
}
