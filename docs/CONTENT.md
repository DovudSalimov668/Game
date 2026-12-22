# Add your own content

Parts, food, weapons, stores and robots are entries in JSON files. This page shows how to add each kind,
with examples you can copy. Every example was tried in the game.

All files are in `shared/src/data/`:

| File                | Contents                                                                  |
| ------------------- | ------------------------------------------------------------------------- |
| `parts.json`        | Parts you find on shelves                                                 |
| `consumables.json`  | Food and drinks                                                           |
| `lootTables.json`   | Which store has what, and how fast shelves refill                         |
| `fusionTables.json` | What fusion can make, chances for tiers and categories                    |
| `affixes.json`      | "Overvolted", "of the Blue Screen": the extras on fused items             |
| `jackpots.json`     | Legendary items                                                           |
| `combat.json`       | How weapons, gadgets and back items behave                                |
| `brands.json`       | Fictional brands and what they make                                       |
| `storeZones.json`   | Store types, their colors and names                                       |
| `rarity.json`       | The five tiers                                                            |
| `robots.json`       | Robots, difficulty levels, how many there are. See [ROBOTS.md](ROBOTS.md) |

## Before you start

1. Run `npm run dev` and open `http://localhost:5173`. After you save a file, the server restarts and the
   page reloads.
2. Start a match alone. In dev mode the host can type `/give <id> [tier]` in the chat, for example
   `/give gpu 5`. That's the fastest way to see a new item.
3. An `id` uses small letters, digits and `_`, and every id is used once. Don't rename existing ids:
   other files and players' collection logs refer to them.
4. JSON needs a comma between entries and none after the last one.
5. **Use made-up names only.** No real brands, not even in a store name.

If something is wrong, the server stops at the start and names the entry:

```text
The game data has problems (fix the JSON files in shared/src/data):
  toaster_cannon: weapon without a behaviour in combat.json
```

For a missing comma you get the file, line and column.

## A part

Two steps. First the part itself, as a new entry in `parts.json`:

```json
{
  "id": "vr_headset",
  "name": "VR Headset",
  "category": "optic",
  "tags": ["optic"],
  "weight": 0.6,
  "tierMin": 2,
  "tierMax": 5,
  "stats": { "power": 35, "efficiency": 45 },
  "model": { "shape": "camera", "color": "#2b3140", "accent": "#cc5de8" },
  "flavor": "Someone was still playing."
}
```

Then put it on the shelves. In `lootTables.json`, under `zones` → `arcade` → `parts`:

```json
"vr_headset": 8
```

The number is a weight compared to the other parts in that store: 8 is found twice as often as 4.

- `category`: audio, compute, electromagnetic, optic, power, signal, solar, special, structural, thermal
  or tool. At least one brand in `brands.json` must make that category.
- `tags`: audio, compute, magnetic, optic, power, signal, solar, special, structural, thermal. They nudge
  the fusion result a little (optic towards ranged weapons, for example).
- `tierMin` and `tierMax`: the rarities it can have, 1 to 5.
- `stats`: power, heat, efficiency, capacity, conductivity, each 0 to 100.
- `weight`: kilograms. The backpack holds 30.

## A food or drink

In `consumables.json`:

```json
{
  "id": "manti",
  "name": "Manti",
  "tier": 3,
  "weight": 0.4,
  "maxStack": 3,
  "useTime": 1.5,
  "useSlow": 0.6,
  "effects": [{ "type": "heal", "amount": 60, "duration": 6 }],
  "model": { "shape": "samsa", "color": "#f1e3c8", "accent": "#c9a26a" },
  "flavor": "Six of them. Always six."
}
```

And in `lootTables.json`, under `zones` → `kazan` → `food`:

```json
"manti": 6
```

- `useTime`: seconds to eat it. `useSlow`: your speed while eating, 0.6 is 60%.
- `effects`, as many as you like:

| Effect                                                               | Meaning                                        |
| -------------------------------------------------------------------- | ---------------------------------------------- |
| `{ "type": "heal", "amount": 45 }`                                   | Heals at once; with `duration`, over that time |
| `{ "type": "buff", "stat": "speed", "amount": 0.3, "duration": 20 }` | +30% for 20 seconds                            |
| `{ "type": "maxHp", "amount": 25, "duration": 90 }`                  | More maximum HP for a while                    |
| `{ "type": "energy", "amount": 50 }`                                 | Refills energy                                 |
| `{ "type": "cleanse" }`                                              | Removes slow, burn and EMP                     |
| `{ "type": "clearHeat" }`                                            | Cools all weapons                              |
| `{ "type": "fullHeal" }`, `{ "type": "reviveCharge" }`               | As on the golden chocolate milk                |

Buff stats: cooldown, damage, damageResist, energyRegen, speed, staminaRegen.

## A weapon

A fused item is described in two places: what it is, and how it behaves. In `fusionTables.json`, at the
end of `bases`:

```json
{
  "id": "toaster_cannon",
  "name": "Toaster Cannon",
  "category": "ranged",
  "weight": 4,
  "stats": { "damage": [30, 38], "rate": [1, 1.4], "range": [20, 28], "heat": [14, 18] },
  "model": { "shape": "launcher", "color": "#c9ced6", "accent": "#ff922b" },
  "flavor": "Golden brown."
}
```

In `combat.json`, under `weapons`:

```json
"toaster_cannon": {
  "mode": "projectile",
  "color": "#ff922b",
  "sound": "thump",
  "spread": 0.02,
  "projectile": { "shape": "samsa", "speed": 26, "gravity": 9, "lifetime": 2.5 }
}
```

- Stats are ranges for tier 1. Rarity and the power of the parts scale them up.
- A `ranged` weapon needs damage, rate and range. A `melee` weapon needs damage, rate and **reach**.
  Optional: `heat` and `energy` per use.
- `mode`: `hitscan` (instant), `pellets` (shotgun), `charge` (hold and release), `projectile` or `melee`.
- `sound`: boom, clack, hum, laser, rail, thud, thump, tick, twang, whip, whoosh, zap.
- Projectile shapes: orb, drone, disk, arrow, samsa.

Rough balance: at tier 1, damage × rate is between 30 and 80 per second for most weapons. Slow ones with
an extra effect, like the drone launcher, are lower. After a change, this prints
the distribution of 10,000 fusions:

```bash
npm run fusion-sim
```

## Armor, back items, gadgets and food makers

The same `bases` list, with these differences:

| Category | Extra                                                                     | Behaviour in `combat.json`        |
| -------- | ------------------------------------------------------------------------- | --------------------------------- |
| `armor`  | `"slot": "head"`, `"chest"` or `"legs"`. Stats: armor, heatResist, speed. | none                              |
| `maker`  | `"produces": ["green_tea"]` and the stat `produceEvery` in seconds        | none                              |
| `back`   | Stats: thrust, capacity, carry, energy                                    | under `back`; `{}` is enough      |
| `gadget` | Stats: cooldown, and whatever its action uses                             | under `gadgets`, with an `action` |

Gadget actions: blink, decoy, heal, lob, portal, rewind, scan, speed, throw, turret, vacuum. Copy a gadget
that does nearly what you want and change the numbers. A completely new action needs code in
`server/src/systems/combat.ts`.

## A legendary item

In `jackpots.json`:

```json
{
  "id": "the_grand_samsa",
  "name": "The Grand Samsa",
  "category": "melee",
  "weight": 5,
  "stats": { "damage": [60, 70], "rate": [1.2, 1.4], "reach": [2.4, 2.8] },
  "special": "Hits like Sunday lunch.",
  "model": { "shape": "hammer", "color": "#d9a441", "accent": "#ffd700" },
  "flavor": "Legend says it is still hot."
}
```

In `combat.json`, under `weapons`:

```json
"the_grand_samsa": { "mode": "melee", "color": "#ffd700", "sound": "thud" }
```

Legendary stats are final: rarity doesn't scale them again. `/luck` in the chat makes your next fusion a
jackpot, and `/give the_grand_samsa` gives you this one directly.

## An affix

In `affixes.json`:

```json
{
  "id": "grandma_approved",
  "name": "Grandma-Approved",
  "position": "prefix",
  "kind": "positive",
  "weight": 5,
  "categories": ["armor"],
  "mods": { "armor": 12 },
  "text": "+12% armor",
  "minTier": 1
}
```

- `position`: `prefix` goes before the name, `suffix` after it ("of Low Latency").
- `kind`: positive, mixed or cursed. It sets the color, and cursed ones come up more often when a cursed
  part was in the fusion.
- `mods`: percent changes to stats. `text` is what the player reads, so keep the two in agreement.

## A store name

In `storeZones.json`, add it as the **first** entry of `moreNames` of the store type:

```json
"Bit by Bit"
```

These names are used in order, once the shorter list `names` is empty. The last ones in the list rarely
get a store. Leave `names` alone: it's shuffled with the mall seed, so adding to it changes the names in
malls you already know.

## Stronger or weaker robots

`robots.json` has `hp`, `damage`, `chaseSpeed`, `sight` and more for every kind, and one line of
multipliers for each difficulty. If Normal is too hard for your group:

```json
"normal": { "hp": 0.9, "damage": 0.8, "density": 1, "speed": 1, "reaction": 1.1 }
```

`density` is how many robots there are, `reaction` above 1 makes them slower to notice you.

## Shapes

`model.shape` picks a built-in 3D model, and `color` and `accent` paint it. A misspelled shape shows up
as a plain box.

- Parts: antenna, box, cable, camera, capacitor, cell, chip, coil, compressor, cooler, drive, fan, frame,
  gamepad, gpu, heatsink, iron, keycard, laser, ledstrip, lens, magnet, motor, panel, propeller, servo,
  sheet, speaker, stick, board, transformer, tube, usb
- Food: bar, block, bottle, bowl, bread, carton, crystal, jar, samsa, skewer, teacup
- Ranged: bow, disk, launcher, minigun, pistol, pointer, railgun, rifle, shotgun, twincannon, whip
- Melee: axe, baton, blade, cablewhip, hammer, mace
- Armor: chestplate, greaves, helmet, shield, vest, visor
- Back: arm, batterypack, jetpack, kazan, rucksack, wings
- Gadgets: bluebomb, ctrlz, decoy, grenade, injector, powerbankgadget, router, scanner, smoke, turret,
  vacuum
- Food makers: fridge, samovar, tandoor

A new shape is a small function in `SHAPES` in `client/src/render/itemModels.ts`, made of boxes, cylinders
and balls. Copy one that looks similar.

## A hairstyle

This one needs a few lines of TypeScript.

1. Add an id to `HAIR_STYLES` in `shared/src/logic/appearance.ts`:

   ```ts
   'buns',
   ```

2. Add its shape in `buildHair()` in `client/src/render/characterGeometry.ts`. `covered` means that a hat
   or helmet hides it:

   ```ts
   case 'buns':
     if (covered) break;
     for (const side of [-1, 1]) p.ball(0.07, color, [side * 0.12, 0.17, 0.02]);
     break;
   ```

The customizer, the server's check and the random characters all read the same list, so they know the new
style at once.

## Check and share it

```bash
npm run check
```

It runs the types, the style rules and all tests, including one that fuses 10,000 random combinations with
your new entries. Everybody in a match gets the content from the host, so your friends have nothing to
install.
