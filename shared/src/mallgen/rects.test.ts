import { describe, expect, it } from 'vitest';
import { rect, rectContainsPoint, rectsOverlap, subtractRects, type Rect } from './rects';

const area = (r: Rect) => (r.maxX - r.minX) * (r.maxZ - r.minZ);
const totalArea = (rs: Rect[]) => rs.reduce((sum, r) => sum + area(r), 0);

function expectDisjoint(pieces: Rect[], holes: Rect[]): void {
  for (let i = 0; i < pieces.length; i++) {
    for (const hole of holes) expect(rectsOverlap(pieces[i]!, hole)).toBe(false);
    for (let j = i + 1; j < pieces.length; j++) {
      expect(rectsOverlap(pieces[i]!, pieces[j]!)).toBe(false);
    }
  }
}

describe('rect helpers', () => {
  it('contains points on the edge', () => {
    const r = rect(0, 2, 0, 2);
    expect(rectContainsPoint(r, 0, 2)).toBe(true);
    expect(rectContainsPoint(r, 2.01, 1)).toBe(false);
  });

  it('does not count touching rectangles as overlapping', () => {
    expect(rectsOverlap(rect(0, 1, 0, 1), rect(1, 2, 0, 1))).toBe(false);
    expect(rectsOverlap(rect(0, 1, 0, 1), rect(0.5, 2, 0.5, 2))).toBe(true);
  });
});

describe('subtractRects', () => {
  const base = rect(-10, 10, -5, 5);

  it('returns the base unchanged when there are no holes', () => {
    expect(subtractRects(base, [])).toEqual([base]);
  });

  it('cuts a central hole into 4 pieces with the right total area', () => {
    const hole = rect(-2, 2, -1, 1);
    const pieces = subtractRects(base, [hole]);
    expect(pieces).toHaveLength(4);
    expect(totalArea(pieces)).toBeCloseTo(area(base) - area(hole));
    expectDisjoint(pieces, [hole]);
  });

  it('handles holes touching the edge and holes partly outside', () => {
    const edge = rect(-10, -6, -5, 5); // full-height strip at the left edge
    const outside = rect(8, 20, 3, 20); // clipped to the base
    const pieces = subtractRects(base, [edge, outside]);
    expect(totalArea(pieces)).toBeCloseTo(area(base) - 4 * 10 - 2 * 2);
    expectDisjoint(pieces, [edge, rect(8, 10, 3, 5)]);
  });

  it('ignores holes that are completely outside', () => {
    expect(subtractRects(base, [rect(50, 60, 50, 60)])).toEqual([base]);
  });

  it('handles several holes', () => {
    const holes = [rect(-8, -6, -3, 3), rect(0, 4, -1, 1), rect(6, 8, 2, 4)];
    const pieces = subtractRects(base, holes);
    expect(totalArea(pieces)).toBeCloseTo(area(base) - holes.reduce((s, h) => s + area(h), 0));
    expectDisjoint(pieces, holes);
  });
});
