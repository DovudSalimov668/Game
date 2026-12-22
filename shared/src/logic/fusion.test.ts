import { describe, expect, it } from 'vitest';
import { createRng, type Rng } from '../rng';
import {
  AFFIXES,
  applyAffixes,
  baseStatBounds,
  categoryWeights,
  disassemble,
  fuse,
  FUSION_CONFIG,
  fusionChannelSeconds,
  getAffix,
  jackpotChance,
  powerScore,
  powerStars,
  rerollAffixes,
  riskText,
  missingWeaponStats,
  validateFusionData,
  validateFusionInput,
} from './fusion';
import {
  FUSED_BASES,
  getItemDef,
  itemWeight,
  JACKPOTS,
  makeConsumable,
  makePart,
  PARTS,
  type ConsumableDef,
  type FusedDef,
  type ItemInstance,
  type PartDef,
  type Tier,
} from './items';

const lootable = PARTS.filter(
  (p) => p.lootable && p.id !== 'golden_cable' && p.id !== 'cursed_usb',
);
let uidCounter = 0;
const uid = () => `u${uidCounter++}`;

function part(id: string, tier: Tier, quality = 50): ItemInstance {
  const def = getItemDef(id) as PartDef;
  const item = makePart(def, tier, createRng(1), uid());
  // makePart clamps to the part's tier range; force the tier/quality we want for power tests.
  return { ...item, tier, quality };
}

/** n random lootable parts at a given tier (any part, any mix). */
function randomParts(rng: Rng, n: number, tier?: Tier): ItemInstance[] {
  const out: ItemInstance[] = [];
  for (let i = 0; i < n; i++) {
    const def = rng.pick(lootable);
    const t = tier ?? (rng.int(1, 5) as Tier);
    out.push({ ...makePart(def, t, rng, uid()), tier: t });
  }
  return out;
}

const junkFor = (rng: Rng): ItemInstance[] =>
  randomParts(rng, 2, 1).map((p) => ({ ...p, quality: 0 }));
const quantumFour = (rng: Rng): ItemInstance[] =>
  randomParts(rng, 4, 5).map((p) => ({ ...p, quality: 100 }));

describe('fusion data', () => {
  it('has no mistakes and meets the spec minimums (40 bases, 25 affixes, 12 jackpots)', () => {
    expect(validateFusionData()).toEqual([]);
    expect(FUSED_BASES.length).toBeGreaterThanOrEqual(40);
    expect(AFFIXES.length).toBeGreaterThanOrEqual(25);
    expect(JACKPOTS.length).toBeGreaterThanOrEqual(12);
  });

  it('reports a melee weapon with "range" instead of "reach"', () => {
    expect(missingWeaponStats('x', 'melee', { damage: 1, rate: 1, range: 2 })).toEqual([
      'x: a melee weapon needs the stat "reach"',
    ]);
    expect(missingWeaponStats('x', 'armor', { armor: 1 })).toEqual([]);
  });

  it('has positive, mixed and cursed affixes', () => {
    const kinds = new Set(AFFIXES.map((a) => a.kind));
    expect([...kinds].sort()).toEqual(['cursed', 'mixed', 'positive']);
  });
});

describe('fuse(): determinism', () => {
  it('same seed + same parts gives the identical item', () => {
    const parts = randomParts(createRng('parts'), 3);
    const a = fuse(parts, createRng(1234));
    const b = fuse(parts, createRng(1234));
    expect(a).toEqual(b);
    const c = fuse(parts, createRng(1235));
    expect(c).not.toEqual(a); // a different seed (almost surely) gives something else
  });
});

describe('fuse(): every valid 2-4 part combo works (fuzz, 10,000 combos)', () => {
  it('never crashes, stays within bounds and always has a name', () => {
    const rng = createRng('fuzz');
    for (let i = 0; i < 10_000; i++) {
      const n = rng.int(2, 4);
      const inputs = randomParts(rng, n);
      // Sometimes add a junk booster or a special part.
      if (n < 4 && rng.chance(0.1)) {
        inputs.push({ uid: uid(), defId: 'dead_pixel', tier: 1, count: 1, fused: undefined });
      }
      const result = fuse(inputs, createRng(i));
      expect(result.ok, JSON.stringify(inputs.map((p) => p.defId))).toBe(true);
      if (!result.ok) continue;
      const { item } = result;
      const def = getItemDef(item.defId) as FusedDef;
      expect(def.kind).toBe('fused');
      expect(item.tier).toBeGreaterThanOrEqual(1);
      expect(item.tier).toBeLessThanOrEqual(5);
      const f = item.fused!;
      expect(f.name.trim().length).toBeGreaterThan(0);
      expect(f.serial).toMatch(/^OC-[0-9A-F]{4}-[0-9A-F]{4}$/);
      expect(f.parts).toHaveLength(inputs.length);
      expect(f.affixes.length).toBeLessThanOrEqual(3);
      expect(new Set(f.affixes).size).toBe(f.affixes.length);
      expect(f.weight).toBeGreaterThan(0);
      expect(itemWeight(item)).toBe(f.weight);
      expect(Object.keys(f.baseStats).sort()).toEqual(Object.keys(def.stats).sort());
      for (const [stat, value] of Object.entries(f.baseStats)) {
        const [lo, hi] = baseStatBounds(def, stat);
        expect(value, `${def.id}.${stat}`).toBeGreaterThanOrEqual(lo);
        expect(value, `${def.id}.${stat}`).toBeLessThanOrEqual(hi);
      }
      for (const value of Object.values(f.stats)) expect(Number.isFinite(value)).toBe(true);
      if (def.produces) expect(def.produces).toContain(f.produces);
    }
  });
});

describe('fuse(): power matters', () => {
  it('power score goes from 0 (two junk parts) to 1 (four perfect Quantum parts)', () => {
    expect(powerScore([part('cpu', 1, 0), part('gpu', 1, 0)])).toBe(0);
    const four = [
      part('cpu', 5, 100),
      part('gpu', 5, 100),
      part('lens', 5, 100),
      part('psu', 5, 100),
    ];
    expect(powerScore(four)).toBe(1);
    expect(powerStars(0)).toBe(1);
    expect(powerStars(1)).toBe(5);
    // 4 parts beat 2 parts of the same quality.
    const two = four.slice(0, 2).map((p) => ({ ...p, tier: 3 as Tier, quality: 50 }));
    const fourMid = four.map((p) => ({ ...p, tier: 3 as Tier, quality: 50 }));
    expect(powerScore(fourMid)).toBeGreaterThan(powerScore(two));
  });

  it('higher power score gives a higher average tier (statistical, 4,000 rolls each)', () => {
    const average = (make: (rng: Rng) => ItemInstance[]) => {
      const rng = createRng('avg');
      let sum = 0;
      const n = 4000;
      for (let i = 0; i < n; i++) {
        const r = fuse(make(rng), createRng(rng.int(0, 1e9)));
        if (r.ok) sum += r.item.tier;
      }
      return sum / n;
    };
    const low = average(junkFor);
    const mid = average((rng) => randomParts(rng, 3, 3));
    const high = average(quantumFour);
    expect(mid).toBeGreaterThan(low + 0.3);
    expect(high).toBeGreaterThan(mid + 0.3);
    // ...but low power can still roll high and high power can still roll low.
    const rng = createRng('surprise');
    let lowRolledHigh = false;
    let highRolledLow = false;
    for (let i = 0; i < 4000 && !(lowRolledHigh && highRolledLow); i++) {
      const a = fuse(junkFor(rng), createRng(i));
      const b = fuse(quantumFour(rng), createRng(i + 1e6));
      if (a.ok && a.item.tier >= 4) lowRolledHigh = true;
      if (b.ok && b.item.tier <= 2) highRolledLow = true;
    }
    expect(lowRolledHigh).toBe(true);
    expect(highRolledLow).toBe(true);
  });

  it('stronger parts give stronger stats on the same base (median damage)', () => {
    const damages = (make: (rng: Rng) => ItemInstance[]) => {
      const rng = createRng('dmg');
      const out: number[] = [];
      for (let i = 0; out.length < 300 && i < 50_000; i++) {
        const r = fuse(make(rng), createRng(i));
        if (r.ok && r.item.defId === 'beam_rifle') out.push(r.item.fused!.baseStats.damage!);
      }
      return out.sort((a, b) => a - b)[Math.floor(out.length / 2)]!;
    };
    expect(damages(quantumFour)).toBeGreaterThan(damages(junkFor));
  });
});

describe('fuse(): jackpots', () => {
  it('jackpot chance is 0.5% at power 0 and 5% at power 1', () => {
    expect(jackpotChance(0)).toBeCloseTo(0.005, 5);
    expect(jackpotChance(1)).toBeCloseTo(0.05, 5);
  });

  it.each([
    ['two junk parts', junkFor],
    ['four Quantum parts', quantumFour],
  ] as const)('the jackpot rate with %s roughly matches the config', (_, make) => {
    const rng = createRng(`jackpot-${make.name}`);
    const n = 40_000;
    let hits = 0;
    let expected = 0;
    for (let i = 0; i < n; i++) {
      const parts = make(rng);
      expected += jackpotChance(powerScore(parts), parts);
      const r = fuse(parts, createRng(rng.int(0, 2 ** 31)));
      if (r.ok && r.item.fused!.jackpot) hits++;
    }
    const rate = hits / n;
    const want = expected / n;
    // Within 4 standard deviations of a binomial with this n.
    const sigma = Math.sqrt((want * (1 - want)) / n);
    expect(Math.abs(rate - want)).toBeLessThan(4 * sigma + 0.0005);
  });

  it('a jackpot is always tier 5 with its legendary name', () => {
    const rng = createRng('find-jackpot');
    for (let i = 0; i < 20_000; i++) {
      const r = fuse(quantumFour(rng), createRng(i));
      if (r.ok && r.item.fused!.jackpot) {
        expect(r.item.tier).toBe(5);
        expect(r.item.fused!.name).toBe(getItemDef(r.item.defId)!.name);
        return;
      }
    }
    throw new Error('no jackpot in 20,000 strong fusions');
  });

  it('a golden cable raises the jackpot chance', () => {
    const plain = [part('cpu', 3), part('gpu', 3)];
    const golden = [part('cpu', 3), part('golden_cable', 3)];
    expect(jackpotChance(powerScore(golden), golden)).toBeGreaterThan(
      jackpotChance(powerScore(plain), plain),
    );
  });
});

describe('fuse(): rejects bad input', () => {
  const rng = createRng('bad');
  it.each([
    ['1 part', () => randomParts(rng, 1)],
    ['5 parts', () => randomParts(rng, 5)],
    [
      'the same part twice',
      () => {
        const p = randomParts(rng, 1)[0]!;
        return [p, p];
      },
    ],
    [
      'an unknown part',
      () => [...randomParts(rng, 1), { uid: 'x', defId: 'warp_core', tier: 3 as Tier, count: 1 }],
    ],
    [
      'food',
      () => [...randomParts(rng, 1), makeConsumable(getItemDef('samsa') as ConsumableDef, 'food')],
    ],
    ['the server keycard', () => [...randomParts(rng, 1), part('server_keycard', 5)]],
  ])('%s', (_, make) => {
    const parts = make();
    expect(validateFusionInput(parts)).not.toBeNull();
    const result = fuse(parts, createRng(1));
    expect(result.ok).toBe(false);
  });

  it('a finished fused item is not a part, but junk works as a booster', () => {
    const made = fuse(randomParts(rng, 2), createRng(5));
    if (!made.ok) throw new Error('fusion failed');
    const fusedNotJunk = { ...made.item, defId: 'beam_rifle' };
    expect(fuse([fusedNotJunk, ...randomParts(rng, 1)], createRng(1)).ok).toBe(false);
    const junk: ItemInstance = { uid: 'j', defId: 'e_waste_blob', tier: 1, count: 1 };
    expect(fuse([junk, ...randomParts(rng, 1)], createRng(1)).ok).toBe(true);
  });
});

describe('category roll and flavour bias', () => {
  it('tags pull the roll a little, and bias 0 turns it off', () => {
    const optic = [part('lens', 3), part('laser_diode', 3)];
    const withBias = categoryWeights(optic);
    const without = categoryWeights(optic, 0);
    expect(withBias.ranged).toBeGreaterThan(without.ranged);
    expect(without.ranged).toBe(FUSION_CONFIG.categories.ranged.weight);
    // Small: ranged gets at most +40% from four matching tags.
    expect(withBias.ranged / without.ranged).toBeLessThan(1.5);
  });

  it('every category shows up, junk about 8% of the time', () => {
    const rng = createRng('cats');
    const counts: Record<string, number> = {};
    const n = 10_000;
    for (let i = 0; i < n; i++) {
      const r = fuse(randomParts(rng, 3), createRng(i));
      if (r.ok) counts[r.item.fused!.category] = (counts[r.item.fused!.category] ?? 0) + 1;
    }
    for (const c of ['ranged', 'melee', 'armor', 'back', 'gadget', 'maker', 'junk']) {
      expect(counts[c] ?? 0, c).toBeGreaterThan(n * 0.04);
    }
    expect((counts.junk ?? 0) / n).toBeGreaterThan(0.05);
    expect((counts.junk ?? 0) / n).toBeLessThan(0.11);
  });
});

describe('UI helpers never leak the result', () => {
  it('risk text and channel time depend only on the inputs', () => {
    const parts = randomParts(createRng('ui'), 3);
    expect(riskText(parts)).toBe(riskText(parts));
    const seconds = fusionChannelSeconds(parts);
    expect(seconds).toBeGreaterThanOrEqual(3);
    expect(seconds).toBeLessThanOrEqual(6);
    expect(fusionChannelSeconds(quantumFour(createRng(1)))).toBe(6);
  });
});

describe('affixes', () => {
  it('change only stats the item has, and the weight', () => {
    const { stats, weight } = applyAffixes({ damage: 100, heat: 10 }, 2, [
      'overvolted',
      'featherweight',
    ]);
    expect(stats.damage).toBe(115);
    expect(stats.heat).toBe(11);
    expect(weight).toBeCloseTo(1.2, 5);
    const { stats: armorOnly } = applyAffixes({ armor: 20 }, 2, ['overvolted']);
    expect(armorOnly).toEqual({ armor: 20 });
  });

  it('the name is [prefix] [brand] [base] [suffix]', () => {
    const rng = createRng('names');
    for (let i = 0; i < 2000; i++) {
      const r = fuse(randomParts(rng, 3, 5), createRng(i));
      if (!r.ok || r.item.fused!.jackpot) continue;
      const f = r.item.fused!;
      const prefix = f.affixes.map(getAffix).find((a) => a?.position === 'prefix');
      const suffix = f.affixes.map(getAffix).find((a) => a?.position === 'suffix');
      if (prefix && suffix) {
        expect(f.name.startsWith(prefix.name)).toBe(true);
        expect(f.name.endsWith(suffix.name)).toBe(true);
        expect(f.name).toContain(f.brand);
        return;
      }
    }
    throw new Error('never rolled an item with a prefix and a suffix');
  });
});

describe('disassemble and reroll', () => {
  const rng = createRng('actions');
  const made = fuse(randomParts(rng, 4, 4), createRng(77));
  if (!made.ok) throw new Error('fusion failed');
  const item = made.item;

  it('disassemble gives back 1-2 of the input parts with lower quality', () => {
    for (let seed = 0; seed < 50; seed++) {
      const r = disassemble(item, createRng(seed), uid);
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      expect(r.items.length).toBeGreaterThanOrEqual(1);
      expect(r.items.length).toBeLessThanOrEqual(2);
      for (const p of r.items) {
        const source = item.fused!.parts.find((s) => s.defId === p.defId);
        expect(source).toBeDefined();
        expect(p.quality!).toBeLessThan(Math.max(1, source!.quality));
        expect(getItemDef(p.defId)?.kind).toBe('part');
      }
    }
  });

  it('disassemble refuses parts and food', () => {
    expect(disassemble(randomParts(rng, 1)[0]!, createRng(1), uid).ok).toBe(false);
  });

  it('reroll keeps base, tier, base stats and serial, and changes the affixes', () => {
    let changed = false;
    for (let seed = 0; seed < 30; seed++) {
      const r = rerollAffixes(item, randomParts(rng, 1)[0]!, createRng(seed));
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      const f = r.item.fused!;
      expect(r.item.defId).toBe(item.defId);
      expect(r.item.tier).toBe(item.tier);
      expect(f.baseStats).toEqual(item.fused!.baseStats);
      expect(f.serial).toBe(item.fused!.serial);
      if (f.affixes.join() !== item.fused!.affixes.join()) changed = true;
    }
    expect(changed).toBe(true);
  });

  it('reroll refuses junk and needs a real part', () => {
    const junk: ItemInstance = {
      ...item,
      defId: 'dead_pixel',
      fused: { ...item.fused!, category: 'junk' },
    };
    expect(rerollAffixes(junk, randomParts(rng, 1)[0]!, createRng(1)).ok).toBe(false);
    const food = makeConsumable(getItemDef('samsa') as ConsumableDef, 'f');
    expect(rerollAffixes(item, food, createRng(1)).ok).toBe(false);
  });
});

describe('affixes only where they do something', () => {
  it('never puts a stat affix on an item without that stat', () => {
    const rng = createRng('fit');
    for (let i = 0; i < 3000; i++) {
      const r = fuse(randomParts(rng, 3, 4), createRng(i));
      if (!r.ok) continue;
      const f = r.item.fused!;
      for (const id of f.affixes) {
        const a = getAffix(id)!;
        const mods = Object.keys(a.mods);
        if (mods.length === 0 || a.effect) continue;
        expect(
          mods.some((m) => m === 'weight' || m in f.baseStats),
          `${a.id} on ${r.item.defId}`,
        ).toBe(true);
      }
    }
  });
});
