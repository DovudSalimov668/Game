/**
 * Seeded random number generator.
 *
 * `Math.random()` gives different numbers on every machine and cannot be
 * replayed. A *seeded* RNG produces the exact same sequence for the same seed,
 * which we need for two big features:
 *  - the mall layout: the server sends just a seed, and every client builds the
 *    identical mall from it (Phase 1),
 *  - unit tests for fusion: a fixed seed makes "random" results repeatable
 *    (Phase 4).
 *
 * We use mulberry32: tiny, fast, and statistically good enough for a game.
 * It is NOT cryptographically secure. For things players must not be able to
 * predict (fusion results), the server picks the seed with crypto randomness.
 */

/** Raw mulberry32: returns a function giving floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  // `>>> 0` forces the number into an unsigned 32-bit integer.
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    // Math.imul does real 32-bit integer multiplication. A plain `*` would use
    // 64-bit floats and lose the low bits the algorithm depends on.
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Turns any string (e.g. a mall seed typed by the host, like "dushanbe")
 * into a 32-bit number seed, using the FNV-1a hash.
 */
export function hashStringToSeed(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** A small, friendly API around mulberry32. */
export interface Rng {
  /** The numeric seed this generator started from. */
  readonly seed: number;
  /** Float in [0, 1). */
  next(): number;
  /** Float in [min, max). */
  range(min: number, max: number): number;
  /** Integer in [minInclusive, maxInclusive]. */
  int(minInclusive: number, maxInclusive: number): number;
  /** true with probability `probability` (0..1). */
  chance(probability: number): boolean;
  /** Random element of a non-empty array. */
  pick<T>(items: readonly T[]): T;
}

export function createRng(seed: number | string): Rng {
  const numericSeed = typeof seed === 'string' ? hashStringToSeed(seed) : seed >>> 0;
  const next = mulberry32(numericSeed);

  return {
    seed: numericSeed,
    next,
    range(min, max) {
      return min + next() * (max - min);
    },
    int(minInclusive, maxInclusive) {
      if (!Number.isInteger(minInclusive) || !Number.isInteger(maxInclusive)) {
        throw new RangeError('int() bounds must be integers');
      }
      if (maxInclusive < minInclusive) {
        throw new RangeError('int() max must be >= min');
      }
      return minInclusive + Math.floor(next() * (maxInclusive - minInclusive + 1));
    },
    chance(probability) {
      return next() < probability;
    },
    pick<T>(items: readonly T[]): T {
      if (items.length === 0) {
        throw new RangeError('pick() needs a non-empty array');
      }
      // The `as T` is safe: the index is always inside the array because
      // next() < 1. noUncheckedIndexedAccess cannot know that.
      return items[Math.floor(next() * items.length)] as T;
    },
  };
}
