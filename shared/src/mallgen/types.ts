/**
 * The output of the mall generator: a plain-data description of the whole mall.
 *
 * It's deliberately split in two:
 *   - `colliders` + `ramps`: everything movement needs (used by client AND server)
 *   - everything else: what the client needs to DRAW the mall
 * The server never builds meshes; it only uses the collision part.
 */
import type { Box, Ramp } from '../logic/collision';
import type { Rect } from './rects';
import type { FixtureStyle, ZoneId } from './zones';

export type PieceKind =
  | 'slab'
  | 'exteriorWall'
  | 'storeWall'
  | 'pillar'
  | 'header'
  | 'glass'
  | 'shutter'
  | 'railing'
  | 'skylight';

/** A simple box-shaped building part. `floor` is used for floor-based culling. */
export interface Piece {
  kind: PieceKind;
  floor: number;
  box: Box;
}

export interface StoreLayout {
  id: number;
  floor: number;
  side: 'north' | 'south';
  zone: ZoneId;
  name: string;
  /** Walkable floor area inside the walls. */
  interior: Rect;
  /** Z of the storefront's center line. */
  frontZ: number;
  /** Direction (along Z) from the storefront toward the corridor: -1 for the north row, +1 for the south row. */
  facing: 1 | -1;
  /** The open doorway, or null when the roll-down shutter is closed. */
  entrance: { minX: number; maxX: number } | null;
  /** Neon sign center position and size; it faces the corridor. */
  sign: { x: number; y: number; z: number; width: number; height: number };
}

/** A shelf, table, appliance row, workbench or arcade cabinet. Also a collider. */
export interface FixtureLayout {
  floor: number;
  zone: ZoneId;
  style: FixtureStyle;
  box: Box;
}

export interface EscalatorLayout {
  /** Floor at the bottom end. */
  floor: number;
  ramp: Ramp;
  direction: 'up' | 'down';
  /** Length of the flat plate in front of the bottom end. */
  landingLength: number;
}

export type PropKind = 'fountain' | 'planter' | 'bench' | 'kiosk' | 'directory' | 'counter';

export interface PropLayout {
  kind: PropKind;
  floor: number;
  /** Center of the prop's base. */
  x: number;
  y: number;
  z: number;
  /** 0: long side along X. π/2: long side along Z. */
  rotY: number;
  /** Text shown on kiosks. */
  label?: string;
}

export interface LightLayout {
  floor: number;
  x: number;
  y: number;
  z: number;
  kind: 'corridor' | 'store';
  /** After-hours mood: some panels flicker. */
  flicker: boolean;
}

export interface ExitSignLayout {
  floor: number;
  x: number;
  y: number;
  z: number;
  /** Direction (along X) the sign faces. */
  facing: 1 | -1;
}

export interface SpawnPoint {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface MallLayout {
  seed: number;
  floorCount: number;
  bounds: Rect;
  atrium: Rect;
  pieces: Piece[];
  stores: StoreLayout[];
  fixtures: FixtureLayout[];
  escalators: EscalatorLayout[];
  props: PropLayout[];
  lights: LightLayout[];
  exits: ExitSignLayout[];
  spawnPoints: SpawnPoint[];
  /** Every solid box in the mall. */
  colliders: Box[];
  /** Walkable slopes (escalators). */
  ramps: Ramp[];
}
