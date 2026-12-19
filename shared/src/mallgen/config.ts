/**
 * Mall dimensions (meters). Phase 1 builds 2 floors. Phase 8 expands to 4 floors plus a
 * basement, which is why the code always loops over `floorCount` instead of hard-coding
 * "ground" and "upper".
 *
 * Top view of one floor (X to the right, Z down):
 *
 *   z=-27 ┌──────────────────────────────────────────────────────────────┐
 *         │ store │ store │ store │  store  │ store │ store │ store │ ... │  south row
 *   z=-9  ├────[door]────────────────────────────────────────[door]───────┤
 *         │            corridor          ┌────atrium────┐                 │
 *         │  kiosk  planter  bench       │  escalators  │    planter      │
 *         │                              └──────────────┘                 │
 *   z=+9  ├────[door]────────────────────────────────────────[door]───────┤
 *         │ store │ store │ store │  store  │ store │ store │ store │ ... │  north row
 *   z=+27 └──────────────────────────────────────────────────────────────┘
 *        x=-70                            x=0                           x=+70
 */
export const MALL = {
  floorCount: 2,
  /** Floor-to-floor height. Malls have tall ceilings, which also makes the atrium dramatic. */
  floorHeight: 6,
  slabThickness: 0.4,
  halfLength: 70,
  corridorHalfWidth: 9,
  storeDepth: 18,
  wallThickness: 0.3,
  /** The atrium void: open from the ground floor up to the skylight. */
  atrium: { halfX: 16, halfZ: 5.5 },
  railingHeight: 1.1,
  railingThickness: 0.1,
  doorWidth: 5,
  /** Height of the glass storefront; the sign band (header) sits above it. */
  storefrontHeight: 3.6,
  storeWidth: { min: 12, max: 20 },
  closedStoreChance: 0.2,
  escalator: {
    treadWidth: 1.2,
    balustradeWidth: 0.2,
    /** Real escalators climb at 30°. */
    slopeDegrees: 30,
    /** Flat plate at the bottom (visual). */
    landingLength: 1.2,
    /** Collision segments for the side rails and the solid body underneath. */
    segments: 12,
    railHeight: 1.0,
    /** Distance of each escalator's center line from the atrium's center line (z = 0). */
    laneOffset: 1.0,
  },
} as const;

export const MALL_HALF_DEPTH = MALL.corridorHalfWidth + MALL.storeDepth;

/** Y of the walkable surface of a floor (0 = ground floor). */
export function floorY(floor: number): number {
  return floor * MALL.floorHeight;
}

/** Y of the ceiling above a floor (the underside of the next slab). */
export function ceilingY(floor: number): number {
  return (floor + 1) * MALL.floorHeight - MALL.slabThickness;
}

/** Which floor a height belongs to (feet y). A player halfway up an escalator counts as the lower floor until near the top. */
export function floorAtHeight(y: number): number {
  const floor = Math.floor((y + 1) / MALL.floorHeight);
  return Math.min(MALL.floorCount - 1, Math.max(0, floor));
}
