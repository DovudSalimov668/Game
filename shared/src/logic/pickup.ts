import { PICKUP_RANGE } from '../constants';
import type { Solid } from '../mallgen/types';
import type { CollisionWorld } from '../physics/collisionWorld';
import type { Box } from '../physics/geometry';
import { raycastBoxes } from '../physics/raycast';

/**
 * The server allows this much extra reach. Your browser shows the prompt using
 * where IT thinks you are; the server's copy of you can be a few centimetres
 * behind (your last inputs are still on the way). Without a little slack, a
 * press at the very edge of the range would silently do nothing.
 */
export const PICKUP_SERVER_SLACK = 0.35;

/** Items are aimed at / checked at this height above where they rest. */
export const ITEM_CENTER_HEIGHT = 0.16;

/** Invisible "player clip" boxes must not block your hand, only your body. */
const ignoreHidden = (box: Box): boolean => (box as Partial<Solid>).hidden === true;

/**
 * Can someone whose eyes are at (ex, ey, ez) grab an item resting at
 * (x, y, z)? Two checks, done by the server on every pickup (the client runs
 * the same check only to decide whether to show the "[E] Pick up" prompt):
 *  1. distance: within PICKUP_RANGE of the eyes,
 *  2. line of sight: no wall, shelf or window between the eyes and the item,
 *     so nobody can grab loot through a wall or a closed shop window.
 */
export function canReachItem(
  world: CollisionWorld,
  ex: number,
  ey: number,
  ez: number,
  x: number,
  y: number,
  z: number,
  extraRange = 0,
): boolean {
  const cx = x;
  const cy = y + ITEM_CENTER_HEIGHT;
  const cz = z;
  const dx = cx - ex;
  const dy = cy - ey;
  const dz = cz - ez;
  const distance = Math.hypot(dx, dy, dz);
  if (!(distance <= PICKUP_RANGE + extraRange)) return false;
  if (distance < 0.05) return true;
  // Stop just short of the item: it may touch the shelf it stands on.
  const reach = distance - 0.12;
  return raycastBoxes(world, ex, ey, ez, dx, dy, dz, reach, ignoreHidden) >= reach - 1e-6;
}
