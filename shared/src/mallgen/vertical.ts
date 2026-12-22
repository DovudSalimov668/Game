import { expandRect, makeRect, type Rect } from '../physics/geometry';
import type { MallBuilder } from './builder';
import { MALL } from './config';
import { ELEVATOR, elevatorCycleMs } from './elevator';
import type { Elevator } from './types';

/**
 * Phase 8: everything that connects floors.
 *
 *  - The ground floor's escalators stand inside the atrium (Phase 1).
 *  - Higher floors and the basement use escalator WELLS in the concourse: a
 *    pair of escalators coming up through a hole in the floor above, with a
 *    railing around the hole.
 *  - Two stairwells at the ends of the concourse go all the way from the
 *    basement to the top.
 *  - Two glass elevators stand in the atrium (elevator.ts moves them).
 *
 * All positions are fixed (no random numbers), so players learn them.
 */

const M = MALL;
const WHITE = '#ffffff';
const RUN = M.ESCALATOR_RUN;
/** Half-width of an escalator pair including its panels. */
export const ESCALATOR_HALF = M.ESCALATOR_LANE + M.ESCALATOR_PANEL * 2;

export function floorLabel(floor: number): string {
  return floor < 0 ? 'Basement' : floor === 0 ? 'Ground floor' : `Floor ${floor}`;
}

interface Well {
  readonly from: number;
  /** X of the high end, and which way it climbs. */
  readonly highX: number;
  readonly direction: 1 | -1;
}

/** Escalator wells. West ones have a mirrored twin in the east. */
const WELLS: readonly Well[] = [
  { from: -1, highX: -55, direction: 1 },
  { from: 1, highX: -40 - RUN, direction: -1 },
  { from: 2, highX: -55 - RUN, direction: -1 },
].flatMap((w) => [
  w as Well,
  { from: w.from, highX: -w.highX, direction: (w.direction === 1 ? -1 : 1) as 1 | -1 },
]);

/** Stairwell, west version: x from the outer wall, z along it. The east one is turned by 180°. */
const STAIRS = {
  /** Lane 1 goes up from a floor, lane 2 arrives at the next one. */
  LANE1: [-70, -68.5],
  LANE2: [-68.3, -66.8],
  OUTER_X: -66.5,
  /** Floor landing, then the flights, then the half-way landing. */
  Z0: 5,
  Z1: 6.6,
  Z2: 10.8,
  Z3: 12.4,
  WALL: 0.3,
} as const;

/** The holes a floor slab needs so that people can get through it. */
export function slabHoles(floor: number, elevators: readonly Elevator[]): Rect[] {
  const holes: Rect[] = [];
  for (const well of WELLS) if (well.from + 1 === floor) holes.push(wellRect(well));
  if (floor > M.MIN_FLOOR && floor < M.FLOORS) {
    for (const s of [1, -1] as const) holes.push(turned(s, STAIRS.LANE2, [STAIRS.Z1, STAIRS.Z2]));
    if (floor === 0) for (const e of elevators) holes.push(shaftRect(e));
  }
  return holes;
}

function wellRect(well: Well): Rect {
  const lowX = well.highX - well.direction * RUN;
  return makeRect(
    Math.min(lowX, well.highX),
    -ESCALATOR_HALF,
    Math.max(lowX, well.highX),
    ESCALATOR_HALF,
  );
}

export function shaftRect(e: Elevator): Rect {
  return expandRect(e, ELEVATOR.WALL);
}

/** A rectangle given for the west stairwell, turned by 180° for the east one. */
function turned(s: 1 | -1, x: readonly [number, number], z: readonly [number, number]): Rect {
  return s === 1 ? makeRect(x[0], z[0], x[1], z[1]) : makeRect(-x[1], -z[1], -x[0], -z[0]);
}

/** Two elevators on opposite sides of the atrium, half a timetable apart. */
export function placeElevators(atrium: Rect): Elevator[] {
  const centerX = (atrium.minX + atrium.maxX) / 2;
  const half = ELEVATOR.CABIN / 2;
  const make = (id: number, x: number, side: 1 | -1): Elevator => {
    const edge = (side === 1 ? atrium.maxZ : atrium.minZ) - side * ELEVATOR.WALL;
    const inner = edge - side * ELEVATOR.CABIN;
    const range = { minFloor: M.MIN_FLOOR, maxFloor: M.FLOORS - 1 };
    return {
      id,
      minX: x - half,
      maxX: x + half,
      minZ: Math.min(edge, inner),
      maxZ: Math.max(edge, inner),
      doorSide: side,
      doorMinX: x - ELEVATOR.DOOR_WIDTH / 2,
      doorMaxX: x + ELEVATOR.DOOR_WIDTH / 2,
      ...range,
      phaseMs: id === 0 ? 0 : elevatorCycleMs(range) / 2,
    };
  };
  return [make(0, centerX - 14, 1), make(1, centerX + 14, -1)];
}

export function buildVertical(b: MallBuilder, atrium: Rect, elevators: readonly Elevator[]): void {
  // Phase 1: one pair at each end of the atrium, from the ground floor to floor 1.
  buildEscalatorPair(b, { from: 0, highX: atrium.minX, direction: -1 });
  buildEscalatorPair(b, { from: 0, highX: atrium.maxX, direction: 1 });
  for (const well of WELLS) {
    buildEscalatorPair(b, well);
    buildWellRailing(b, well);
  }
  buildStairwell(b, 1);
  buildStairwell(b, -1);
  for (const e of elevators) buildShaft(b, e);
}

/** Two escalators side by side, climbing one floor along X. */
function buildEscalatorPair(b: MallBuilder, well: Well): void {
  const { from, highX, direction } = well;
  const lane = M.ESCALATOR_LANE;
  const panel = M.ESCALATOR_PANEL;
  const y0 = from * M.FLOOR_HEIGHT;
  const rise = M.FLOOR_HEIGHT;
  const midGap = panel; // half-width of the middle panel
  const minX = direction === -1 ? highX : highX - RUN;
  const maxX = minX + RUN;
  for (const [z0, z1] of [
    [-midGap - lane, -midGap],
    [midGap, midGap + lane],
  ] as const) {
    b.ramps.push({
      minX,
      maxX,
      minZ: z0,
      maxZ: z1,
      lowY: y0,
      highY: y0 + rise,
      axis: 'x',
      ascending: direction,
    });
  }

  // Side panels: collision only (drawn as smooth slopes by the client). Split
  // into segments that follow the slope, so the "wall" next to the low end is
  // low and the one next to the high end is high (handrail height above the steps).
  const panelLines: [number, number][] = [
    [-midGap - lane - panel, -midGap - lane],
    [-midGap, midGap],
    [midGap + lane, midGap + lane + panel],
  ];
  const segments = 6;
  for (const [z0, z1] of panelLines) {
    for (let i = 0; i < segments; i++) {
      const a = minX + (RUN * i) / segments;
      const c = minX + (RUN * (i + 1)) / segments;
      // Height at whichever end of this segment is higher.
      const highFraction = direction === 1 ? (i + 1) / segments : 1 - i / segments;
      const top = y0 + highFraction * rise + 1.0;
      b.solid('escalator', 'metal', WHITE, a, y0, z0, c, top, z1, true);
    }
  }
  // Wall under the high end, so nobody walks under the escalator from behind.
  // Visible, so it doesn't feel like an invisible wall.
  const blockMinX = direction === -1 ? highX : highX - 0.3;
  b.solid(
    'escalator',
    'metal',
    WHITE,
    blockMinX,
    y0,
    panelLines[0]![0],
    blockMinX + 0.3,
    y0 + rise - M.SLAB,
    panelLines[2]![1],
  );

  // Keep both ends free of benches: the landing above, the way in below.
  const z = ESCALATOR_HALF + 1;
  const lowX = highX - direction * RUN;
  const span = (x: number, toward: number) =>
    makeRect(Math.min(x, x + toward), -z, Math.max(x, x + toward), z);
  b.keepClear(from + 1, span(highX, direction * 5));
  b.keepClear(from, span(lowX, -direction * 4));
  // A sign over the way in: where does this one go?
  b.wayfinding.push({
    text: `▲ ${floorLabel(from + 1).toUpperCase()}`,
    color: '#7dffb0',
    x: lowX - direction * 0.1,
    y: y0 + 3.3,
    z: 0,
    width: 2.8,
    height: 0.35,
    facing: direction === 1 ? -1 : 1,
    axis: 'x',
  });
}

/** The railing around the hole an escalator comes up through. Open at the high end. */
function buildWellRailing(b: MallBuilder, well: Well): void {
  const floor = well.from + 1;
  const y0 = floor * M.FLOOR_HEIGHT;
  const hole = wellRect(well);
  const r = 0.1;
  rail(b, y0, hole.minX - r, hole.maxZ, hole.maxX + r, hole.maxZ + r);
  rail(b, y0, hole.minX - r, hole.minZ - r, hole.maxX + r, hole.minZ);
  if (well.direction === 1) rail(b, y0, hole.minX - r, hole.minZ, hole.minX, hole.maxZ);
  else rail(b, y0, hole.maxX, hole.minZ, hole.maxX + r, hole.maxZ);
  b.keepClear(floor, expandRect(hole, 1.2));
  b.keepClear(well.from, expandRect(hole, 1.2));
}

/** Glass railing with a metal top bar. */
export function rail(
  b: MallBuilder,
  y0: number,
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number,
): void {
  const railTop = y0 + M.RAIL_HEIGHT;
  b.solid('rail', 'glass', WHITE, minX, y0, minZ, maxX, railTop, maxZ);
  b.deco(
    'metal',
    WHITE,
    minX - 0.02,
    railTop,
    minZ - 0.02,
    maxX + 0.02,
    railTop + 0.06,
    maxZ + 0.02,
  );
  // Invisible "player clip" above the glass: without it you can jump from a
  // nearby bench over the railing and drop into the hole by accident.
  b.solid('rail', 'glass', WHITE, minX, railTop, minZ, maxX, y0 + 2.6, maxZ, true);
}

/**
 * A stairwell: per floor two flights with a landing half-way, inside four
 * walls with a doorway to the concourse on every floor.
 *
 *     z0 ┌──────────────┐        lane 1: up from this floor to the landing
 *        │ floor landing  door    lane 2: from the landing to the next floor
 *     z1 ├──────┬───────┤
 *        │ lane │ lane  │
 *        │  1 ▲ │  2 ▼  │
 *     z2 ├──────┴───────┤
 *        │ half landing │
 *     z3 └──────────────┘
 */
function buildStairwell(b: MallBuilder, s: 1 | -1): void {
  const S = STAIRS;
  const F = M.FLOOR_HEIGHT;
  const bottom = M.MIN_FLOOR * F;
  const top = M.FLOORS * F - M.SLAB;
  const wall = (
    x: readonly [number, number],
    z: readonly [number, number],
    y0 = bottom,
    y1 = top,
  ) => {
    const r = turned(s, x, z);
    b.solid('stairs', 'paint', '#d5d9e4', r.minX, y0, r.minZ, r.maxX, y1, r.maxZ);
  };
  const outer: [number, number] = [S.LANE1[0], S.OUTER_X];
  wall(outer, [S.Z0 - S.WALL, S.Z0]);
  wall(outer, [S.Z3, S.Z3 + S.WALL]);
  wall([S.LANE2[1], S.OUTER_X], [S.Z1, S.Z3]);
  // Between the two flights.
  wall([S.LANE1[1], S.LANE2[0]], [S.Z1, S.Z2]);

  for (let floor = M.MIN_FLOOR; floor < M.FLOORS; floor++) {
    const y0 = floor * F;
    // Above the doorway.
    wall([S.LANE2[1], S.OUTER_X], [S.Z0, S.Z1], y0 + 2.5, y0 + F - M.SLAB);
    const door = turned(s, [S.OUTER_X, S.OUTER_X + 3.5], [S.Z0 - 1.5, S.Z1 + 1.5]);
    b.keepClear(floor, door);
    b.keepClear(floor, expandRect(turned(s, outer, [S.Z0, S.Z3]), 1));
    if (floor === M.FLOORS - 1) continue;

    const mid = y0 + F / 2;
    const flight = (x: readonly [number, number], lowY: number, highY: number, up: 1 | -1) => {
      const r = turned(s, x, [S.Z1, S.Z2]);
      b.ramps.push({
        ...r,
        lowY,
        highY,
        axis: 'z',
        ascending: (up * s) as 1 | -1,
        kind: 'stairs',
      });
    };
    flight(S.LANE1, y0, mid, 1);
    flight(S.LANE2, mid, y0 + F, -1);
    const landing = turned(s, [S.LANE1[0], S.LANE2[1]], [S.Z2, S.Z3]);
    b.solid(
      'stairs',
      'concrete',
      WHITE,
      landing.minX,
      mid - 0.2,
      landing.minZ,
      landing.maxX,
      mid,
      landing.maxZ,
    );
    const lane1 = ((S.LANE1[0] + S.LANE1[1]) / 2) * s;
    const lane2 = ((S.LANE2[0] + S.LANE2[1]) / 2) * s;
    const floorZ = (S.Z0 + 0.7) * s;
    const midZ = ((S.Z2 + S.Z3) / 2) * s;
    b.stairs.push({
      fromFloor: floor,
      toFloor: floor + 1,
      via: [
        { x: lane1, z: floorZ },
        { x: lane1, z: (S.Z1 - 0.1) * s },
        { x: lane1, z: midZ },
        { x: lane2, z: midZ },
        { x: lane2, z: (S.Z1 - 0.1) * s },
        { x: lane2, z: floorZ },
      ],
    });
  }
  // Under the lowest flight: closed off, so nobody walks into the steps from below.
  const under = turned(s, S.LANE1, [S.Z2 - 0.4, S.Z2]);
  b.solid(
    'stairs',
    'paint',
    '#d5d9e4',
    under.minX,
    bottom,
    under.minZ,
    under.maxX,
    bottom + F / 2 - 0.35,
    under.maxZ,
  );
}

/** Glass shaft of an elevator, with a doorway on every floor (the doors themselves move). */
function buildShaft(b: MallBuilder, e: Elevator): void {
  const w = ELEVATOR.WALL;
  const bottom = M.MIN_FLOOR * M.FLOOR_HEIGHT;
  const top = M.FLOORS * M.FLOOR_HEIGHT - M.SLAB;
  const glass = (minX: number, minZ: number, maxX: number, maxZ: number) =>
    b.solid('shaft', 'glass', WHITE, minX, bottom, minZ, maxX, top, maxZ);
  glass(e.minX - w, e.minZ, e.minX, e.maxZ);
  glass(e.maxX, e.minZ, e.maxX + w, e.maxZ);
  const back = e.doorSide === 1 ? e.minZ - w : e.maxZ;
  glass(e.minX - w, back, e.maxX + w, back + w);

  const front = e.doorSide === 1 ? e.maxZ : e.minZ - w;
  const metal = (minX: number, y0: number, maxX: number, y1: number) =>
    b.solid('shaft', 'metal', WHITE, minX, y0, front, maxX, y1, front + w);
  metal(e.minX - w, bottom, e.doorMinX, top);
  metal(e.doorMaxX, bottom, e.maxX + w, top);
  for (let floor = e.minFloor; floor <= e.maxFloor; floor++) {
    const y0 = floor * M.FLOOR_HEIGHT;
    const above = floor === e.maxFloor ? top : y0 + M.FLOOR_HEIGHT;
    metal(e.doorMinX, y0 + ELEVATOR.DOOR_HEIGHT, e.doorMaxX, above);
    // Nothing in front of the doors.
    const z0 = e.doorSide === 1 ? e.maxZ : e.minZ - 4;
    b.keepClear(floor, makeRect(e.minX - 0.5, z0, e.maxX + 0.5, z0 + 4));
  }
}
