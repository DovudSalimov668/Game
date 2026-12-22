# Phase 4 guide: fully random fusion

Plan, reasoning, commands and manual tests for Phase 4: Fusion Workbenches, the fusion screen
with its slot-machine reveal, 44 item bases, 33 affixes, 12 legendary jackpots, disassembly,
affix rerolls, food makers and the collection log. How the dice work in detail:
`docs/FUSION.md`.

---

## 1. The plan

### Files created or changed

| Path                                            | Why                                                                                                                 |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `shared/src/data/fusionTables.json`             | **New.** The rules as numbers (tier weights, category weights, bias, spread) and 44 bases.                          |
| `shared/src/data/affixes.json`                  | **New.** 33 affixes: 26 positive or mixed, 7 cursed; prefixes and suffixes.                                         |
| `shared/src/data/jackpots.json`                 | **New.** 12 legendary uniques, each with its special mechanic in words.                                             |
| `shared/src/logic/fusion.ts`                    | **New.** `fuse()`, power score, tier/category/affix rolls, names, `disassemble()`, `rerollAffixes()`, data checks.  |
| `shared/src/logic/fusion.test.ts`               | **New.** The tests from spec 8.6 and more (28).                                                                     |
| `shared/src/logic/workbench.ts`                 | **New.** "Am I close enough to this workbench?", used by client and server.                                         |
| `shared/src/logic/items.ts`                     | Fused item definitions (`FusedDef`) and the `fused` data on an item instance.                                       |
| `shared/src/mallgen/generateMall.ts`            | Workbenches: two in the atrium, one in every repair shop. No random numbers used.                                   |
| `shared/src/types/messages.ts`                  | Protocol 5: `fuse`, `cancelFusion`, `disassemble`, `rerollAffixes`; `fusion`, `jackpot`; busy benches in snapshots. |
| `server/src/Game.ts`                            | The fusion channel, locked parts, cancel on damage/walking away, jackpots, makers, `/luck`.                         |
| `server/src/Room.ts`, `validation.ts`           | Handlers with the usual 4 steps, fusion rate limit, the jackpot announcement.                                       |
| `server/src/Game.fusion.test.ts`                | **New.** 10 tests of the server rules.                                                                              |
| `server/src/tools/fusionSim.ts`                 | **New.** `npm run fusion-sim`.                                                                                      |
| `client/src/ui/fusionPanel.ts`                  | **New.** The workbench screen: slots, power stars, risk text, the reel, the result card.                            |
| `client/src/ui/collectionLog.ts`                | **New.** The collection log (J), saved in localStorage.                                                             |
| `client/src/render/workbenchFx.ts`              | **New.** Sparks over busy benches, the golden jackpot beam.                                                         |
| `client/src/render/sfx.ts`                      | **New.** Tiny procedural beeps for the reel (the full audio comes in Phase 9).                                      |
| `client/src/render/itemModels.ts`               | 46 new procedural models (rifles, hammers, helmets, samovar...).                                                    |
| `client/src/render/mallStyle.ts`                | Draws the workbenches (table, fusion core, clamps, FUSION sign, pink glow).                                         |
| `client/src/ui/itemTooltip.ts`                  | Tooltips for fused items: stats, affixes in color, special, serial, the parts used.                                 |
| `client/src/main.ts`, `index.html`, `style.css` | F and J keys, the "[F] Fusion Workbench" prompt, the two new screens.                                               |
| `docs/FUSION.md`                                | **New.** How fusion works and how to add bases, affixes and jackpots.                                               |
| `tools/evil-client.mjs`                         | New attacks: far-away fusion, fake benches, duplicates, 7 parts, spam, `/luck` without cheats.                      |

No new libraries this phase.

### How one fusion travels

```text
you press F next to a bench → the fusion screen opens (mouse is freed)
click/drag 2-4 parts into the slots → power stars + risk text (computed in your browser,
                                       from the inputs only: they can't leak the result)
FUSE → fuse {benchId, uids}
server: bench real and close? parts yours, 2-4, all different? bench free?
        → parts LOCKED, timer 3-6 s → "fusion started" (no result inside)
your reel spins through item silhouettes; sparks over the bench for everyone nearby
timer ends → server: new RNG from crypto.randomInt → fuse() → parts removed, item added
        → "fusion done {item}" → the reel stops on it, flash in its rarity colour
jackpot? → "jackpot" to everyone + chat "Dovud fused TWIN-CORE APOCALYPSE!" + golden beam
```

---

## 2. Key concepts, explained

**Pure function + injected RNG.** `fuse(parts, rng)` gets its randomness from the `rng` argument.
That's what makes it testable: a test passes `createRng(1234)` twice and checks both items are
identical. The server passes a new RNG per fusion, seeded with `crypto.randomInt` (a
cryptographically secure source; `Math.random` is fine for spawn points but players shouldn't be
able to guess fusion seeds from it).

**The result is rolled at the end, not the start.** If the server rolled at FUSE and sent the item
3 seconds later, a modified browser could read it early, and a player could cancel when they
didn't like it ("save-scumming"). Rolling only when the timer ends means there's nothing to peek
at and nothing to cancel away.

**Power score.** `0.8 × average part strength + 0.2 × (how many parts beyond 2) / 2`. A part's
strength is `0.8 × tier + 0.2 × quality`, both as 0..1. Four perfect Quantum parts = 1.0, two
quality-0 Refurbished parts = 0.0. The stars on the screen are `1 + round(power × 4)`.

**Blending two weight tables.** The tier roll uses weights `55/30/12/2.5/0.5` at power 0 and
`2/8/25/40/25` at power 1, mixed in between: `low + (high − low) × power`. A weighted pick then
chooses. That's how "low power can still roll high, high power can still roll low" works.

**Small flavour bias.** Each input tag that matches a category (optic → ranged, thermal → armor)
adds 10% to that category's weight. Four optic parts make ranged about 40% more likely: noticeable
over many fusions, invisible in one. `flavorBias: 0` turns it off completely.

**"Better" depends on the stat.** More damage is better; less heat is better; a smaller speed
penalty is better. Each stat in `fusionTables.json` says `"better": "higher"` or `"lower"`, and
the scaling multiplies or divides accordingly.

**Locking instead of removing.** While the reel spins, the parts stay in your backpack (so a
cancel is free) but the server refuses to drop or eat them. Otherwise you could start a fusion,
drop the parts for a friend, and get both.

**The channel can be broken.** Damage (`/hurt` for now, real weapons in Phase 5) and walking more
than 3.5 m away cancel it; you keep the parts. Closing the screen with Esc cancels too.

**Additive effects and fog.** The jackpot beam uses `fog: false`, so it shines through the whole
mall: everyone sees where the jackpot is. The sparks are a `Points` object (one draw call for 56
sparks) updated every frame on the CPU.

**localStorage for the collection log.** It's yours, per browser, and only for show. The server
doesn't need it, and an edited file only changes what you see (only known ids are loaded).

### Spec changes and open points (rule 7)

- **Collection log key:** the spec says **C**, but C is crouch (you chose that in Phase 3), so the
  log is on **J**.
- **Fusion noise on the minimap:** there is no minimap yet (it's in the HUD phase). For now
  everyone near a busy workbench sees sparks fly; the minimap pulse comes with the minimap.
- **Using fused items:** weapons, armor, back items and gadgets are made, kept, dropped, traded,
  disassembled and rerolled now, and **equipped and used in Phase 5** (combat). Their affix
  effects like "Blue Screen" or "Chain hit" start working then too. The food makers (and the Golden
  Kazan) already work: they make food while you carry them.
- **Basement workbenches:** the basement arrives in Phase 8; benches go there then.
- **Trademark-safe names:** "SLI Apocalypse" became **Twin-Core Apocalypse** and "Roomba
  Commander" became **Robo-Vac Commander** (SLI and Roomba are real brand names), as proposed in the
  Phase 3 guide.
- **Balance:** see section 3 (`npm run fusion-sim`). With "4 Overclocked parts", about 43% of
  results are Prototype or better and about 22% are Refurbished. That's the "fully random" feel the
  spec asks for; if it feels too harsh, `tierWeights.highPower` is the number to change.
- **Weight:** a fused item weighs what its base says (1-6 kg), not the sum of its parts. Four
  heavy PSUs can become a light pistol.

---

## 3. Commands

Unzip into a fresh folder (keep your Phase 3.1 folder as a backup), then:

```powershell
npm install
npm run check
npm run dev
```

`npm install` adds nothing new. `npm run check` should end with **555 passed**.

The balance simulator:

```powershell
npm run fusion-sim
npm run fusion-sim -- --n 50000
npm run fusion-sim -- --bias 0
```

The `--` tells npm "the rest is for the script, not for npm". `--bias 0` shows what happens with no
tag bias at all, without editing the JSON.

Cheats for testing (dev mode, or `$env:OVERCLOCK_CHEATS = "1"` before `npm run host`):

| Command         | Does                                                                  |
| --------------- | --------------------------------------------------------------------- |
| `/give gpu 5`   | A Quantum GPU, to fuse.                                               |
| `/tp workbench` | Jumps to the nearest Fusion Workbench, facing it.                     |
| `/tp repair`    | Jumps into a repair shop (each has a workbench at the back).          |
| `/luck`         | Your next fusion is a jackpot (to see the announcement and the beam). |
| `/hurt 10`      | Takes damage: use it during a fusion to test the cancel.              |

---

## 4. Manual tests

### Test 1: find the workbenches

Start a match. Two workbenches stand in the atrium, left and right of the fountain: steel tables
with a cyan glowing plate, two clamps and a pink **FUSION** sign. Walk up to one. The prompt
**[F] Fusion Workbench** appears under the crosshair. Every repair shop has one more at the back.
Screenshot: `phase-4-workbench.png`.

### Test 2: the fusion screen

Pick up a few parts (or `/give gpu 4`, `/give lens 3`, `/give psu 5`, `/give heatsink 2`). Press
**F** at a bench:

- your parts are on the left, four empty slots on the right,
- click a part (or drag it) into a slot; click a slot to take it back,
- the **Power** stars change with what you put in (try Quantum vs Refurbished),
- the italic risk text changes too ("Unstable mix!", "Cheap parts…"), but it **never** says what
  you'll get.

Screenshot: `phase-4-fusion-ready.png`.

### Test 3: fuse

Press **FUSE**. For 3-6 seconds the reel shows black silhouettes of random items with sparks and
ticking sounds, slowing down at the end. Then it stops on the result with a flash in its rarity
colour and a chord. The card below shows the name ("[Prefix] [Brand] [Base] [Suffix]"), stats,
affixes (green good, orange mixed, red cursed), power stars, the parts it was made from and a
serial number. Your parts are gone, the new item is in your backpack (Tab).
Screenshots: `phase-4-fusion-spin.png`, `phase-4-fusion-result.png`.

### Test 4: cancel

Start a fusion and, while it spins, type `/hurt 10` (Enter, then the command). The reel stops:
"You got hit! Fusion interrupted. Your parts are safe." Check Tab: the parts are still there. Try
again and press Esc during the spin: same result.

### Test 5: jackpot (2 laptops, or 2 tabs)

Type `/luck`, then fuse any 2 parts. The reel flashes gold, the fanfare plays, the chat says
"Dovud fused …!" and a golden beam rises over the bench. On the second laptop: the same chat
line, a toast, and the beam is visible from across the mall. Screenshot: `phase-4-jackpot.png`.

### Test 6: disassemble and reroll

In the fusion screen, click **Disassemble**, put a fused item in the slot, press **Take apart**:
1-2 of its original parts come back with lower quality. Click **Reroll affixes**, put a fused
item and one part on the bench, press the button: the part is used, the item keeps its name base,
stats and serial, and gets new affixes. Screenshot: `phase-4-reroll.png`.

### Test 7: collection log and makers

Press **J**. Every base and jackpot is listed by category: the ones you've fused in colour with a
count, the rest as gray silhouettes with "???". It survives a page refresh. Screenshot:
`phase-4-collection.png`.

If you fuse a **Samovar**, **Tandoor Module** or **Ayran Fridge**, keep it in your backpack: about
once a minute it adds food (a "+ Green Tea" style notice).

### Test 8: try to cheat

With a match running and the second laptop as host:

```powershell
node tools/evil-client.mjs http://192.168.x.x:3000
```

New lines: fusing far from a bench, fake bench ids, the same part twice, 7 parts and 40 fuse
requests in a row are all refused; `/luck` says the cheats are off. On your own laptop, try to
drop a part (Q) while it's on the bench during a spin: refused.

### Test 9: two players at one bench

Both stand at the same bench. Player 1 starts a fusion. Player 2 sees sparks flying, the prompt
says "Workbench busy", and pressing F says "Someone else is using this workbench."

---

## 5. If something looks wrong

| You see                              | Likely cause and fix                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------ |
| No "[F]" prompt next to a bench      | You're more than 1.8 m from the table edge, or on another floor. Step closer.  |
| FUSE stays gray                      | Fewer than 2 parts in the slots.                                               |
| No sound                             | Browsers only play sound after a click; click the game once. Check the volume. |
| "Protocol version" error             | An old tab from Phase 3: refresh it (Ctrl+F5).                                 |
| Collection log empty after a refresh | Private/incognito windows forget localStorage when closed.                     |

---

## 6. Commit

```powershell
git add .
git commit
```

```text
feat: phase 4 fully random fusion

- fuse(parts, rng): pure, seeded, any 2-4 parts make a random item;
  power score from tier, quality and part count drives tier and stats
- Data: 44 item bases in 7 categories, 33 affixes (positive, mixed,
  cursed), 12 jackpots; validated at server start and in tests
- Fusion Workbenches in the atrium and every repair shop; server-timed
  3-6 s channel, parts locked, cancelled by damage or walking away
- Result rolled at the end with a crypto-random seed; jackpots are
  announced to everyone with a golden beam over the bench
- Disassemble (1-2 parts back) and affix reroll (costs a part); food
  makers produce while carried
- Fusion screen with power stars, risk text and a slot-machine reel;
  collection log (J) in localStorage; tooltips for fused items
- npm run fusion-sim; evil client covers fusion attacks; 555 tests
```

---

## 7. Next

Phase 5 is combat: equipping and using what you fuse, damage, death, respawn with 30% of the
backpack dropped as loot. It waits for your "next".
