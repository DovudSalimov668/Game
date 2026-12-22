# Devlog: Phase 4, fully random fusion

**Date:** December 2026

## What was built

- `fuse(parts, rng)`: a pure, seeded function. Any 2-4 parts make an item; the power score
  (tier, quality, number of parts) drives the output tier and the stats, and a small optional tag
  bias nudges the category.
- Data files: 44 item bases in 7 categories (ranged, melee, armor, back, gadget, food maker, junk),
  33 affixes (positive, mixed, cursed), 12 legendary jackpots. Checked at server start and in tests.
- Fusion Workbenches: two in the atrium, one at the back of every repair shop, drawn as steel
  tables with a glowing fusion core and a FUSION sign.
- The server-side fusion channel (3-6 s): parts are locked, damage or walking away cancels it,
  and the result is rolled only at the end with a crypto-random seed.
- Jackpots: a mall-wide chat announcement, a toast for everyone and a golden beam over the bench.
- Disassembly (1-2 parts back, lower quality), affix rerolls (cost one part), food makers that
  produce while carried (Samovar, Tandoor Module, Ayran Fridge, Golden Kazan).
- The fusion screen: slots, power stars, risk text, a slot-machine reel of silhouettes with
  sparks and procedural sound, a result card. A collection log (J) saved in localStorage.
- 46 new procedural item models, tooltips for fused items, `npm run fusion-sim`, new attacks in
  the evil client, `docs/FUSION.md`.
- 555 automated tests (127 new), including the five required by spec 8.6.

## Key concepts learned

- Pure functions with an injected RNG: deterministic tests, unpredictable production.
- Why to roll the result at the end of the channel (no peeking, no save-scumming).
- Weighted random choice, blending two weight tables, a small multiplicative bias.
- Statistical tests: checking averages and rates over thousands of rolls, with a tolerance based
  on the binomial standard deviation.
- Locking resources during a long action instead of removing them.
- Points for particles, `fog: false` for a beam that should be seen from everywhere.
- Web Audio oscillators for tiny procedural sounds.

## Problems hit and how they were solved

- **Cursed affixes were too common** (about 29% of items from the best parts). Lowering every
  cursed affix's weight to 2 brought it to about 9-20% depending on the inputs.
- **The jackpot beam flew around the mall.** It was placed at the bench inside a group that
  spun around the world's centre, so the beam circled 11 m away. The group now stands on the
  bench and spins in place.
- **"-30% heat" showed up on a baton that has no heat.** Affixes now only roll on items whose
  stats they change (or when they have a special effect, or are pure flavour like RGB-Lit).
- **Two item models stuck 2 cm into the floor** (the launchers' grip); the model test caught it.
- **The test machine became very slow** (about 2 frames per second without a GPU, the same for
  the Phase 3.1 build), so each chat command in the browser test took ~30 seconds. The test uses
  a smaller window and clicks buttons through the page instead of moving the mouse.

## Measurements

- `npm run fusion-sim` (10,000 fusions each):

| Inputs                     | Power | Refurbished | Prototype+ | Jackpots | Junk |
| -------------------------- | ----- | ----------- | ---------- | -------- | ---- |
| 2 Refurbished, low quality | 0.02  | 53%         | 5%         | 0.6%     | 8%   |
| 3 random parts             | 0.37  | 35%         | 27%        | 1.3%     | 7%   |
| 4 Overclocked              | 0.62  | 22%         | 43%        | 2.2%     | 7%   |
| 4 Quantum, high quality    | 0.98  | 3%          | 66%        | 5.1%     | 6%   |

- Draw calls in the concourse with items: about 103 (Phase 3.1: 104).

Add your own: FPS at a workbench while the reel spins, from F3.

## Screenshots to take

Save them in `docs/devlog/screenshots/`. My reference images are in `docs/devlog/reference/`.

| File                        | What it shows                                    |
| --------------------------- | ------------------------------------------------ |
| `phase-4-workbench.png`     | A workbench in the atrium with the [F] prompt    |
| `phase-4-fusion-ready.png`  | Parts in the slots, power stars and risk text    |
| `phase-4-fusion-spin.png`   | The reel spinning (silhouettes, sparks)          |
| `phase-4-fusion-result.png` | The result card with affixes and serial          |
| `phase-4-jackpot.png`       | The gold flash, chat announcement and beam       |
| `phase-4-reroll.png`        | Reroll mode with an item and a part              |
| `phase-4-collection.png`    | The collection log with some discovered items    |
| `phase-4-fusion-sim.png`    | The output of `npm run fusion-sim` in PowerShell |
