import type { MallLayout, Workbench } from '../mallgen/types';

/**
 * Fusion Workbenches (Phase 4): who is close enough to use one.
 * Used by the client to show "[F] Fusion Workbench" and by the SERVER to
 * check every fusion, disassembly and reroll. Like pickups, the server allows
 * a little extra distance because its copy of you can lag a few cm behind.
 */

/** How far from the edge of the table you can stand and still use it (metres). */
export const WORKBENCH_RANGE = 1.8;

/** Extra metres the server allows, and how far you may wander while fusing. */
export const WORKBENCH_SERVER_SLACK = 0.4;
export const WORKBENCH_LEAVE_RANGE = 3.5;

/** Horizontal distance from (x, z) to the table's footprint; 0 if you're above it. */
export function distanceToWorkbench(bench: Workbench, x: number, z: number): number {
  const dx = Math.max(bench.minX - x, 0, x - bench.maxX);
  const dz = Math.max(bench.minZ - z, 0, z - bench.maxZ);
  return Math.hypot(dx, dz);
}

/** True if feet at (x, y, z) are on the bench's floor (not the floor above or below). */
export function onWorkbenchFloor(bench: Workbench, y: number): boolean {
  return y > bench.minY - 1 && y < bench.minY + 1.5;
}

/** The closest workbench within `range` of the player's feet, if any. */
export function nearestWorkbench(
  layout: MallLayout,
  x: number,
  y: number,
  z: number,
  range = WORKBENCH_RANGE,
): Workbench | undefined {
  let best: Workbench | undefined;
  let bestDistance = Infinity;
  for (const bench of layout.workbenches) {
    if (!onWorkbenchFloor(bench, y)) continue;
    const d = distanceToWorkbench(bench, x, z);
    if (d <= range && d < bestDistance) {
      best = bench;
      bestDistance = d;
    }
  }
  return best;
}
