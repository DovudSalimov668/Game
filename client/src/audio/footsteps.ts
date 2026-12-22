import { placeAt, floorOf, rampHeightAt, type MallLayout } from '@overclock/shared';

/** What you walk on: decides how a footstep sounds. */
export type Surface = 'tile' | 'carpet' | 'concrete' | 'metal' | 'wood';

/** Shops with a soft floor. */
const CARPET = new Set(['arcade', 'audio', 'mobile']);

export function surfaceAt(layout: MallLayout, x: number, y: number, z: number): Surface {
  for (const e of layout.elevators)
    if (x > e.minX && x < e.maxX && z > e.minZ && z < e.maxZ) return 'metal';
  for (const r of layout.ramps) {
    if (x < r.minX || x > r.maxX || z < r.minZ || z > r.maxZ) continue;
    if (Math.abs(rampHeightAt(r, x, z) - y) < 0.4)
      return r.kind === 'stairs' ? 'concrete' : 'metal';
  }
  const floor = floorOf(layout, y);
  // Standing on something: a table, a tapchan, a crate.
  if (y - floor * layout.floorHeight > 0.3) return 'wood';
  const place = placeAt(layout, x, y, z);
  if (place && 'kind' in place) {
    if (place.kind === 'foodcourt') return 'wood';
    if (place.kind === 'serverroom') return 'metal';
  }
  if (floor < 0) return 'concrete';
  return place && 'zone' in place && CARPET.has(place.zone) ? 'carpet' : 'tile';
}

/**
 * Decides WHEN a foot hits the floor. Steps depend on the distance walked, not
 * on time, so they always match the speed: standing still is silent, and
 * sprinting gives longer strides, exactly like the walk animation.
 */
export class StepTimer {
  private walked = 0;
  private wasGrounded = true;

  /** Call every frame. Returns what to play: a step, a landing, or nothing. */
  update(dt: number, speed: number, grounded: boolean): 'step' | 'land' | null {
    const landed = grounded && !this.wasGrounded;
    this.wasGrounded = grounded;
    if (landed) {
      this.walked = 0;
      return 'land';
    }
    if (!grounded || speed < 0.4) {
      // The first step comes soon after you start walking.
      this.walked = 0.6;
      return null;
    }
    this.walked += speed * dt;
    const stride = 0.9 + speed * 0.19;
    if (this.walked < stride) return null;
    this.walked %= stride;
    return 'step';
  }
}

/** How far away a footstep can be heard, metres: sneaking pays off. */
export function stepRange(speed: number, crouching: boolean): number {
  if (crouching) return 4;
  return speed > 5.5 ? 24 : 13;
}
