import { CollisionWorld } from '../physics/collisionWorld';
import type { Box, Rect } from '../physics/geometry';
import type { Elevator, MallLayout } from './types';

/**
 * Phase 8: elevators (spec 6.1: "a platform that moves between floors on a
 * timer, synced by the server").
 *
 * The trick: an elevator's position is a PURE FUNCTION of the server clock.
 * Give it a time and it tells you the height and how far the doors are open.
 * The server and every browser know the server time (clock.ts syncs it), so
 * everybody computes the same elevator without a single extra message, and
 * client-side prediction can ask "where will it be at the moment my input
 * counts?" exactly like it does with walls.
 *
 * The timetable is a loop: basement, ground, 1, 2, 3, 2, 1, ground, basement...
 * At every floor it waits with open doors, then travels one floor.
 */
export const ELEVATOR = {
  /** Seconds at each floor, doors opening and closing included. */
  STOP_S: 4,
  /** Seconds from one floor to the next. */
  TRAVEL_S: 2.4,
  /** Seconds the doors take to open or close. */
  DOOR_S: 0.6,
  /** Cabin size (square) and door size, metres. */
  CABIN: 2.8,
  DOOR_WIDTH: 1.8,
  DOOR_HEIGHT: 2.5,
  WALL: 0.12,
  PLATFORM: 0.2,
} as const;

export interface ElevatorState {
  /** Height of the cabin floor. */
  y: number;
  /** The floor it's standing at, or null while it travels. */
  floor: number | null;
  /** 0 = doors closed, 1 = open. Only the doors at `floor` ever open. */
  open: number;
  /** Where it goes next (shown on the display). */
  next: number;
}

/** One full loop of the timetable, in ms. */
export function elevatorCycleMs(e: Pick<Elevator, 'minFloor' | 'maxFloor'>): number {
  const legs = 2 * (e.maxFloor - e.minFloor);
  return legs * (ELEVATOR.STOP_S + ELEVATOR.TRAVEL_S) * 1000;
}

/** Where an elevator is at a moment of the server clock. Writes into `out` (no garbage). */
export function elevatorState(
  e: Elevator,
  timeMs: number,
  floorHeight: number,
  out: ElevatorState = { y: 0, floor: 0, open: 0, next: 0 },
): ElevatorState {
  const E = ELEVATOR;
  const span = e.maxFloor - e.minFloor;
  const legMs = (E.STOP_S + E.TRAVEL_S) * 1000;
  const cycle = elevatorCycleMs(e);
  // The double modulo keeps the result positive for negative times too.
  const t = (((timeMs + e.phaseMs) % cycle) + cycle) % cycle;
  const leg = Math.floor(t / legMs);
  const inLeg = (t - leg * legMs) / 1000;
  const floorAt = (n: number) => e.minFloor + (n <= span ? n : 2 * span - n);
  const from = floorAt(leg);
  const to = floorAt((leg + 1) % (2 * span));
  out.next = to;
  if (inLeg < E.STOP_S) {
    out.floor = from;
    out.y = from * floorHeight;
    out.open = Math.max(0, Math.min(1, inLeg / E.DOOR_S, (E.STOP_S - inLeg) / E.DOOR_S));
    return out;
  }
  // Smooth start and stop: 3s² - 2s³ has zero speed at both ends.
  const s = Math.min(1, (inLeg - E.STOP_S) / E.TRAVEL_S);
  out.floor = null;
  out.open = 0;
  out.y = (from + (to - from) * (s * s * (3 - 2 * s))) * floorHeight;
  return out;
}

type MutableBox = { -readonly [K in keyof Box]: Box[K] };

interface ElevatorParts {
  readonly elevator: Elevator;
  readonly state: ElevatorState;
  readonly platform: MutableBox;
  /** One door per floor, from minFloor up. */
  readonly doors: Box[];
}

/**
 * The mall's collision world plus everything that moves or opens: elevator
 * platforms, elevator doors, and the Server Room door.
 *
 * All the shared code (walking, shooting, line of sight, robots) asks the
 * world for boxes through queryBoxes(), so adding the moving boxes HERE makes
 * them work everywhere at once.
 */
export class MallWorld extends CollisionWorld {
  /** Set by the server (and copied to the clients) when someone used the keycard. */
  serverRoomOpen = false;
  private readonly parts: ElevatorParts[];
  private readonly floorHeight: number;
  private readonly secretDoor: Box;
  private computedFor = Number.NaN;

  constructor(layout: MallLayout) {
    super(layout.solids, layout.ramps);
    this.floorHeight = layout.floorHeight;
    this.secretDoor = layout.secretDoor;
    this.parts = layout.elevators.map((elevator) => {
      const { minX, maxX, minZ, maxZ, doorMinX, doorMaxX, doorSide } = elevator;
      const wall = ELEVATOR.WALL;
      const doors: Box[] = [];
      for (let floor = elevator.minFloor; floor <= elevator.maxFloor; floor++) {
        const y = floor * layout.floorHeight;
        doors.push({
          minX: doorMinX,
          maxX: doorMaxX,
          minY: y,
          maxY: y + ELEVATOR.DOOR_HEIGHT,
          minZ: doorSide === 1 ? maxZ : minZ - wall,
          maxZ: doorSide === 1 ? maxZ + wall : minZ,
        });
      }
      return {
        elevator,
        state: { y: 0, floor: 0, open: 0, next: 0 },
        platform: { minX, maxX, minZ, maxZ, minY: 0, maxY: 0 },
        doors,
      };
    });
  }

  override queryBoxes(area: Rect, out: Box[]): Box[] {
    super.queryBoxes(area, out);
    if (!this.serverRoomOpen && touches(this.secretDoor, area)) out.push(this.secretDoor);
    for (const part of this.parts) {
      const e = part.elevator;
      if (
        area.maxX < e.minX ||
        area.minX > e.maxX ||
        area.maxZ < e.minZ - ELEVATOR.WALL ||
        area.minZ > e.maxZ + ELEVATOR.WALL
      )
        continue;
      this.compute();
      out.push(part.platform);
      part.doors.forEach((door, i) => {
        // Half open is open enough to walk through.
        const passable = part.state.floor === e.minFloor + i && part.state.open > 0.5;
        if (!passable) out.push(door);
      });
    }
    return out;
  }

  /** The elevator whose cabin contains (x, z), if any. */
  elevatorAt(x: number, z: number): { elevator: Elevator; state: ElevatorState } | null {
    for (const part of this.parts) {
      const e = part.elevator;
      if (x < e.minX || x > e.maxX || z < e.minZ || z > e.maxZ) continue;
      this.compute();
      return part;
    }
    return null;
  }

  /**
   * Keeps someone who isn't being simulated right now (a player whose inputs
   * are late, a robot that skipped a tick) standing on the platform. Without
   * it the elevator would drive through them. Returns the new height, or null
   * if (x, z) isn't in a cabin or they're in the air above it.
   */
  override carry(x: number, y: number, z: number): number | null {
    const hit = this.elevatorAt(x, z);
    if (!hit) return null;
    const top = hit.state.y;
    // Standing on it (it moved a little since), or somehow below it: on top you go.
    return y <= top + 0.35 ? top : null;
  }

  private compute(): void {
    if (this.computedFor === this.time) return;
    this.computedFor = this.time;
    for (const part of this.parts) {
      elevatorState(part.elevator, this.time, this.floorHeight, part.state);
      part.platform.maxY = part.state.y;
      part.platform.minY = part.state.y - ELEVATOR.PLATFORM;
    }
  }
}

function touches(box: Rect, area: Rect): boolean {
  return (
    box.maxX >= area.minX && box.minX <= area.maxX && box.maxZ >= area.minZ && box.minZ <= area.maxZ
  );
}
