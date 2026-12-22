import { describe, expect, it } from 'vitest';
import { CollisionWorld } from '../physics/collisionWorld';
import type { Box } from '../physics/geometry';
import type { MallLayout } from '../mallgen/types';
import { buildNavGrid } from './navGrid';

/**
 * A tiny test "mall": a 20 × 10 m floor with a wall across the middle that
 * has a gap at one end. The shortest way from the left half to the right
 * half has to go through the gap.
 */
function tinyMall(): { layout: MallLayout; world: CollisionWorld } {
  const floor: Box = { minX: -10, maxX: 10, minY: -0.3, maxY: 0, minZ: -5, maxZ: 5 };
  // Wall at x = 0 from z = -5 to z = 3: the gap is z = 3..5.
  const wall: Box = { minX: -0.2, maxX: 0.2, minY: 0, maxY: 3, minZ: -5, maxZ: 3 };
  const layout = {
    seed: 'tiny',
    width: 20,
    depth: 10,
    floorHeight: 5,
    floors: 1,
    minFloor: 0,
    stairs: [],
    elevators: [],
    secretDoor: { floor: 0, minX: 90, minY: 0, minZ: 90, maxX: 91, maxY: 1, maxZ: 91 },
    ramps: [],
  } as unknown as MallLayout;
  return { layout, world: new CollisionWorld([floor, wall]) };
}

describe('NavGrid', () => {
  const { layout, world } = tinyMall();
  const nav = buildNavGrid(layout, world);

  it('marks the wall (and a margin around it) as blocked', () => {
    expect(nav.isWalkable(0, 0, -2)).toBe(false);
    expect(nav.isWalkable(0, -5, -2)).toBe(true);
    // Text picture: '#' where the wall is.
    const rows = nav.toAscii(0).split('\n');
    expect(rows).toHaveLength(10);
    expect(rows[1]![10]).toBe('#');
  });

  it('goes around the wall through the gap', () => {
    const path = nav.findPath({ x: -5, z: -3, level: 0 }, { x: 5, z: -3, level: 0 });
    expect(path).not.toBeNull();
    // Some point of the path must be in the gap (z > 3) to get past the wall.
    expect(path!.some((p) => p.z > 3)).toBe(true);
    expect(path!.at(-1)).toEqual({ x: 5, z: -3, level: 0 });
  });

  it('walks straight when nothing is in the way (one waypoint)', () => {
    const path = nav.findPath({ x: -8, z: -3, level: 0 }, { x: -2, z: 2, level: 0 });
    expect(path).toEqual([{ x: -2, z: 2, level: 0 }]);
  });

  it('gives up when the search budget runs out', () => {
    expect(nav.findPath({ x: -5, z: -3, level: 0 }, { x: 5, z: -3, level: 0 }, 5)).toBeNull();
  });

  it('snaps a point inside the wall to the nearest walkable cell', () => {
    const node = nav.nearestWalkable(0, 0, -2);
    expect(node).toBeGreaterThanOrEqual(0);
    const p = nav.pointOf(node);
    expect(Math.abs(p.x)).toBeLessThan(2);
  });
});
