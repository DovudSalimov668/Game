import { describe, expect, it } from 'vitest';
import { circleOverlapsRect, makeRect, subtractRanges, subtractRects, type Rect } from './geometry';

const area = (rects: Rect[]) =>
  rects.reduce((sum, r) => sum + (r.maxX - r.minX) * (r.maxZ - r.minZ), 0);

describe('subtractRects', () => {
  it('returns the base when there are no holes', () => {
    const base = makeRect(0, 0, 10, 10);
    expect(subtractRects(base, [])).toEqual([base]);
  });

  it('cuts a hole in the middle into 4 rectangles with the right area', () => {
    const pieces = subtractRects(makeRect(0, 0, 10, 10), [makeRect(3, 3, 7, 7)]);
    expect(area(pieces)).toBeCloseTo(100 - 16);
    expect(pieces.length).toBe(4);
    // No piece may overlap the hole.
    for (const p of pieces) {
      const overlapsHole = p.minX < 7 && p.maxX > 3 && p.minZ < 7 && p.maxZ > 3;
      expect(overlapsHole).toBe(false);
    }
  });

  it('handles holes that stick out of the base and several holes', () => {
    const pieces = subtractRects(makeRect(0, 0, 10, 10), [
      makeRect(-5, -5, 2, 2),
      makeRect(8, 8, 20, 20),
    ]);
    expect(area(pieces)).toBeCloseTo(100 - 4 - 4);
  });
});

describe('subtractRanges', () => {
  it('removes gaps from a range', () => {
    expect(subtractRanges(0, 10, [[2, 4]])).toEqual([
      [0, 2],
      [4, 10],
    ]);
    expect(subtractRanges(0, 10, [[-1, 11]])).toEqual([]);
    expect(subtractRanges(0, 10, [[20, 30]])).toEqual([[0, 10]]);
  });
});

describe('circleOverlapsRect', () => {
  const r = makeRect(0, 0, 2, 2);
  it('detects overlap and ignores exact touching', () => {
    expect(circleOverlapsRect(1, 1, 0.5, r)).toBe(true);
    expect(circleOverlapsRect(2.4, 1, 0.5, r)).toBe(true);
    expect(circleOverlapsRect(2.5, 1, 0.5, r)).toBe(false);
    // Near a corner the circle's roundness matters.
    expect(circleOverlapsRect(2.4, 2.4, 0.5, r)).toBe(false);
  });
});
