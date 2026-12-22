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
  | 'workbench'
  // Phase 8
  | 'shaft'
  | 'stairs'
  | 'sealedbox'
  | 'car'
  | 'forklift'
  | 'pallet'
  | 'rack'
  | 'server'
  | 'foodcounter'
  | 'tandoor'
  | 'kazan'
  | 'grill'
  | 'tapchan'
  | 'table'
  | 'seat'
  | 'locker'
  // Phase 10
  | 'infoboard';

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

/**
 * Loot tables: every store zone, the food stalls (the concourse kiosks), and
 * the Phase 8 places: each food court counter, the warehouse and the Server Room.
 */
export type LootZoneId =
  | ZoneId
  | 'foodcourt'
  | 'tandoor'
  | 'kazan'
  | 'grill'
  | 'noodles'
  | 'chaikhana'
  | 'warehouse'
  | 'serverroom';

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

/** Any rectangle on one floor. */
export interface Place extends Rect {
  readonly floor: number;
}

export type AreaKind = 'foodcourt' | 'parking' | 'warehouse' | 'lair' | 'serverroom';

/** Phase 8: a big named place that isn't a store (the food court, the warehouse...). */
export interface Area extends Place {
  readonly kind: AreaKind;
  readonly name: string;
}

/**
 * Phase 8: an elevator. It has no state of its own: where it is follows from
 * the server clock (see elevator.ts), so it never has to be sent.
 */
export interface Elevator extends Rect {
  readonly id: number;
  /** The rectangle is the cabin. The door is on this side of it, along Z. */
  readonly doorSide: 1 | -1;
  readonly doorMinX: number;
  readonly doorMaxX: number;
  readonly minFloor: number;
  readonly maxFloor: number;
  /** Shifts its timetable, so the two elevators aren't in sync. */
  readonly phaseMs: number;
}

/** Phase 8: one flight of stairs between two floors, for the robots' map. */
export interface StairLink {
  readonly fromFloor: number;
  readonly toFloor: number;
  /** Points to walk through, bottom to top (including both landings). */
  readonly via: readonly { readonly x: number; readonly z: number }[];
}

/** Phase 8: a sealed box: hold E for 2 s to open it. The box is also a solid. */
export interface SealedBox extends Box {
  readonly id: number;
  readonly floor: number;
  readonly zone: LootZoneId;
}

/** Phase 8: the hidden door of the Server Room. */
export interface SecretDoor extends Box {
  readonly floor: number;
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
  /** Direction the readable side faces along Z (or along X with `axis: 'x'`). */
  readonly facing: 1 | -1;
  /** Phase 8: signs above escalators face along the concourse. Default 'z'. */
  readonly axis?: 'x' | 'z';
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

/** Phase 10: a standing "you are here" board with the map of its floor. */
export interface InfoBoard {
  readonly floor: number;
  readonly x: number;
  /** The floor it stands on. */
  readonly y: number;
  readonly z: number;
}

export interface MallLayout {
  readonly seed: string;
  readonly width: number;
  readonly depth: number;
  readonly floorHeight: number;
  /** Shopping floors: 0 (ground) to floors - 1. */
  readonly floors: number;
  /** The lowest floor: -1, the basement (Phase 8). Its floor is at y = -floorHeight. */
  readonly minFloor: number;
  readonly atrium: Rect;
  readonly solids: readonly Solid[];
  readonly decor: readonly Decor[];
  readonly ramps: readonly Ramp[];
  readonly stores: readonly Store[];
  readonly signs: readonly Sign[];
  readonly spawnPoints: readonly SpawnPoint[];
  readonly lootSpots: readonly LootSpot[];
  readonly workbenches: readonly Workbench[];
  // --- Phase 8 ---
  readonly areas: readonly Area[];
  readonly elevators: readonly Elevator[];
  readonly stairs: readonly StairLink[];
  readonly sealedBoxes: readonly SealedBox[];
  readonly secretDoor: SecretDoor;
  /** Hanging direction signs ("UP · FLOOR 2"). */
  readonly wayfinding: readonly Sign[];
  readonly infoBoards: readonly InfoBoard[];
}
