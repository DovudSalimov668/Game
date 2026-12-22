import {
  areaOf,
  buildCollisionWorld,
  floorOf,
  generateMall,
  MOVEMENT,
  placeAt,
  type Box,
} from '@overclock/shared';
import { describe, expect, it } from 'vitest';
import { teleportTarget } from './teleportTargets';

const WORDS = [
  'pc',
  'food',
  'foodcourt',
  'parking',
  'warehouse',
  'mech',
  'janitor',
  'lair',
  'server',
  'basement',
  'box',
  'elevator',
  'stairs',
  'workbench',
];

describe('/tp targets', () => {
  for (const seed of ['overclock', 'dushanbe', 'phase8']) {
    const layout = generateMall(seed);
    const world = buildCollisionWorld(layout);
    it(`never puts you inside a wall or a shelf (${seed})`, () => {
      for (const from of [
        { x: 0, y: 0, z: 0 },
        { x: 30, y: 10, z: 8 },
        { x: -40, y: -5, z: 3 },
      ]) {
        for (const word of WORDS) {
          const t = teleportTarget(layout, word, from);
          expect(t, word).not.toBeNull();
          const r = 0.35;
          const near: Box[] = [];
          world.queryBoxes(
            { minX: t!.x - r, maxX: t!.x + r, minZ: t!.z - r, maxZ: t!.z + r },
            near,
          );
          const stuck = near.some(
            (b) =>
              b.minX < t!.x + r &&
              b.maxX > t!.x - r &&
              b.minZ < t!.z + r &&
              b.maxZ > t!.z - r &&
              b.maxY > t!.y + 0.3 &&
              b.minY < t!.y + MOVEMENT.STAND_HEIGHT,
          );
          expect(stuck, `${word} from floor ${floorOf(layout, from.y)}`).toBe(false);
        }
      }
    });
  }

  const layout = generateMall('overclock');
  const from = { x: 0, y: 0, z: 0 };

  it('goes to the right places', () => {
    const at = (word: string) => {
      const t = teleportTarget(layout, word, from)!;
      return placeAt(layout, t.x, t.y, t.z);
    };
    expect(at('foodcourt')).toBe(areaOf(layout, 'foodcourt'));
    expect(at('janitor')).toBe(areaOf(layout, 'lair'));
    expect(at('warehouse')).toBe(areaOf(layout, 'warehouse'));
    // The Server Room stays locked: you land in front of its door.
    expect(at('server')).toBe(areaOf(layout, 'lair'));
  });

  it('knows nothing about nonsense', () => {
    expect(teleportTarget(layout, 'narnia', from)).toBeNull();
    expect(teleportTarget(layout, '', from)).toBeNull();
  });
});
