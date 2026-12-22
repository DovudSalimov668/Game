# Phase 3 guide: loot and inventory

Plan, reasoning, commands and manual tests for Phase 3: items on the shelves, picking them up,
the backpack, the hotbar, and food that heals and buffs you.

---

## 1. The plan

### Files created or changed

| Path                                  | Why                                                                                                 |
| ------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `shared/src/data/parts.json`          | 57 part types (compute, power, solar, thermal, electromagnetic, optic, signal, audio, structural…). |
| `shared/src/data/consumables.json`    | All 13 foods and drinks from spec 7.3, with their effects as data.                                  |
| `shared/src/data/lootTables.json`     | What each store type drops, food chance, fill ratio, respawn timers, the rare specials.             |
| `shared/src/data/rarity.json`         | The 5 tiers: names, colors, drop weights (50/30/14/5/1), stat and respawn multipliers.              |
| `shared/src/data/brands.json`         | 20 fictional brands and which kinds of parts they make.                                             |
| `shared/src/logic/items.ts`           | Item definitions vs item instances, rolling loot, stats from tier and quality, data validation.     |
| `shared/src/logic/inventory.ts`       | The backpack: stacking, the 30 kg limit, splitting stacks.                                          |
| `shared/src/logic/status.ts`          | Health, energy, buffs, heal-over-time, eating, damage resistance.                                   |
| `shared/src/logic/pickup.ts`          | "Can you reach this item?": distance + line of sight. Used by the server AND the client prompt.     |
| `shared/src/logic/movement.ts`        | Two new state fields: `speedMul` (Kompot, eating Plov) and `staminaRegenMul` (Lagman).              |
| `shared/src/mallgen/generateMall.ts`  | Loot spots on shelf boards, counters and food stalls; shelf boards drawn under the items.           |
| `shared/src/types/messages.ts`        | Protocol version 4: pickup, drop, useItem, cancelUse; worldItems, inventory, itemEvent; status.     |
| `server/src/systems/loot.ts`          | Every item in the mall, respawn timers, dropped items that expire.                                  |
| `server/src/Game.ts`                  | Pickup/drop/use rules, eating timers, buffs into movement, status in your snapshot.                 |
| `server/src/Room.ts`, `validation.ts` | The new messages: rate limit → zod → checks → action. Test cheats `/give`, `/hurt`, `/tp`.          |
| `client/src/render/itemModels.ts`     | Procedural low-poly models for all 70 items (44 shapes).                                            |
| `client/src/render/worldItems.ts`     | Draws all items with instancing, rarity beams and glow rings; finds the item under the crosshair.   |
| `client/src/render/itemIcons.ts`      | Inventory icons rendered from the same 3D models.                                                   |
| `client/src/ui/inventory.ts`          | The backpack screen (Tab).                                                                          |
| `client/src/ui/hotbar.ts`             | The 5 hotbar slots (keys 1-5).                                                                      |
| `client/src/ui/statusHud.ts`          | HP and energy bars, buff icons with timers, eating progress, "[E] Pick up", pickup feed.            |
| `client/src/ui/itemTooltip.ts`        | Full item tooltip (stats, effects, weight, flavor text).                                            |
| `tools/evil-client.mjs`               | New attacks: far pickups, fake ids, negative drops, pickup spam, `/give` without permission.        |

No new libraries this phase.

### How an item travels

```text
 lootTables.json ──► rollLoot() on the SERVER ──► WorldItem {id, item, x, y, z}
                                                        │ worldItems / worldItemsChanged
                                                        ▼
 Browser: worldItems.ts draws it ── you aim ── canReachItem() shows "[E] Pick up"
     │ E: pickup {worldId: 17}                       (the client only sends the id)
     ▼
 Server: exists? in reach? line of sight? fits in 30 kg? ──► backpack
     │ inventory {items, weight} + itemEvent "+ Prototype Supercapacitor"
     ▼
 Browser: inventory.ts / hotbar.ts redraw
```

---

## 2. Key concepts, explained

**Definition vs instance.** `parts.json` says what a GPU _is_ (weight, base stats, model). An
`ItemInstance` is one _actual_ GPU: `{uid: "i4f", tier: 3, brand: "Corecraft", quality: 73, stats}`.
The JSON files are the templates; instances are rolled by the server.

**Rarity first, then the item.** A loot roll first picks the tier with the 50/30/14/5/1 weights,
then picks among the store's parts that exist at that tier. That's why the Quantum Chip (tier 5
only) stays exactly as rare as any other Quantum drop.

**Stats from tier and quality.** `stat = base × tierMultiplier × (0.75 + 0.5 × quality/100)`. A
quality-0 part has 75% of its tier's value, quality 100 has 125%. Negative heat means cooling.

**Items only exist on the server.** The client never says "give me a Quantum GPU". It only says
"pick up item 17" or "eat item i4f". There is no message that carries item stats from the client,
so editing your browser can't create or improve items.

**Server checks on every pickup:** the item still exists (two players press E on the same samsa:
the message that arrives first wins), it's within 3 m of your eyes, nothing is in between (a ray
against the walls, shelves and shop windows), and it fits in your backpack. The client runs the same
reach check only to decide whether to show the prompt. The server allows 35 cm extra, because its
copy of you can be a few centimetres behind your screen.

**Loot spots and their own random stream.** Spots are generated with the mall: in front of shelf
faces (on a shelf board), on counters, and on the concourse kiosks (food stalls). They use a
separate RNG seeded with `loot-spots:<seed>`. If they used the mall's RNG, every random choice after
them would shift and every Phase 1-2 mall would look different for the same seed.

**Respawn timers.** About 55% of the spots get an item at the start. When you take one, that spot
gets a new random item after 60 s × the tier multiplier (Refurbished 60 s, Quantum 210 s). Food
respawns after 25 s, Golden Chocolate Milk after 4 minutes. Dropped items vanish after 3 minutes.

**Batched world updates.** Everything that appears or disappears during one server tick goes out
as one `worldItemsChanged` message, not one message per item.

**Instancing.** One `InstancedMesh` per item _type_: 40 samsas are 1 draw call, not 40. All beams
are 1 more, all glow rings 1 more. F3 shows the item draw calls. The beams use additive blending,
so they glow and never hide what's behind them.

**Icons from the same models.** Each icon is rendered once into an off-screen image with the
game's own renderer, read back and turned into a PNG. Reading pixels back makes the GPU wait, so
the icons are drawn a couple at a time while you sit in the lobby.

**Buff timers are server times.** The server sends "Kompot speed ends at server time 81 234 ms".
Your browser compares that with its synced copy of the server clock (Phase 2) to show "17s".

**Eating is a channel.** Pressing 2 starts eating; the food is used up and its effects apply only
when the progress bar is full. Taking damage cancels it, and you keep the food. Plov slows you to
45% for its 3 seconds.

**Buffs inside the movement state.** Kompot's +30% speed is a field (`speedMul`) in the same
movement state that prediction replays. Your browser predicts with exactly the speed the server
uses, so drinking Kompot doesn't cause rubber-banding.

**The hotbar is browser-only.** A slot remembers a food _type_ and shows how many you carry. It's
just a shortcut, saved in `localStorage`; the server only ever hears "use item i4f".

### Spec changes and open points (rule 7)

- **Sealed boxes** (hold E for 2 s, the noise alerts enemies) move to **Phase 6**, where there are
  enemies to alert.
- **Food court:** the concourse kiosks act as food stalls (samsa, non, plov, lagman, shashlik, green
  tea) until Phase 8 builds the real food court with the tandoor, kazan and chaikhana corner.
- **Effects that need later phases:** Shashlik's +15% damage, Green Tea's faster cooldowns, Ayran's
  heat clearing and Golden Chocolate Milk's revive charge show up as buffs now and start mattering
  when weapons and death arrive in Phase 5. Plov's damage resistance already works with `/hurt`.
- **Stacks:** the spec only says Non stacks to 5. Every food now has a `maxStack` in
  `consumables.json` (Chocolate Milk 3, Plov 1…), easy to change.
- **Hotbar holds food only** for now; gadgets join it in Phase 5.
- **Energy** starts at 50 and refills 1 per second. Halva and Navvot already work; gadgets will use
  it in Phase 5.
- **Test cheats** (`/give`, `/hurt`, `/tp`) work only in `npm run dev`, or when you start the server
  with `OVERCLOCK_CHEATS=1`. A normal `npm run host` refuses them.
- **Crouch is still on C.** Phase 4 needs C for the collection log (spec 9.2), so I need your pick
  before Phase 4: see section 7.

---

## 3. Commands

From the project folder:

```powershell
npm install
npm run check
npm run host
```

`npm install` adds nothing new this time, but run it anyway after unzipping. `npm run check` should
end with **422 passed**.

To test with cheats on the host laptop:

```powershell
$env:OVERCLOCK_CHEATS = "1"
npm run host
```

`$env:NAME = "value"` sets an environment variable for **this PowerShell window only**, so a new
window is back to normal. To turn it off in the same window: `Remove-Item Env:OVERCLOCK_CHEATS`.
In `npm run dev` the cheats are always on.

Cheat commands (host only, typed in chat):

| Command                  | Does                                                                        |
| ------------------------ | --------------------------------------------------------------------------- |
| `/give chocolate_milk 3` | Gives 3 Chocolate Milk. Item ids are in `consumables.json`.                 |
| `/give gpu 5`            | Gives a Quantum (tier 5) GPU. Part ids are in `parts.json`.                 |
| `/give heatsink 2 4`     | Gives 4 Stock heatsinks (item, tier, count).                                |
| `/hurt 60`               | Takes 60 damage (stops at 1 HP: death arrives in Phase 5).                  |
| `/tp solar`              | Jumps into the nearest Solar store. Also `pc`, `supermarket`, a store name… |
| `/tp -10 5 20`           | Jumps to exact coordinates (the position line in F3).                       |

---

## 4. Manual tests

### Test 1: loot on the shelves

`npm run host`, start a match alone, click to play.

- Walk into any store. Items spin slowly on the shelf boards, each with a light beam: gray
  (Refurbished), green (Stock), blue (Overclocked), purple (Prototype), gold and pulsing (Quantum).
- The concourse kiosks have food on top: samsa, non, plov, lagman, shashlik, green tea.
- The supermarket shelves are mostly drinks and snacks.
- Press F3: the **items** line shows how many items are in the mall (about 250) and how many draw
  calls they use (about 60).

Compare with `docs/devlog/reference/phase-3-shelf-item.png` and `phase-3-food-stall.png`.

### Test 2: pick up

- Look at an item from up close: the crosshair turns yellow, the item grows a little, and a box says
  `[E] Pick up Overclocked GPU` with brand, quality and weight (or the food's effects).
- Press **E**: a colored line appears top right (`+ Overclocked GPU`) and the item is gone.
- Step back more than 3 m: the prompt disappears. Try aiming through a shop window from outside:
  no prompt.

### Test 3: the backpack (Tab)

- Press **Tab**. The backpack opens and the mouse is free. The weight bar says e.g. `4.3 / 30 kg`.
- Hover an item: the tooltip shows rarity, brand, quality, every stat (green = good, red = bad;
  heat is good when negative), tags, weight and the flavor text.
- **Sort**: Newest, Type, Rarity.
- Drag an item onto another one: it moves to that place. Drag food onto a hotbar slot at the bottom.
  Drag a part onto the hotbar: refused with a message.
- Drag an item **outside** the panel: it's dropped on the floor in front of you, with its beam.
  Hover an item and press **Q**: drops one of it.
- Double-click food: you eat it.
- **Tab** closes the backpack and captures the mouse again; **Esc** closes it and shows "Click to
  play".

Compare with `phase-3-backpack.png`.

### Test 4: the 30 kg limit

With cheats on: `/give compressor 1 4` (4 × 7 kg = 28 kg). Now try to pick up anything heavier than
2 kg (a PV panel, a speaker): "Too heavy: … doesn't fit (28.0 / 30 kg). Drop something first." The
item stays on the shelf.

### Test 5: food and buffs (chocolate milk first)

1. `/give chocolate_milk 2`, then `/hurt 60`. HP shows `40 / 100` in red.
2. Press the hotbar key of the chocolate milk (food goes onto the hotbar by itself). A progress bar
   says "Drinking Chocolate Milk…", then a buff icon appears with `+40 HP` and a 4-second timer, and
   HP rises smoothly to 80.
3. `/give kompot`, drink it: icon `+30% speed` for 20 s. Sprint and watch F3 **speed**: 9.4 m/s
   instead of 7.2.
4. `/give plov`, eat it: you crawl at 45% speed for 3 seconds. Then `/hurt 20`: you only lose 17
   (`-15% damage taken`).
5. `/give protein_bar`: the HP bar grows to 125 for 90 s.
6. Interrupt: start eating plov, and during the 3 seconds type `/hurt 5`. The bar disappears and the
   plov is still in your backpack.
7. Press the same key again while eating: you stop eating.

Compare with `phase-3-eating.png`.

### Test 6: two players

Open a second window at `http://localhost:3000/?name=Akbar` (or use the second laptop) and join.

- Akbar sees the items you dropped, and doesn't see the ones you picked up.
- Stand next to the same item and both press E at the same moment: only one of you gets it.
- In third person (V), watch Akbar eat: his right arm lifts the food to his mouth.
- Akbar's backpack is empty: every player has their own.

### Test 7: respawn

Pick up a gray (Refurbished) item and note the spot. After about 60 seconds a new random item
appears there. Food at the kiosks comes back after about 25 seconds.

### Test 8: try to cheat

With `npm run host` running (cheats **off**), in a second terminal:

```powershell
node tools/evil-client.mjs
```

New lines in the output:

```text
pick up an item 66 m away                      -> refused: backpack unchanged
pick up items that do not exist                -> ignored
drop/eat items we do not own, negative counts  -> ignored
spam 50 pickup requests at once                -> 0 accepted (rate limit + range check)
give myself a Quantum Chip (/give)             -> refused: "Test cheats are off. ..."
send my own item stats                         -> impossible: no message carries item stats, only ids
```

### Test 9: bots still fine

`npm run bots -- 7` with a match running: F3 **server tick** stays under 1 ms, snapshots 20/s.
Write down your FPS in a store full of items for the devlog.

---

## 5. If something looks wrong

- **"Version mismatch":** an old tab from Phase 2. Press Ctrl+F5.
- **E does nothing:** you're more than 3 m away, or something is in between (the shelf board's
  edge, a window). The prompt only shows when the server will say yes.
- **`/give` says "Test cheats are off":** start with `$env:OVERCLOCK_CHEATS = "1"` first, or use
  `npm run dev`.
- **A hotbar slot shows a gray icon with 0:** you've run out of that food. It's replaced by the
  next new food you pick up, or right-click the slot to clear it.
- **Icons look black or empty:** tell me your browser and GPU; the icons are rendered with WebGL.
- **FPS dropped a lot in stores:** tell me the F3 numbers (FPS, draw calls, items line).

---

## 6. Commit

```powershell
git add .
git commit
```

```text
feat: phase 3 loot and inventory

- Data: 57 parts, 13 foods/drinks, rarity tiers, fictional brands and
  loot tables per store type, validated at server start and in tests
- Seeded loot spots on shelf boards, counters and food stalls; server
  spawns, respawn timers by rarity, dropped items that expire
- Server-validated pickup (range + line of sight + 30 kg + races),
  drop and eating; ids only on the wire, no client-side item data
- Food effects: heals, heal over time, max HP, speed, stamina regen,
  damage resist, energy, cleanse, revive charge; eating is a channel
  that damage interrupts; speed buffs are part of predicted movement
- Procedural models for all items, instanced rendering with rarity
  beams, icons rendered from the models
- Backpack (Tab) with sorting, tooltips and drag & drop; hotbar 1-5;
  HP/energy bars, buff timers, pickup feed
- Host test cheats /give /hurt /tp (dev or OVERCLOCK_CHEATS=1 only);
  evil client covers item attacks; 422 tests
```

---

## 7. Before Phase 4: one decision

Phase 4 (fusion) adds the collection log, which the spec puts on **C**. Crouch is on C right now
because **Ctrl+W closes the browser tab** while you hold Ctrl to crouch and press W to move.
Two ways to solve it:

1. **Crouch stays on C, the collection log goes on J** (my suggestion: no lost tabs).
2. **Crouch moves to Ctrl, the collection log takes C** (as in the spec, but Ctrl+W can close the
   tab in the middle of a fight; browsers don't let a page block that shortcut).

Two jackpot names in spec 8.3 sound like real products: I'll call them **Robo-Vac Commander** and
**Twin-Core Apocalypse** unless you want other names.
