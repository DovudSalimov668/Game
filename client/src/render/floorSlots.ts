import type { MallLayout } from '@overclock/shared';

/**
 * The renderer keeps one bucket per floor. Floors start at -1 (the basement),
 * arrays start at 0, so every per-floor array uses a SLOT: 0 = the basement,
 * 1 = the ground floor, ..., the last one = the roof.
 */
export function slotCount(layout: MallLayout): number {
  return layout.floors - layout.minFloor + 1;
}

export function slotOfFloor(layout: MallLayout, floor: number): number {
  return floor - layout.minFloor;
}

/** The slot of a box whose bottom is at height `y`. */
export function slotAt(layout: MallLayout, y: number): number {
  const slot = Math.floor((y + 0.01) / layout.floorHeight) - layout.minFloor;
  return Math.max(0, Math.min(slotCount(layout) - 1, slot));
}
