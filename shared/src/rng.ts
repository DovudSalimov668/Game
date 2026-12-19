/**
 * Seeded random number generation.
 *
 * Why not just Math.random()? Math.random() can't be seeded, so you can't reproduce its
 * sequence. A seeded RNG gives the SAME sequence for the same seed, which buys us:
 *   - the mall generator builds the identical mall on every client from one number (Phase 1)
 *   - unit tests can fix the seed and assert exact results (fusion tests, Phase 4)
 *   - the server can still be unpredictable by choosing the seed with crypto randomness
 */

/** A source of random floats in [0, 1), like Math.random but reproducible. */
export type Rng = () => number;

/**
 * mulberry32: a tiny, fast 32-bit PRNG with good statistical quality for games.
 * Not cryptographically secure: never use it for secrets or tokens.
 */
export function mulberry32(seed: number): Rng {
  // `>>> 0` forces the seed into an unsigned 32-bit integer, so any number works as input.
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Turns any text (e.g. a seed typed in the lobby, like "pizza-night") into a 32-bit seed.
 * Uses FNV-1a, a simple and well-known string hash.
 */
export function seedFromString(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Random integer in [min, max], both ends inclusive. */
export function randInt(rng: Rng, min: number, max: number): number {
  if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
    throw new RangeError(`randInt: invalid range [${min}, ${max}]`);
  }
  return min + Math.floor(rng() * (max - min + 1));
}

/** Random float in [min, max). */
export function randRange(rng: Rng, min: number, max: number): number {
  return min + rng() * (max - min);
}

/** True with the given probability (0..1). */
export function chance(rng: Rng, probability: number): boolean {
  return rng() < probability;
}

/** Picks one element uniformly. Throws on an empty list, because that is always a bug. */
export function pick<T>(rng: Rng, items: readonly T[]): T {
  if (items.length === 0) {
    throw new RangeError('pick: cannot pick from an empty list');
  }
  // The index is always in range, so the non-null assertion is safe here.
  return items[Math.floor(rng() * items.length)]!;
}

export interface Weighted<T> {
  readonly item: T;
  readonly weight: number;
}

/**
 * Picks one item with probability proportional to its weight.
 * Example: weights [50, 30, 20] give the items 50%, 30% and 20% chances.
 * Weights of 0 are allowed (never picked); negative or non-finite weights are bugs and throw.
 */
export function weightedPick<T>(rng: Rng, entries: readonly Weighted<T>[]): T {
  let total = 0;
  for (const entry of entries) {
    if (!Number.isFinite(entry.weight) || entry.weight < 0) {
      throw new RangeError(`weightedPick: invalid weight ${entry.weight}`);
    }
    total += entry.weight;
  }
  if (total <= 0) {
    throw new RangeError('weightedPick: total weight must be greater than 0');
  }

  let roll = rng() * total;
  for (const entry of entries) {
    if (roll < entry.weight) {
      return entry.item;
    }
    roll -= entry.weight;
  }
  // Floating-point rounding can leave `roll` a hair above the last bucket; fall back to the
  // last item with a non-zero weight.
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i]!;
    if (entry.weight > 0) {
      return entry.item;
    }
  }
  throw new RangeError('weightedPick: unreachable');
}
