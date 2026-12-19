import { weightedPick, type Rng } from './rng';

/**
 * The five rarity tiers from Section 7.1. In Phase 0 the demo cube uses them so the very
 * first server roll you see is a preview of the loot system.
 */
export type RarityTier = 1 | 2 | 3 | 4 | 5;

export interface RarityInfo {
  readonly tier: RarityTier;
  readonly id: 'refurbished' | 'stock' | 'overclocked' | 'prototype' | 'quantum';
  readonly name: string;
  /** Hex color as a number (0xRRGGBB), which Three.js and CSS helpers both accept. */
  readonly color: number;
  /** Relative drop weight: higher means more common. */
  readonly dropWeight: number;
}

export const RARITIES: readonly RarityInfo[] = [
  { tier: 1, id: 'refurbished', name: 'Refurbished', color: 0x9aa0a6, dropWeight: 50 },
  { tier: 2, id: 'stock', name: 'Stock', color: 0x3ecf6e, dropWeight: 30 },
  { tier: 3, id: 'overclocked', name: 'Overclocked', color: 0x3b8bff, dropWeight: 13 },
  { tier: 4, id: 'prototype', name: 'Prototype', color: 0xb05cff, dropWeight: 5 },
  { tier: 5, id: 'quantum', name: 'Quantum', color: 0xffa51f, dropWeight: 2 },
];

export function isRarityTier(value: unknown): value is RarityTier {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5;
}

export function getRarity(tier: RarityTier): RarityInfo {
  // RARITIES is ordered by tier, so tier N lives at index N-1.
  return RARITIES[tier - 1]!;
}

/** Rolls a tier using the drop weights. Pure: all randomness comes from the `rng` argument. */
export function rollRarity(rng: Rng): RarityTier {
  return weightedPick(
    rng,
    RARITIES.map((r) => ({ item: r.tier, weight: r.dropWeight })),
  );
}

/** Formats 0xRRGGBB as a CSS "#rrggbb" string. */
export function colorToCss(color: number): string {
  return `#${(color & 0xffffff).toString(16).padStart(6, '0')}`;
}
