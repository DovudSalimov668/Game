/** Sizes of the mall, in metres. Changing one changes every mall. */
export const MALL = {
  WIDTH: 140,
  DEPTH: 70,
  /** Shopping floors above the basement: ground, 1, 2, 3 (Phase 8). */
  FLOORS: 4,
  /** The basement (Phase 8). */
  MIN_FLOOR: -1,
  FLOOR_HEIGHT: 5,
  SLAB: 0.3,
  STORE_DEPTH: 20,
  WALL: 0.3,
  /** Shop window/door height; the dark sign band is above it. */
  STOREFRONT_HEIGHT: 3.2,
  ATRIUM_DEPTH: 14,
  /** Horizontal length of an escalator: 5 m rise at ~30 degrees = 5 × √3. */
  ESCALATOR_RUN: 8.66,
  ESCALATOR_LANE: 1.4,
  ESCALATOR_PANEL: 0.15,
  RAIL_HEIGHT: 1.1,
  /** Gap between a shelf face and the middle of an item standing in front of it. */
  LOOT_FACE_OFFSET: 0.24,
  /** Spacing of loot candidates along a shelf. */
  LOOT_SPACING: 1.6,
  /** Fusion Workbench table size (Phase 4). */
  WORKBENCH_LENGTH: 2,
  WORKBENCH_DEPTH: 0.9,
  WORKBENCH_HEIGHT: 0.95,
  /** The food court takes this part of a store row (Phase 8). */
  FOOD_COURT_FLOOR: 2,
  FOOD_COURT_HALF: 20,
} as const;
