import { MallWorld } from './elevator';
import type { MallLayout } from './types';

export * from './generateMall';
export * from './elevator';
export { INFO_BOARD } from './furniture';
export { floorLabel } from './vertical';
export { SEALED_BOX } from './builder';
export * from './places';
export type * from './types';

/** Builds the collision world of a generated mall: solids, ramps, elevators and doors. */
export function buildCollisionWorld(layout: MallLayout): MallWorld {
  return new MallWorld(layout);
}
