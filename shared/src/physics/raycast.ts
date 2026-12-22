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
  // The mall has five floors on top of each other, and the grid only knows X
  // and Z: skip everything above or below the ray before doing real math.
  const ey = oy + dy * maxDistance;
  const minY = Math.min(oy, ey);
  const maxY = Math.max(oy, ey);
  let nearest = maxDistance;
  for (const box of world.queryBoxes(area, scratch)) {
    if (box.minY > maxY || box.maxY < minY) continue;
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
  // Written out per axis instead of looping over an array of axes: this runs
  // tens of thousands of times per second, and arrays would be garbage.
  let tMin = 0;
  let tMax = Infinity;
  if (Math.abs(dx) < 1e-12) {
    // Parallel to this slab: miss unless the origin is already between its walls.
    if (ox < box.minX || ox > box.maxX) return null;
  } else {
    const a = (box.minX - ox) / dx;
    const b = (box.maxX - ox) / dx;
    tMin = Math.max(tMin, Math.min(a, b));
    tMax = Math.min(tMax, Math.max(a, b));
    if (tMin > tMax) return null;
  }
  if (Math.abs(dy) < 1e-12) {
    if (oy < box.minY || oy > box.maxY) return null;
  } else {
    const a = (box.minY - oy) / dy;
    const b = (box.maxY - oy) / dy;
    tMin = Math.max(tMin, Math.min(a, b));
    tMax = Math.min(tMax, Math.max(a, b));
    if (tMin > tMax) return null;
  }
  if (Math.abs(dz) < 1e-12) {
    if (oz < box.minZ || oz > box.maxZ) return null;
  } else {
    const a = (box.minZ - oz) / dz;
    const b = (box.maxZ - oz) / dz;
    tMin = Math.max(tMin, Math.min(a, b));
    tMax = Math.min(tMax, Math.max(a, b));
    if (tMin > tMax) return null;
  }
  return tMin;
}
