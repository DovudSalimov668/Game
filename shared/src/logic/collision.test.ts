import { describe, expect, it } from 'vitest';
import {
  CollisionWorld,
  boxesOverlap,
  makeBox,
  rampHeightAt,
  type Box,
  type Ramp,
} from './collision';

const ramp: Ramp = {
  minX: 0,
  maxX: 10,
  minZ: -1,
  maxZ: 1,
  axis: 'x',
  rise: 1,
  bottomY: 0,
  topY: 5,
};

describe('makeBox', () => {
  it('creates a box from min/max corners', () => {
    expect(makeBox(0, 1, 2, 3, 4, 5)).toEqual({
      minX: 0,
      minY: 1,
      minZ: 2,
      maxX: 3,
      maxY: 4,
      maxZ: 5,
    });
  });

  it('throws on empty or inverted boxes (a generator bug, never valid level data)', () => {
    expect(() => makeBox(0, 0, 0, 0, 1, 1)).toThrow(RangeError);
    expect(() => makeBox(0, 2, 0, 1, 1, 1)).toThrow(RangeError);
  });
});

describe('boxesOverlap', () => {
  const a = makeBox(0, 0, 0, 1, 1, 1);

  it('detects overlapping boxes', () => {
    expect(boxesOverlap(a, makeBox(0.5, 0.5, 0.5, 2, 2, 2))).toBe(true);
  });

  it('does not count touching faces as overlapping', () => {
    // A player standing exactly on a floor touches it but must not be "inside" it.
    expect(boxesOverlap(a, makeBox(0, 1, 0, 1, 2, 1))).toBe(false);
    expect(boxesOverlap(a, makeBox(1, 0, 0, 2, 1, 1))).toBe(false);
  });

  it('does not report separated boxes', () => {
    expect(boxesOverlap(a, makeBox(3, 3, 3, 4, 4, 4))).toBe(false);
  });
});

describe('rampHeightAt', () => {
  it('interpolates linearly along the rising axis', () => {
    expect(rampHeightAt(ramp, 0, 0)).toBeCloseTo(0);
    expect(rampHeightAt(ramp, 5, 0)).toBeCloseTo(2.5);
    expect(rampHeightAt(ramp, 10, 0.5)).toBeCloseTo(5);
  });

  it('supports ramps that rise toward the min side', () => {
    const reversed: Ramp = { ...ramp, rise: -1 };
    expect(rampHeightAt(reversed, 0, 0)).toBeCloseTo(5);
    expect(rampHeightAt(reversed, 10, 0)).toBeCloseTo(0);
  });

  it('supports ramps along Z', () => {
    const alongZ: Ramp = {
      minX: -1,
      maxX: 1,
      minZ: 0,
      maxZ: 4,
      axis: 'z',
      rise: 1,
      bottomY: 2,
      topY: 6,
    };
    expect(rampHeightAt(alongZ, 0, 1)).toBeCloseTo(3);
  });

  it('returns null outside the footprint', () => {
    expect(rampHeightAt(ramp, -0.1, 0)).toBeNull();
    expect(rampHeightAt(ramp, 5, 1.5)).toBeNull();
  });
});

describe('CollisionWorld', () => {
  const longWall = makeBox(-50, 0, -0.5, 50, 3, 0.5); // spans ~25 grid cells
  const crate = makeBox(10, 0, 10, 11, 1, 11);
  const negative = makeBox(-30, 0, -30, -29, 1, -29);
  const world = new CollisionWorld([longWall, crate, negative], [ramp]);

  it('returns each nearby box exactly once, even when it spans many cells', () => {
    const out: Box[] = [];
    world.queryBoxes(-60, -5, 60, 5, out);
    expect(out).toEqual([longWall]);
  });

  it('skips far-away boxes', () => {
    const out: Box[] = [];
    world.queryBoxes(9, 9, 12, 12, out);
    expect(out).toEqual([crate]);
  });

  it('handles negative coordinates', () => {
    const out: Box[] = [];
    world.queryBoxes(-31, -31, -28, -28, out);
    expect(out).toEqual([negative]);
  });

  it('clears and reuses the output array', () => {
    const out: Box[] = [crate, crate];
    world.queryBoxes(100, 100, 101, 101, out);
    expect(out).toEqual([]);
  });

  it('overlapsAny ignores touching boxes', () => {
    expect(world.overlapsAny(makeBox(10.5, 0.5, 10.5, 12, 2, 12))).toBe(true);
    expect(world.overlapsAny(makeBox(10, 1, 10, 11, 2, 11))).toBe(false); // standing on the crate
  });

  it('finds the ramp surface only within the requested height range', () => {
    expect(world.rampHeightUnder(5, 0, 2, 3)).toBeCloseTo(2.5);
    expect(world.rampHeightUnder(5, 0, 3, 4)).toBeNull();
    expect(world.rampHeightUnder(20, 0, -10, 10)).toBeNull();
  });
});
