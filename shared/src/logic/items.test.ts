import { describe, expect, it } from 'vitest';
import { createRng } from '../rng';
import {
  CONSUMABLES,
  getItemDef,
  itemDisplayName,
  itemWeight,
  LOOT_CONFIG,
  makeItem,
  makePart,
  PARTS,
  partStats,
  RARITY,
  respawnSecondsFor,
  rollLoot,
  rollTier,
  validateItemData,
  weightedPick,
  type PartDef,
} from './items';

const part = (id: string): PartDef => {
  const def = getItemDef(id);
  if (def?.kind !== 'part') throw new Error(`${id} is not a part`);
  return def;
};

describe('item data', () => {
  it('has no mistakes in the JSON files', () => {
    expect(validateItemData()).toEqual([]);
  });

  it('has at least 30 part types and every consumable from the spec', () => {
    expect(PARTS.length).toBeGreaterThanOrEqual(30);
    const ids = CONSUMABLES.map((c) => c.id);
    for (const id of [
      'chocolate_milk',
      'protein_bar',
      'non',
      'samsa',
      'plov',
      'lagman',
      'shashlik',
      'kompot',
      'green_tea',
      'ayran',
      'halva',
      'navvot',
      'golden_chocolate_milk',
    ]) {
      expect(ids).toContain(id);
    }
  });

  it('lets Non stack to 5 and keeps Golden Chocolate Milk Quantum', () => {
    expect(getItemDef('non')).toMatchObject({ maxStack: 5 });
    expect(getItemDef('golden_chocolate_milk')).toMatchObject({ tier: 5 });
  });

  it('keeps the Quantum Chip at tier 5 only and the keycard out of loot', () => {
    expect(part('quantum_chip')).toMatchObject({ tierMin: 5, tierMax: 5 });
    expect(part('server_keycard').lootable).toBe(false);
  });
});

describe('weightedPick', () => {
  it('follows the weights roughly', () => {
    const rng = createRng('weights');
    const counts = { a: 0, b: 0 };
    for (let i = 0; i < 10_000; i++) counts[weightedPick(rng, { a: 3, b: 1 }) as 'a' | 'b']++;
    expect(counts.a / 10_000).toBeGreaterThan(0.72);
    expect(counts.a / 10_000).toBeLessThan(0.78);
  });

  it('returns undefined when nothing can be picked', () => {
    expect(weightedPick(createRng(1), {})).toBeUndefined();
    expect(weightedPick(createRng(1), { a: 0 })).toBeUndefined();
  });
});

describe('rollTier', () => {
  it('matches the 50/30/14/5/1 drop weights', () => {
    const rng = createRng('tiers');
    const counts = [0, 0, 0, 0, 0, 0];
    const n = 50_000;
    for (let i = 0; i < n; i++) counts[rollTier(rng)]!++;
    const total = RARITY.reduce((sum, r) => sum + r.dropWeight, 0);
    for (const r of RARITY) {
      expect(counts[r.tier]! / n).toBeCloseTo(r.dropWeight / total, 1);
    }
  });
});

describe('parts', () => {
  it('scales stats with tier and quality', () => {
    const gpu = part('gpu');
    const low = partStats(gpu, 1, 0).power!;
    const mid = partStats(gpu, 3, 50).power!;
    const high = partStats(gpu, 5, 100).power!;
    expect(mid).toBe(gpu.stats.power);
    expect(low).toBeLessThan(mid);
    expect(high).toBeGreaterThan(mid);
    expect(high).toBeCloseTo(gpu.stats.power! * 1.6 * 1.25, 1);
  });

  it('clamps the tier into the part range and picks a matching brand', () => {
    const rng = createRng('brand');
    const chip = makePart(part('quantum_chip'), 1, rng, 'x1');
    expect(chip.tier).toBe(5);
    const fan = makePart(part('cooling_fan'), 3, rng, 'x2');
    expect(['ByteForge', 'Chillwerk', 'Polar Pine']).toContain(fan.brand);
    expect(fan.quality).toBeGreaterThanOrEqual(0);
    expect(fan.quality).toBeLessThanOrEqual(100);
    expect(fan.stats!.heat).toBeLessThan(0);
  });

  it('names items like the spec: "Overclocked GPU"', () => {
    expect(itemDisplayName({ defId: 'gpu', tier: 3 })).toBe('Overclocked GPU');
    expect(itemDisplayName({ defId: 'samsa', tier: 2 })).toBe('Samsa');
  });

  it('computes stack weight', () => {
    expect(itemWeight({ defId: 'non', count: 4 })).toBeCloseTo(1, 5);
  });
});

describe('rollLoot', () => {
  it('is deterministic for the same seed', () => {
    const a = rollLoot('pc', createRng('same'), 'u');
    const b = rollLoot('pc', createRng('same'), 'u');
    expect(a).toEqual(b);
  });

  it('only gives food at the food stalls and only zone items elsewhere', () => {
    const rng = createRng('zones');
    for (const [zone, table] of Object.entries(LOOT_CONFIG.zones)) {
      for (let i = 0; i < 400; i++) {
        const item = rollLoot(zone as keyof typeof LOOT_CONFIG.zones, rng, 'u');
        const allowed =
          item.defId in table.parts ||
          item.defId in table.food ||
          item.defId in LOOT_CONFIG.special.items ||
          item.defId === LOOT_CONFIG.golden.item;
        expect(allowed, `${item.defId} in ${zone}`).toBe(true);
        const def = getItemDef(item.defId)!;
        if (def.kind === 'part') {
          expect(item.tier).toBeGreaterThanOrEqual(def.tierMin);
          expect(item.tier).toBeLessThanOrEqual(def.tierMax);
        }
      }
    }
  });

  it('makes supermarket loot mostly food and PC loot mostly parts', () => {
    const rng = createRng('mix');
    let food = 0;
    for (let i = 0; i < 2000; i++) {
      if (getItemDef(rollLoot('supermarket', rng, 'u').defId)?.kind === 'consumable') food++;
    }
    expect(food / 2000).toBeGreaterThan(0.75);
    let parts = 0;
    for (let i = 0; i < 2000; i++) {
      if (getItemDef(rollLoot('pc', rng, 'u').defId)?.kind === 'part') parts++;
    }
    expect(parts / 2000).toBeGreaterThan(0.85);
  });

  it('makes rarer items respawn more slowly', () => {
    const rng = createRng('respawn');
    const t1 = respawnSecondsFor(makePart(part('gpu'), 1, rng, 'a'));
    const t5 = respawnSecondsFor(makePart(part('gpu'), 5, rng, 'b'));
    const food = respawnSecondsFor(makeItem('samsa', rng, 'c')!);
    expect(t5).toBeGreaterThan(t1);
    expect(food).toBeLessThan(t1);
  });

  it('refuses to make unknown items', () => {
    expect(makeItem('quantum_toaster', createRng(1), 'x')).toBeUndefined();
  });
});

describe('names with a rarity', () => {
  it('never say the same word twice', () => {
    expect(itemDisplayName({ defId: 'quantum_chip', tier: 5 })).toBe('Quantum Chip');
    expect(itemDisplayName({ defId: 'gpu', tier: 5 })).toBe('Quantum GPU');
    expect(itemDisplayName({ defId: 'gpu', tier: 1 })).toMatch(/^Refurbished GPU$/);
  });
});
