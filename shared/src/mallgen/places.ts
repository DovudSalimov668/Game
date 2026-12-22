import type { Area, AreaKind, MallLayout, Store } from './types';

/** Small lookups on a finished layout, used by the HUD, the robots and combat. */

/** The floor someone with their feet at height `y` is on (-1 = the basement). */
export function floorOf(layout: MallLayout, y: number): number {
  const floor = Math.floor((y + 0.5) / layout.floorHeight);
  return Math.max(layout.minFloor, Math.min(layout.floors - 1, floor));
}

export function areaOf(layout: MallLayout, kind: AreaKind): Area {
  const area = layout.areas.find((a) => a.kind === kind);
  if (!area) throw new Error(`This mall has no ${kind}`);
  return area;
}

/** The store or area at a point, or null in the concourse. */
export function placeAt(layout: MallLayout, x: number, y: number, z: number): Store | Area | null {
  const floor = floorOf(layout, y);
  const inside = (p: Store | Area) =>
    p.floor === floor && x > p.minX && x < p.maxX && z > p.minZ && z < p.maxZ;
  // Small areas are listed before the big ones they lie in.
  return layout.stores.find(inside) ?? layout.areas.find(inside) ?? null;
}

/** Close enough to the atrium to see other floors through it. */
export function nearAtrium(layout: MallLayout, x: number, z: number, margin = 8): boolean {
  const a = layout.atrium;
  return x > a.minX - margin && x < a.maxX + margin && z > a.minZ - margin && z < a.maxZ + margin;
}

/**
 * Could someone at a see someone at b, judging by floors alone? One floor
 * apart: maybe (escalators, stairs). More than that: only through the atrium.
 * The server uses it to decide what NOT to send you: positions that never
 * reach your browser can't be read by a wallhack.
 */
export function canShareView(
  layout: MallLayout,
  a: { readonly x: number; readonly y: number; readonly z: number },
  b: { readonly x: number; readonly y: number; readonly z: number },
): boolean {
  const fa = floorOf(layout, a.y);
  const fb = floorOf(layout, b.y);
  if (Math.abs(fa - fb) <= 1) return true;
  if (fa < 0 || fb < 0) return false; // the basement has no atrium
  return nearAtrium(layout, a.x, a.z) && nearAtrium(layout, b.x, b.z);
}
