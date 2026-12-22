import { describe, expect, it } from 'vitest';
import { createRng, hashStringToSeed, mulberry32 } from './rng';

describe('mulberry32', () => {
  it('gives the same sequence for the same seed', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 1000; i++) {
      expect(a()).toBe(b());
    }
  });

  it('gives different sequences for different seeds', () => {
    const a = mulberry32(1);
    const b = mulberry32(2);
    const seqA = Array.from({ length: 10 }, a);
    const seqB = Array.from({ length: 10 }, b);
    expect(seqA).not.toEqual(seqB);
  });

  it('always stays inside [0, 1)', () => {
    const next = mulberry32(123456);
    for (let i = 0; i < 100_000; i++) {
      const value = next();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});

describe('hashStringToSeed', () => {
  it('is stable, so a typed mall seed always builds the same mall', () => {
    expect(hashStringToSeed('dushanbe')).toBe(hashStringToSeed('dushanbe'));
    expect(hashStringToSeed('dushanbe')).not.toBe(hashStringToSeed('Dushanbe'));
  });

  it('returns an unsigned 32-bit integer', () => {
    for (const text of ['', 'a', 'overclock mall', '🙂🙂🙂']) {
      const seed = hashStringToSeed(text);
      expect(Number.isInteger(seed)).toBe(true);
      expect(seed).toBeGreaterThanOrEqual(0);
      expect(seed).toBeLessThanOrEqual(0xffffffff);
    }
  });
});

describe('createRng', () => {
  it('accepts string and number seeds deterministically', () => {
    expect(createRng('mall').next()).toBe(createRng('mall').next());
    expect(createRng(7).seed).toBe(7);
  });

  it('int() is inclusive on both ends and roughly uniform', () => {
    const rng = createRng(99);
    const counts = new Map<number, number>();
    const rolls = 60_000;
    for (let i = 0; i < rolls; i++) {
      const value = rng.int(1, 6);
      expect(value).toBeGreaterThanOrEqual(1);
      expect(value).toBeLessThanOrEqual(6);
      counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    expect(counts.size).toBe(6);
    for (const count of counts.values()) {
      // Each face should be ~10,000. Allow 5% either way.
      expect(Math.abs(count - rolls / 6)).toBeLessThan(rolls / 6 / 20);
    }
  });

  it('range() stays within [min, max)', () => {
    const rng = createRng(5);
    for (let i = 0; i < 10_000; i++) {
      const value = rng.range(-3, 7);
      expect(value).toBeGreaterThanOrEqual(-3);
      expect(value).toBeLessThan(7);
    }
  });

  it('chance(0) never and chance(1) always fires', () => {
    const rng = createRng(11);
    for (let i = 0; i < 1000; i++) {
      expect(rng.chance(0)).toBe(false);
      expect(rng.chance(1)).toBe(true);
    }
  });

  it('pick() returns an element and rejects empty arrays', () => {
    const rng = createRng(3);
    const items = ['samsa', 'non', 'plov'] as const;
    for (let i = 0; i < 100; i++) {
      expect(items).toContain(rng.pick(items));
    }
    expect(() => rng.pick([])).toThrow(RangeError);
  });

  it('int() rejects bad bounds', () => {
    const rng = createRng(3);
    expect(() => rng.int(5, 1)).toThrow(RangeError);
    expect(() => rng.int(0.5, 2)).toThrow(RangeError);
  });
});
