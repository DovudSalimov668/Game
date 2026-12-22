# Phase 5 guide: combat and equipment

Plan, reasoning, commands and manual tests for Phase 5: eight equipment slots, visible gear,
weapons (hitscan, projectile, melee, explosions), heat, energy, solar charging, armor, PvP damage,
death with a 5 s respawn and a loot bag, spawn protection, the killfeed and hit feedback. All the
rules and numbers in detail: `docs/COMBAT.md`.

---

## 1. The plan

### Files created or changed

| Path                                            | Why                                                                                                                         |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `shared/src/data/combat.json`                   | **New.** How each item behaves: 23 weapons, 16 gadgets, 6 back items, fists, every combat rule and the light levels.        |
| `shared/src/logic/combat.ts`                    | **New.** Pure rules: slots, armor formula, heat, hit boxes, spread, melee arc, light, loot-bag picks, data checks.          |
| `shared/src/logic/combat.test.ts`               | **New.** 26 tests (armor, heat, overheat, spread, melee, 30% rounding, light, hover, aim).                                  |
| `shared/src/logic/movement.ts`                  | FIRE and AIM buttons; aiming slows you; hover packs and wings (`thrust`, `hovering` in the state).                          |
| `shared/src/logic/status.ts`                    | Debuffs (slow, burn, EMP, blue screen), max energy from gear, Ayran clears heat.                                            |
| `shared/src/logic/fusion.ts`                    | `forgeFused()` for the `/give beam_rifle 4` test cheat.                                                                     |
| `shared/src/logic/inventory.ts`                 | Carry bonus from the Case-Frame Rucksack.                                                                                   |
| `shared/src/types/messages.ts`                  | Protocol 6: equip, unequip, selectWeapon, useGadget, vent; gear, fx, feedback, killfeed, death; combat in snapshots.        |
| `server/src/systems/combat.ts`                  | **New.** The `Combat` class: attacks, projectiles, gadgets, puddles, turrets, vacuums, portals, damage, death, respawn.     |
| `server/src/Game.ts`                            | Hooks combat into every tick and every input step; loot bags; dead players can't act.                                       |
| `server/src/systems/loot.ts`                    | Loot bags: drop, take what fits, the rest stays.                                                                            |
| `server/src/Room.ts`, `validation.ts`           | 5 new handlers (4-step rule), 2 new rate limits, broadcasting combat events.                                                |
| `server/src/Game.combat.test.ts`                | **New.** 26 server tests: equip, fists, rifle, walls, armor, heat, energy, arrows, melee, protection, death, bags, gadgets. |
| `server/src/bots/runBots.ts`                    | `--fight`: bots chase the nearest player and punch.                                                                         |
| `client/src/render/characterModel.ts`           | Visible gear, weapon in hand / on the back, swing, knocked-down pose, protection shimmer, jet flame, EMP sparks.            |
| `client/src/render/combatFx.ts`                 | **New.** Tracers, explosions, confetti, projectiles, puddles, smoke, turrets, vacuums, decoys, portals.                     |
| `client/src/render/viewModel.ts`                | **New.** The weapon in front of your camera, with recoil, swing and aim zoom.                                               |
| `client/src/ui/combatHud.ts`                    | **New.** Weapons and heat, gadgets, armor, hit markers, damage numbers, hurt arrows, killfeed, death screen.                |
| `client/src/ui/inventory.ts`                    | The 8 equipment slots next to the backpack; double-click or drag to equip.                                                  |
| `client/src/ui/itemTooltip.ts`                  | "How it works" line, solar mark, comparison with what you wear.                                                             |
| `client/src/render/sfx.ts`                      | Weapon, hit, hurt, death, overheat, gadget and jingle sounds.                                                               |
| `client/src/player/input.ts`                    | Mouse buttons and wheel.                                                                                                    |
| `client/src/main.ts`, `index.html`, `style.css` | Wiring, new keys, the combat HUD.                                                                                           |
| `docs/COMBAT.md`                                | **New.** Every rule and number, and how to tune them.                                                                       |
| `tools/evil-client.mjs`                         | Combat attacks: fake equips, slot `__proto__`, fire flood, gadget/vent spam.                                                |

No new libraries this phase.

### How one shot travels

```text
you hold left mouse → every 1/60 s input step carries buttons |= FIRE (8)
server, after moving you for that step:
  dead? eating/fusing? cooldown over (in input time)? overheated? enough energy? EMP?
  → ray from YOUR server position along the yaw/pitch OF THAT STEP
  → nearest wall vs. nearest hit box (players, decoys, turrets, vacuums)
  → damage = weapon × buffs → minus armor → minus Plov → HP
  → fx {shot} to everyone (tracer), feedback {hit} to you, feedback {hurt} to them
HP ≤ 0 → revive bank? revive charge? otherwise knocked out:
  killfeed to everyone, death screen to them, loot bag with 30% of their parts,
  respawn 5 s later far from you with 3 s of protection
```

---

## 2. Key concepts, explained

**Why the fire button rides inside the movement input.** We already send 30 input messages a
second, each with your position-defining move and your look direction for that exact 1/60 s
step. If "shoot" were a separate message, it could arrive before or after the movement it belongs
to, and the server would fire from a slightly wrong place. Inside the input, the shot is welded to
the step: the server moves you, then fires from there, looking where that step looked. Bonus: fire
rate is counted in input steps, and the Phase 2 time budget already stops anyone from getting more
steps than real time allows. So a "rapid fire" cheat is the same as a speed hack, and that's
already blocked.

**Hitscan vs projectile.** A hitscan weapon is a ray: the server asks "what's the first box on
this line?" and answers instantly (the slab test from Phase 1's `raycastBoxes`). A projectile is a
little object the server moves every tick, with velocity and gravity; each tick it casts a ray
only as long as the distance it travels, so it can't tunnel through a thin wall or a player even
when it's fast. Drones additionally turn toward the nearest enemy, a little each tick.

**Melee arc.** "In front of you" = the angle between where you look and the direction to the
target is under 35°, the target's body edge is within reach, and the height difference is small.
That's a dot product: `cos(angle) = (look · toTarget) / |toTarget|`. Then a ray from your eyes to
their chest must be clear, so you can't punch through a shop window.

**Armor with diminishing returns.** `armor / (armor + 100)`: 50 armor → 33% less damage, 100 →
50%, 200 → 67%, never more than 80%. Each point helps less than the one before, so armor stacking
is good but never makes anyone immortal.

**Heat per item, not per slot.** Heat and gadget cooldowns are stored by the item's id. If they
were stored per slot, taking off a hot rifle and putting it back on would reset it: a free
cooldown skip. Thinking "what's the cheapest way to break this rule?" is the security habit.

**Death is a server decision.** Your HP lives on the server. If you hack your page to show 100 HP,
you're still knocked out at 0. While you're out, the server throws your inputs away (but still
acknowledges them, so your prediction doesn't pile them up) and refuses pickups, gadgets and
fusing. So you can't grab your own loot bag from the floor while dead.

**Respawn far from your killer.** The Phase 2 spawn picker chose the point farthest from everyone.
Respawns pass a list of positions to avoid that includes your killer, so you don't come back in
front of the person who just knocked you out. Plus 3 s of protection that ends the moment you
attack, so it can't be abused to shoot safely.

**Interpolation and respawns.** Other players are drawn 100 ms in the past, blended between
snapshots. A respawn jumps someone across the mall, and blending would show them gliding through
the walls for a moment. So when a player goes from dead to alive, the client clears their snapshot
buffer and they simply appear at the spawn.

**Why the HUD can't lie for you.** Every number on your HUD (heat, cooldowns, armor, the death
countdown) came from the server in your snapshot. Damage numbers and hit markers appear only when
the server says your hit landed. Changing them in DevTools changes nothing anyone else sees.

### Spec changes and open points (rule 7)

- **Gadget keys:** the spec lists Gadget 1/Gadget 2 slots but no keys. Gadgets are on **G** and
  **T** (both under your left hand). Weapon switch: **mouse wheel** or **X**.
- **Hotbar:** stays food-only. Gadgets have their own slots and keys; putting both on 1-5 would
  mean one key does two very different things.
- **Equipped gear doesn't weigh on the backpack.** It's worn, not carried. The Case-Frame
  Rucksack raises the backpack limit instead.
- **Quantum Tandoor:** the spec says it "heals anyone else it hits". In free-for-all nobody is on
  your side, so it hurts who it hits and heals **you**. In a future team mode it can heal teammates.
- **Revive Power Bank:** "revive kit" in a free-for-all means a self-revive: it heals when you use
  it, and saves you once from a knock-out when charged.
- **Lag compensation:** not added (spec 5.3 says optional on LAN). NETCODE.md explains it.
- **Robots** are Phase 6. The combat code is already shaped for them: anything with a hit box can
  be a target, and damage goes through one function.
- **Comeback mechanics and scoring** (free chocolate milk for last place, points) belong to the
  Mall Mayhem rules in Phase 8.
- **Balance:** a tier-3 beam rifle does ~16 damage at ~5 shots/s (80 per second), so an unarmored
  player lasts ~1.3 s of perfect aim. Heat (overheat after ~3 s of firing) and armor stretch that.
  Every number is in combat.json and fusionTables.json if it feels too fast or too slow.

---

## 3. Commands

Unzip into a fresh folder (keep your Phase 4 folder as a backup), then:

```powershell
npm install
npm run check
npm run dev
```

`npm install` adds nothing new. `npm run check` should end with **608 passed**.

Bots that fight back (dev server running, match started from your browser):

```powershell
npm run bots -- 2 --fight
```

They walk toward the nearest player within 25 m and punch. Their window prints how many kills and
deaths the bots have.

Cheats for testing (dev mode, or `$env:OVERCLOCK_CHEATS = "1"` before `npm run host`):

| Command                       | Does                                                                                                                        |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `/give beam_rifle 4`          | A Prototype beam rifle (any fused item id works: `pc_case_helmet`, `fan_jet_hover_pack`, `mini_turret`, `golden_kazan`...). |
| `/give railgun 5`             | A Quantum railgun.                                                                                                          |
| `/hurt 30`                    | Takes 30 damage (ignores armor). `/hurt 500` knocks you out.                                                                |
| `/tp 0 0 0`                   | Teleport (use the F3 overlay to read positions).                                                                            |
| `/give golden_chocolate_milk` | Drink it: the next knock-out revives you instead.                                                                           |

The item ids of every base and jackpot are in `shared/src/data/fusionTables.json` and
`jackpots.json`.

---

## 4. Manual tests

### Test 1: equip

`/give beam_rifle 4`, `/give pc_case_helmet 3`, `/give motherboard_plate 3`,
`/give fan_jet_hover_pack 3`, `/give overclock_injector 3`. Press **Tab**: the eight slots are on
the left. Double-click each item: it jumps into its slot. Hover a helmet in the backpack while
wearing another: ▲/▼ compares them. Drag the rifle from Weapon 1 onto Weapon 2. Drag a slot back
onto the grid: it's unequipped. Screenshot: `phase-5-equipment.png`.

### Test 2: shoot

Close the backpack. Bottom right: your weapons (I, II) with heat bars, gadgets (G, T) and armor.
Hold **left mouse** on a wall: cyan tracers. Keep firing: the heat bar turns red, then
**OVERHEATED** for 3 s. Press **R** to vent heat early. Hold **right mouse**: the view zooms and you
walk slower. Scroll the **mouse wheel** or press **X**: the other weapon comes up (fists if the
slot is empty). Screenshot: `phase-5-shooting.png`.

### Test 3: PvP (2 laptops, or 2 tabs)

Second laptop joins. Both equip something (`/give` works only for the host; let the friend pick up
loot or have the host drop gear with **Q**). Shoot each other:

- the shooter sees a white **×** hit marker and floating damage numbers,
- the target sees a red flash at the screen edge and a red arrow pointing toward the shooter,
- HP bars on name tags go down.

Screenshots: `phase-5-pvp-shooter.png`, `phase-5-pvp-hurt.png`.

### Test 4: knocked out

Keep shooting until one of you drops. The victim's character tips over; their screen shows
**KNOCKED OUT by Dovud** with the weapon's full name, how many parts went into the bag, and a 5 s
countdown. Everyone sees a killfeed line at the top. A glowing purple **loot bag** lies where they
fell: press **E** on it to take what fits. After 5 s they're back far away, with a cyan shimmer and
"Spawn protection" for 3 s (attacking ends it). Screenshots: `phase-5-death.png`,
`phase-5-killfeed.png`, `phase-5-loot-bag.png`.

### Test 5: see the gear

Press **V** (third person). Helmet on your head, plate on your chest, the weapon in your hand, the
other one on your back, the hover pack too. The second laptop sees the same on you.
Screenshot: `phase-5-gear-third-person.png`.

### Test 6: gadgets and back items

Press **G** / **T**: the gadget's icon grays out with a countdown. Try:

- `/give wifi_scanner 3`: cyan diamonds mark enemies near you through walls,
- `/give mini_turret 3`: a turret shoots the second laptop's player,
- `/give memory_leak_grenade 3`: a green puddle that hurts and slows,
- `/give router_teleporter 3`: you jump forward,
- `/give hologram_decoy 3`: a see-through copy of you; shoot it from the second laptop and it pops,
- with the hover pack: jump, then **hold Space**: you climb (energy drains), the jet flames.

Screenshot: `phase-5-gadgets.png`.

### Test 7: solar and the light

Solar items are made from solar parts. `/give pv_panel 4` and `/give lens 4`, fuse them at a
workbench (F), and if the result is something you can wear, its tooltip shows **☀ Solar**. Wear it. The armor badge shows ☀ and the light %: 100% under the
skylight on the top floor, 70% in a store, 45% in the corridors. Energy refills faster in the light.

### Test 8: try to cheat

With a match running and the second laptop as host:

```powershell
node tools/evil-client.mjs http://192.168.x.x:3000
```

New lines: equipping items you don't own and fake slots (`weapon3`, `__proto__`) are refused;
180 "fire" inputs at once still give only the fists' rate of attacks; `/hurt` says the cheats are
off; 60 vent/gadget messages are rate limited and the server keeps answering.

### Test 9: bots that fight

```powershell
npm run bots -- 3 --fight
```

Start a match: the bots come at you and punch. Shoot them, die to them, watch the killfeed and the
loot bags. The F3 overlay shows FPS; please send me your number while 3 bots are fighting near you.

---

## 5. If something looks wrong

| You see                               | Likely cause and fix                                                            |
| ------------------------------------- | ------------------------------------------------------------------------------- |
| Left click does nothing               | Click into the game first (the mouse must be captured), and close the backpack. |
| "Recharging: 12 s"                    | That gadget's cooldown; its icon shows the seconds left.                        |
| No tracers, but damage numbers        | The tracer lasts 0.12 s; at very low FPS you can miss it.                       |
| Gear doesn't show on the other laptop | Refresh both (protocol 6). Old Phase 4 tabs can't join.                         |
| Hit the target but no damage          | They're protected (cyan shimmer, 3 s after a respawn) or behind glass.          |
| Can't take off a weapon               | The backpack is full: drop something first.                                     |

---

## 6. Commit

```powershell
git add .
git commit
```

```text
feat: phase 5 combat and equipment

- 8 equipment slots (head, chest, legs, back, 2 weapons, 2 gadgets);
  equipped gear is visible on characters, weapon in hand / on the back
- Server-side combat: hitscan, piercing, pellets, projectiles with
  gravity and homing, melee arcs, charge shots, explosions with falloff
- Fire button travels inside the input step; cooldowns count in input
  time, so flooding inputs can't fire faster
- Heat (overheat lock, vent with R, Ayran), energy, EMP, solar charging
  by light level; armor = armor / (armor + 100), capped at 80%
- 16 gadgets (grenades, puddles, smoke, scanner, decoy, turret,
  teleport, vacuums, portals, rewind) and hover/glide back items
- Every Phase 4 affix effect works in combat
- Death: killfeed, death screen, 30% of parts in a loot bag, 5 s
  respawn far from the killer, 3 s spawn protection
- HUD: weapons and heat, gadget cooldowns, hit markers, damage numbers,
  hurt arrows; first-person weapon with recoil and aim zoom
- combat.json for all behaviour; bots --fight; evil client covers
  combat; 608 tests
```

---

## 7. Next

Phase 6 is enemies and AI: robo-vacuums, security drones, mannequin bots and the Mall Cop Mech,
with A\* pathfinding across floors and loot drops. It waits for your "next".
