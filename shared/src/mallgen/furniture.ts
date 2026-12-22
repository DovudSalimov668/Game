import type { Rect } from '../physics/geometry';
import type { MallBuilder } from './builder';
import { MALL as M } from './config';
import type { InfoBoard } from './types';

/**
 * Phase 10: things that are added to a finished mall: the workbench in the
 * basement and the "you are here" boards. They take the first free place from
 * a fixed list instead of using random numbers, so every older seed keeps
 * exactly the mall it had.
 */

/** Board size in metres. It stands across the concourse, readable from both sides. */
export const INFO_BOARD = { WIDTH: 2.1, DEPTH: 0.16, BOTTOM: 0.75, TOP: 2.05 } as const;

/** Half-sizes of what has to fit, plus free space around it to walk past. */
function rectAround(x: number, z: number, halfX: number, halfZ: number): Rect {
  return { minX: x - halfX, maxX: x + halfX, minZ: z - halfZ, maxZ: z + halfZ };
}

const overlaps = (a: Rect, b: Rect) =>
  a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;

/** Nothing in the way, not in front of an escalator or a door, and floor under all of it. */
export function isFree(b: MallBuilder, floor: number, area: Rect): boolean {
  const y0 = floor * M.FLOOR_HEIGHT;
  const blocked = b.solids.some(
    (s) => s.minY < y0 + 2.5 && s.maxY > y0 + 0.05 && overlaps(area, s),
  );
  if (blocked || b.clearOn(floor).some((r) => overlaps(area, r))) return false;
  if (b.ramps.some((r) => r.highY > y0 && r.lowY < y0 + 2 && overlaps(area, r))) return false;
  // The atrium and the escalator wells are holes in the slab.
  const slabs = b.solids.filter((s) => s.kind === 'slab' && Math.abs(s.maxY - y0) < 0.01);
  const supported = (x: number, z: number) =>
    slabs.some((s) => x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ);
  return (
    supported(area.minX, area.minZ) &&
    supported(area.maxX, area.minZ) &&
    supported(area.minX, area.maxZ) &&
    supported(area.maxX, area.maxZ)
  );
}

/** Two boards on every shopping floor (one per half) and one in the parking garage. */
export function addInfoBoards(b: MallBuilder): InfoBoard[] {
  const boards: InfoBoard[] = [];
  const add = (floor: number, places: readonly (readonly [number, number])[]) => {
    const { WIDTH, DEPTH, TOP } = INFO_BOARD;
    const spot = places.find(([x, z]) =>
      isFree(b, floor, rectAround(x, z, WIDTH / 2 + 0.6, DEPTH / 2 + 1.3)),
    );
    if (!spot) return; // a crowded seed: this floor has one board less
    const [x, z] = spot;
    const y0 = floor * M.FLOOR_HEIGHT;
    const r = rectAround(x, z, WIDTH / 2, DEPTH / 2);
    b.solid('infoboard', 'dark', '#2a3150', r.minX, y0, r.minZ, r.maxX, y0 + TOP, r.maxZ);
    boards.push({ floor, x, y: y0, z });
  };
  const nearAtrium = [22, 24, 26, 28, 30, 33, 36, 50, 52];
  const rows = [9, -9, 7.5, -7.5, 10.5, -10.5];
  for (let floor = 0; floor < M.FLOORS; floor++) {
    for (const side of [-1, 1])
      add(
        floor,
        nearAtrium.flatMap((x) => rows.map((z) => [x * side, z * side] as const)),
      );
  }
  add(
    M.MIN_FLOOR,
    [-30, -34, -26, -38, -22, -42].flatMap((x) => [6, 8, 4, -2, 10].map((z) => [x, z] as const)),
  );
  return boards;
}

/** Where the basement workbench stands: in the warehouse, in reach of the Mech. */
export function basementBenchSpot(b: MallBuilder): Rect | null {
  const halfX = M.WORKBENCH_LENGTH / 2;
  const halfZ = M.WORKBENCH_DEPTH / 2;
  for (const x of [10, 12, 14, 8.5, 16, 18])
    for (const z of [7, 9, 5, 11, -10, -12, 13])
      if (isFree(b, M.MIN_FLOOR, rectAround(x, z, halfX + 1.3, halfZ + 1.4)))
        return rectAround(x, z, halfX, halfZ);
  return null;
}
