import { describe, expect, it } from 'vitest';
import {
  RARITIES,
  colorToCss,
  getRarity,
  isRarityTier,
  rollRarity,
  type RarityTier,
} from './rarity';
import { mulberry32 } from './rng';

describe('rarity tiers', () => {
  it('has the five tiers from the spec, in order', () => {
    expect(RARITIES.map((r) => r.name)).toEqual([
      'Refurbished',
      'Stock',
      'Overclocked',
      'Prototype',
      'Quantum',
    ]);
    RARITIES.forEach((r, index) => expect(r.tier).toBe(index + 1));
  });

  it('gets rarer with every tier', () => {
    for (let i = 1; i < RARITIES.length; i++) {
      expect(RARITIES[i]!.dropWeight).toBeLessThan(RARITIES[i - 1]!.dropWeight);
    }
  });

  it('getRarity returns the matching tier', () => {
    expect(getRarity(5).name).toBe('Quantum');
    expect(getRarity(1).id).toBe('refurbished');
  });

  it('isRarityTier accepts only 1..5', () => {
    for (const ok of [1, 2, 3, 4, 5]) expect(isRarityTier(ok)).toBe(true);
    for (const bad of [0, 6, 2.5, '3', null, undefined]) expect(isRarityTier(bad)).toBe(false);
  });

  it('rollRarity is deterministic with a seeded RNG', () => {
    const a = mulberry32(1234);
    const b = mulberry32(1234);
    for (let i = 0; i < 500; i++) expect(rollRarity(a)).toBe(rollRarity(b));
  });

  it('rollRarity matches the configured drop weights', () => {
    const rng = mulberry32(77);
    const samples = 200_000;
    const counts: Record<RarityTier, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (let i = 0; i < samples; i++) counts[rollRarity(rng)]++;
    const totalWeight = RARITIES.reduce((sum, r) => sum + r.dropWeight, 0);
    for (const r of RARITIES) {
      expect(counts[r.tier] / samples).toBeCloseTo(r.dropWeight / totalWeight, 2);
    }
  });

  it('colorToCss pads to six hex digits', () => {
    expect(colorToCss(0x00ff00)).toBe('#00ff00');
    expect(colorToCss(0x000001)).toBe('#000001');
    expect(colorToCss(0xffa51f)).toBe('#ffa51f');
  });
});
