import { describe, expect, it } from 'vitest';
import { chance, mulberry32, pick, randInt, randRange, seedFromString, weightedPick } from './rng';

describe('mulberry32', () => {
  it('produces the same sequence for the same seed (determinism)', () => {
    const a = mulberry32(12345);
    const b = mulberry32(12345);
    for (let i = 0; i < 1000; i++) {
      expect(a()).toBe(b());
    }
  });

  it('produces different sequences for different seeds', () => {
    const a = mulberry32(1);
    const b = mulberry32(2);
    const seqA = Array.from({ length: 10 }, a);
    const seqB = Array.from({ length: 10 }, b);
    expect(seqA).not.toEqual(seqB);
  });

  it('always returns values in [0, 1)', () => {
    const rng = mulberry32(42);
    for (let i = 0; i < 100_000; i++) {
      const v = rng();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('is roughly uniform (10 buckets, 100k samples, each within 5% of expected)', () => {
    const rng = mulberry32(7);
    const buckets = new Array<number>(10).fill(0);
    const samples = 100_000;
    for (let i = 0; i < samples; i++) {
      const index = Math.floor(rng() * 10);
      buckets[index] = (buckets[index] ?? 0) + 1;
    }
    for (const count of buckets) {
      expect(count).toBeGreaterThan(samples / 10 - 500);
      expect(count).toBeLessThan(samples / 10 + 500);
    }
  });

  it('accepts any number as a seed, including negatives and floats', () => {
    expect(() => mulberry32(-1)()).not.toThrow();
    expect(() => mulberry32(3.7)()).not.toThrow();
  });
});

describe('seedFromString', () => {
  it('is stable for the same text and differs for different text', () => {
    expect(seedFromString('pizza-night')).toBe(seedFromString('pizza-night'));
    expect(seedFromString('pizza-night')).not.toBe(seedFromString('pizza-night!'));
  });

  it('returns an unsigned 32-bit integer', () => {
    const seed = seedFromString('OVERCLOCK MALL');
    expect(Number.isInteger(seed)).toBe(true);
    expect(seed).toBeGreaterThanOrEqual(0);
    expect(seed).toBeLessThanOrEqual(0xffffffff);
  });
});

describe('randInt / randRange / chance', () => {
  it('randInt stays inside the inclusive range and hits both ends', () => {
    const rng = mulberry32(99);
    const seen = new Set<number>();
    for (let i = 0; i < 10_000; i++) {
      const v = randInt(rng, 3, 6);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(6);
      seen.add(v);
    }
    expect([...seen].sort()).toEqual([3, 4, 5, 6]);
  });

  it('randInt rejects invalid ranges', () => {
    const rng = mulberry32(1);
    expect(() => randInt(rng, 5, 4)).toThrow(RangeError);
    expect(() => randInt(rng, 0.5, 4)).toThrow(RangeError);
  });

  it('randRange stays in [min, max)', () => {
    const rng = mulberry32(5);
    for (let i = 0; i < 10_000; i++) {
      const v = randRange(rng, -2, 2);
      expect(v).toBeGreaterThanOrEqual(-2);
      expect(v).toBeLessThan(2);
    }
  });

  it('chance(0) is never true and chance(1) is always true', () => {
    const rng = mulberry32(8);
    for (let i = 0; i < 1000; i++) {
      expect(chance(rng, 0)).toBe(false);
      expect(chance(rng, 1)).toBe(true);
    }
  });
});

describe('pick / weightedPick', () => {
  it('pick returns an element of the list and throws on an empty list', () => {
    const rng = mulberry32(3);
    const items = ['cpu', 'gpu', 'ram'] as const;
    for (let i = 0; i < 100; i++) {
      expect(items).toContain(pick(rng, items));
    }
    expect(() => pick(rng, [])).toThrow(RangeError);
  });

  it('weightedPick follows the weights (statistical test)', () => {
    const rng = mulberry32(2024);
    const counts = { a: 0, b: 0, c: 0 };
    const samples = 100_000;
    for (let i = 0; i < samples; i++) {
      const key = weightedPick(rng, [
        { item: 'a' as const, weight: 70 },
        { item: 'b' as const, weight: 20 },
        { item: 'c' as const, weight: 10 },
      ]);
      counts[key]++;
    }
    expect(counts.a / samples).toBeCloseTo(0.7, 1);
    expect(counts.b / samples).toBeCloseTo(0.2, 1);
    expect(counts.c / samples).toBeCloseTo(0.1, 1);
  });

  it('weightedPick never picks a zero-weight item', () => {
    const rng = mulberry32(11);
    for (let i = 0; i < 10_000; i++) {
      expect(
        weightedPick(rng, [
          { item: 'never', weight: 0 },
          { item: 'always', weight: 1 },
          { item: 'never-either', weight: 0 },
        ]),
      ).toBe('always');
    }
  });

  it('weightedPick rejects bad weights', () => {
    const rng = mulberry32(1);
    expect(() => weightedPick(rng, [])).toThrow(RangeError);
    expect(() => weightedPick(rng, [{ item: 1, weight: 0 }])).toThrow(RangeError);
    expect(() => weightedPick(rng, [{ item: 1, weight: -1 }])).toThrow(RangeError);
    expect(() => weightedPick(rng, [{ item: 1, weight: Number.NaN }])).toThrow(RangeError);
    expect(() => weightedPick(rng, [{ item: 1, weight: Infinity }])).toThrow(RangeError);
  });

  it('weightedPick falls back to the last non-zero item when rng returns its maximum', () => {
    // An RNG that returns the largest double below 1 exercises the rounding fallback.
    const almostOne = () => 1 - Number.EPSILON;
    expect(
      weightedPick(almostOne, [
        { item: 'x', weight: 0.1 },
        { item: 'y', weight: 0.2 },
        { item: 'z', weight: 0 },
      ]),
    ).toBe('y');
  });
});
