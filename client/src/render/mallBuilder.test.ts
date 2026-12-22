import { generateMall } from '@overclock/shared';
import { describe, expect, it } from 'vitest';
import { seesStock, stockChunks } from './mallBuilder';
import { buildMallDetails } from './mallStyle';

describe('drawing only the shelf stock you can see (Phase 8)', () => {
  const layout = generateMall('overclock');
  const products = buildMallDetails(layout).products;
  const visible = (x: number, y: number, z: number) =>
    [-1, 0, 1, 2, 3].filter((floor) => seesStock(floor, layout, x, y, z));

  it('chunks keep every product exactly once', () => {
    for (const floor of products) {
      const chunks = stockChunks(floor);
      expect(chunks.flat().length).toBe(floor.length);
      expect(new Set(chunks.flat()).size).toBe(floor.length);
      expect(chunks.length).toBeLessThanOrEqual(10);
    }
  });

  it('is only your own floor when you stand in a store or far down the concourse', () => {
    expect(visible(50, 1.65, 20)).toEqual([0]);
    expect(visible(-50, 11.65, 0)).toEqual([2]);
    expect(visible(40, -3.35, 3)).toEqual([-1]);
  });

  it('includes the shops you look into across the atrium', () => {
    expect(visible(0, 6.65, 0)).toEqual([0, 1, 2]);
    expect(visible(0, 1.65, 0)).toEqual([0, 1]);
  });

  it('is already there when the escalator lifts your eyes over the edge', () => {
    // Feet at 3.2 m, eyes at 4.85: the shelves of floor 1 come into view.
    expect(visible(50, 4.85, 5)).toEqual([0, 1]);
  });
});
