/**
 * npm run fusion-sim  [-- --n 10000] [-- --bias 0]
 *
 * Simulates many fusions with the REAL fuse() and data files and prints what
 * comes out: tiers, categories, jackpots and affixes, for a few typical
 * inputs. Change a number in fusionTables.json / affixes.json / jackpots.json,
 * run this again, and you see the effect before anyone plays.
 */
import {
  createRng,
  fuse,
  FUSION_CONFIG,
  getAffix,
  jackpotChance,
  makePart,
  PARTS,
  powerScore,
  rarityOf,
  type ItemInstance,
  type Rng,
  type Tier,
} from '@overclock/shared';

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`);
  const value = i >= 0 ? Number(process.argv[i + 1]) : NaN;
  return Number.isFinite(value) ? value : fallback;
}

const N = Math.max(100, Math.min(1_000_000, Math.round(arg('n', 10_000))));
const bias = arg('bias', FUSION_CONFIG.flavorBias);
// The flavour bias is one number in fusionTables.json; --bias tries another value without editing it.
(FUSION_CONFIG as { flavorBias: number }).flavorBias = bias;

const lootable = PARTS.filter(
  (p) => p.lootable && p.id !== 'golden_cable' && p.id !== 'cursed_usb',
);
let uid = 0;

function parts(
  rng: Rng,
  count: number,
  tiers: readonly Tier[],
  quality: [number, number],
): ItemInstance[] {
  return Array.from({ length: count }, () => {
    const tier = rng.pick(tiers);
    const p = makePart(rng.pick(lootable), tier, rng, `s${uid++}`);
    return { ...p, tier, quality: rng.int(quality[0], quality[1]) };
  });
}

const PRESETS: { name: string; make: (rng: Rng) => ItemInstance[] }[] = [
  { name: 'Junk: 2 Refurbished, low quality', make: (r) => parts(r, 2, [1], [0, 30]) },
  { name: 'Typical: 3 random parts', make: (r) => parts(r, 3, [1, 1, 2, 2, 3, 4], [0, 100]) },
  { name: 'Good: 4 Overclocked', make: (r) => parts(r, 4, [3], [30, 90]) },
  { name: 'Best: 4 Quantum, high quality', make: (r) => parts(r, 4, [5], [80, 100]) },
];

const pct = (n: number) => `${((n / N) * 100).toFixed(1).padStart(5)}%`;

console.log(`Fusion simulator: ${N.toLocaleString()} fusions per row, flavour bias ${bias}\n`);
for (const preset of PRESETS) {
  const rng = createRng(`sim:${preset.name}`);
  const tiers = [0, 0, 0, 0, 0];
  const categories: Record<string, number> = {};
  const bases: Record<string, number> = {};
  let jackpots = 0;
  let affixes = 0;
  let cursed = 0;
  let power = 0;
  let expectedJackpot = 0;
  for (let i = 0; i < N; i++) {
    const input = preset.make(rng);
    const p = powerScore(input);
    power += p;
    expectedJackpot += jackpotChance(p, input);
    const result = fuse(input, createRng(rng.int(0, 2 ** 31)));
    if (!result.ok) throw new Error(result.error);
    const f = result.item.fused!;
    tiers[result.item.tier - 1]!++;
    categories[f.category] = (categories[f.category] ?? 0) + 1;
    bases[result.item.defId] = (bases[result.item.defId] ?? 0) + 1;
    if (f.jackpot) jackpots++;
    affixes += f.affixes.length;
    if (f.affixes.some((a) => getAffix(a)?.kind === 'cursed')) cursed++;
  }
  console.log(`=== ${preset.name}  (average power ${(power / N).toFixed(2)}) ===`);
  console.log('Tiers:     ' + tiers.map((n, i) => `${rarityOf(i + 1).name} ${pct(n)}`).join('  '));
  console.log(
    'Category:  ' +
      Object.entries(categories)
        .sort((a, b) => b[1] - a[1])
        .map(([c, n]) => `${c} ${pct(n)}`)
        .join('  '),
  );
  console.log(
    `Jackpots:  ${pct(jackpots)} (config says ${((expectedJackpot / N) * 100).toFixed(2)}%)   ` +
      `affixes per item ${(affixes / N).toFixed(2)}   with a cursed affix ${pct(cursed)}`,
  );
  const top = Object.entries(bases)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([id, n]) => `${id} ${pct(n)}`)
    .join('  ');
  console.log(`Top bases: ${top}\n`);
}
