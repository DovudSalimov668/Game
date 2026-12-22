# How random fusion works

Spec Section 8, as built in Phase 4. Code: `shared/src/logic/fusion.ts` (pure functions, no
clock, no `Math.random`). Data: `shared/src/data/fusionTables.json`, `affixes.json`,
`jackpots.json`. Balance tool: `npm run fusion-sim`.

## The one design rule

**What** you get is random. **How strong** it is follows what you put in. Two Refurbished parts
can still roll a Quantum railgun (rarely), and four Quantum parts can still roll a Dead Pixel
(rarely), but on average better parts give better items.

## Who rolls the dice

```text
browser                         server                                   shared/fusion.ts
───────                         ──────                                   ────────────────
fuse {bench, uids} ───────────► checks: bench close? parts yours?
                                 2-4 different parts? bench free?
                ◄──────────────  fusion started {endsAt}   (no result in it!)
reel spins 3-6 s                 ...channel runs; damage or walking away cancels...
                                 endsAt reached:
                                   seed = crypto.randomInt(...)
                                   fuse(parts, createRng(seed)) ───────► the item
                ◄──────────────  fusion done {item}
reel stops on it
```

Why the RNG is passed in instead of created inside `fuse()`:

- **Tests** pass `createRng(1234)` and get exactly the same item every time, so "same seed + same
  parts = identical result" is a real, checkable test.
- **The game** passes an RNG seeded with `crypto.randomInt` on the server. The browser never sees
  the seed, and the result doesn't exist until the channel ends, so nobody can predict it or
  reroll it by trying again.

## The steps inside `fuse(parts, rng)`

1. **Validate**: 2-4 parts, no part twice, all known, all fusable (parts, or junk as a booster;
   not food, finished items or the story keycard).
2. **Power score** (0..1) = 80% the average strength of the inputs + 20% how many you used.
   A part's strength = 80% its tier + 20% its quality. Junk boosters count as 0.6.
3. **Jackpot?** chance = 0.5% at power 0 up to 5% at power 1 (curve 1.5), +2% per Golden Cable.
   A jackpot is a random entry from `jackpots.json`, always tier 5.
4. Otherwise **tier**: weights for tiers 1-5 blended between `tierWeights.lowPower` and
   `tierWeights.highPower` by the power score.
5. **Category**: near-equal weights (ranged 18, melee 15, armor 17, back 12, gadget 18, maker 12,
   junk 8), each raised by `flavorBias` (0.1 = +10%) for every input tag that matches the
   category. Set `flavorBias` to 0 and tags stop mattering at all.
6. **Base**: a random base from that category (44 bases in total).
7. **Stats**: for each stat, a roll inside the base's range, ±15% spread, then times the tier's
   stat multiplier (0.6 ... 1.6) and the power factor (0.9 ... 1.1). For "lower is better" stats
   (heat, energy, cooldown, food timer) it divides instead, so better items run cooler.
8. **Affixes**: how many (0-3) comes from `affixCount` for the tier; which ones are weighted picks
   among the affixes allowed for that category. A Cursed USB in the mix makes cursed affixes 4×
   more likely. Each affix changes stats by percent (only stats the item has) and maybe its weight.
9. **Name**: `[first prefix] [random brand] [base] [first suffix]`, e.g. "Overvolted Voltrix Beam
   Rifle of Thermal Throttling". With a Cursed USB the brand is always "Unknown Origin". Jackpots
   keep their own name.
10. **Serial** `OC-XXXX-XXXX`, the power score and the list of input parts are saved on the item
    for the tooltip and for disassembly.

## Other actions

- **Disassemble**: a fused item breaks into 1-2 of the parts that went in, with 40-70% of their
  quality. Junk boosters that went in don't come back.
- **Reroll affixes**: costs one part. Keeps base, tier, base stats, brand and serial; rolls a new
  set of affixes on top of the saved base stats.
- **Makers** (Samovar, Tandoor Module, Ayran Fridge, the Golden Kazan jackpot) make their food on
  a timer while you carry them. Everything else is equipped and used from Phase 5 (combat).

## How to add things

- **A new item base**: add an entry to `bases` in `fusionTables.json` with `id`, `name`,
  `category`, `weight`, `stats` (ranges at tier 3), `model` (a shape from
  `client/src/render/itemModels.ts`), `flavor`. Armor needs a `slot`, makers need `produces`
  and a `produceEvery` stat. Run `npm test`: `validateFusionData()` and the model test catch typos.
- **A new affix**: add to `affixes.json` with `position` (prefix/suffix), `kind`
  (positive/mixed/cursed), `weight`, `categories` (or `["any"]`), `mods` in percent, and `text`.
- **A new jackpot**: add to `jackpots.json` like a base, plus `special` (the mechanic, in words).
  Its stats are final values (no tier scaling).
- **A new stat**: add it to `stats` in `fusionTables.json` with its label, unit, decimals and
  whether higher or lower is better.

Then run `npm run fusion-sim` and look at what changed.
