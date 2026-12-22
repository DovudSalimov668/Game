import { describe, expect, it } from 'vitest';
import { buildNavGrid } from '../nav/navGrid';
import { nearestWorkbench } from '../logic/workbench';
import { buildCollisionWorld, generateMall, INFO_BOARD, placeAt } from './index';

const SEEDS = ['overclock', 'dushanbe', 'samsa', 'phase10', 'a', 'mall-7'];

describe('the basement workbench and the info boards (Phase 10)', () => {
  for (const seed of SEEDS) {
    const layout = generateMall(seed);

    it(`every mall has a workbench in the warehouse (${seed})`, () => {
      const bench = layout.workbenches.at(-1)!;
      expect(bench.floor).toBe(-1);
      expect(placeAt(layout, bench.x, bench.minY, bench.z)?.name).toBe('Warehouse');
      // You can stand in front of it and it's found by the F prompt.
      const front = { x: bench.x, y: bench.minY, z: bench.minZ - 0.7 };
      expect(nearestWorkbench(layout, front.x, front.y, front.z)?.id).toBe(bench.id);
    });

    it(`the boards stand free, on solid ground (${seed})`, () => {
      expect(layout.infoBoards.length).toBeGreaterThanOrEqual(7);
      expect(new Set(layout.infoBoards.map((b) => b.floor)).size).toBe(5);
      const world = buildCollisionWorld(layout);
      for (const board of layout.infoBoards) {
        // In front of and behind it there's room to read it.
        for (const side of [-1, 1]) {
          const z = board.z + side * (INFO_BOARD.DEPTH / 2 + 0.7);
          const body = {
            minX: board.x - 0.35,
            maxX: board.x + 0.35,
            minZ: z - 0.35,
            maxZ: z + 0.35,
          };
          const under = world
            .queryBoxes(body, [])
            .filter(
              (b) =>
                b.minX < body.maxX &&
                b.maxX > body.minX &&
                b.minZ < body.maxZ &&
                b.maxZ > body.minZ,
            );
          const blocked = under.filter((b) => b.maxY > board.y + 0.1 && b.minY < board.y + 1.8);
          expect(blocked, `board on floor ${board.floor}`).toEqual([]);
          expect(under.some((b) => Math.abs(b.maxY - board.y) < 0.02)).toBe(true);
        }
      }
    });
  }

  it('change nothing else: they only add solids at the very end', () => {
    const layout = generateMall('overclock');
    const added = layout.infoBoards.length + 1;
    const tail = layout.solids.slice(-added).map((s) => s.kind);
    expect(tail[0]).toBe('workbench');
    expect(tail.slice(1).every((k) => k === 'infoboard')).toBe(true);
    // The benches people know keep their ids.
    expect(layout.workbenches[1]).toMatchObject({ id: 1, floor: 0, x: 4.5 });
  });

  it('do not cut the robots off from anything', () => {
    const layout = generateMall('overclock');
    const nav = buildNavGrid(layout, buildCollisionWorld(layout));
    const bench = layout.workbenches.at(-1)!;
    const goal = { x: bench.x, z: bench.minZ - 1.2, level: -1 };
    expect(nav.findPath({ x: 30, z: 0, level: 0 }, goal)).not.toBeNull();
  });
});
