import type { Ramp } from '../physics/collisionWorld';
import type { Box, Rect } from '../physics/geometry';

/** What a solid is (used for gameplay rules later, e.g. loot spawns on shelves). */
export type SolidKind =
  | 'slab'
  | 'wall'
  | 'storefront'
  | 'glass'
  | 'shelf'
  | 'counter'
  | 'pillar'
  | 'rail'
  | 'escalator'
  | 'kiosk'
  | 'bench'
  | 'planter'
  | 'fountain'
  | 'workbench';

/** How a box is drawn. The client maps each id to one Three.js material. */
export type MaterialId =
  | 'floor'
  | 'concrete'
  | 'paint'
  | 'glass'
  | 'metal'
  | 'dark'
  | 'wood'
  | 'plant'
  | 'shelf'
  | 'water'
  | 'light';

/** A box you collide with. */
export interface Solid extends Box {
  readonly kind: SolidKind;
  readonly material: MaterialId;
  /** Tint (CSS hex). White = untinted. */
  readonly color: string;
  /** Collision-only boxes (e.g. escalator side panels drawn as slopes instead). */
  readonly hidden?: boolean;
}

/** A box that is only drawn, never collided with (light panels, water, plants). */
export interface Decor extends Box {
  readonly material: MaterialId;
  readonly color: string;
}

export type ZoneId =
  | 'pc'
  | 'mobile'
  | 'solar'
  | 'appliances'
  | 'repair'
  | 'arcade'
  | 'audio'
  | 'drones'
  | 'supermarket';

/** Loot tables: every store zone, plus the food stalls (the concourse kiosks). */
export type LootZoneId = ZoneId | 'foodcourt';

/**
 * A place where the server may put an item (Phase 3). `x, y, z` is where the
 * bottom of the item rests. Items sit just in front of a shelf face (as if on
 * a shelf board), or on top of a counter or kiosk.
 */
export interface LootSpot {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly floor: number;
  readonly zone: LootZoneId;
  readonly surface: 'shelf' | 'counter' | 'kiosk';
}

export interface Store extends Rect {
  readonly id: string;
  readonly name: string;
  readonly zone: ZoneId;
  readonly floor: number;
  /** Which side of the concourse the store is on; the shop window faces the other way. */
  readonly side: 'north' | 'south';
  readonly doorMinX: number;
  readonly doorMaxX: number;
}

/** A neon store sign, a flat panel facing +Z or -Z. */
export interface Sign {
  readonly text: string;
  readonly color: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly width: number;
  readonly height: number;
  /** Direction the readable side faces along Z. */
  readonly facing: 1 | -1;
}

export interface SpawnPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

/**
 * A Fusion Workbench (Phase 4): a table you walk up to and press F. The box is
 * also a solid (kind "workbench"), so you can't walk through it.
 */
export interface Workbench extends Box {
  readonly id: number;
  readonly floor: number;
  /** Center of the table top, where the sparks and the jackpot beam appear. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Where it stands: the atrium, or the id of the repair shop it's in. */
  readonly place: string;
}

export interface MallLayout {
  readonly seed: string;
  readonly width: number;
  readonly depth: number;
  readonly floorHeight: number;
  readonly floors: number;
  readonly atrium: Rect;
  readonly solids: readonly Solid[];
  readonly decor: readonly Decor[];
  readonly ramps: readonly Ramp[];
  readonly stores: readonly Store[];
  readonly signs: readonly Sign[];
  readonly spawnPoints: readonly SpawnPoint[];
  readonly lootSpots: readonly LootSpot[];
  readonly workbenches: readonly Workbench[];
}
