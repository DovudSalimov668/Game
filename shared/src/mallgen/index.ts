import { CollisionWorld } from '../physics/collisionWorld';
import type { MallLayout } from './types';

export * from './generateMall';
export type * from './types';

/** Builds the collision world (solids + escalator ramps) for a generated mall. */
export function buildCollisionWorld(layout: MallLayout): CollisionWorld {
  return new CollisionWorld(layout.solids, layout.ramps);
}
