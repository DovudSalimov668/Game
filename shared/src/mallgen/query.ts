import { floorAtHeight } from './config';
import { rectContainsPoint } from './rects';
import type { MallLayout, StoreLayout } from './types';

/** The store whose interior contains the point, or null when in a corridor. */
export function storeAt(layout: MallLayout, x: number, y: number, z: number): StoreLayout | null {
  const floor = floorAtHeight(y);
  return (
    layout.stores.find((s) => s.floor === floor && rectContainsPoint(s.interior, x, z)) ?? null
  );
}
