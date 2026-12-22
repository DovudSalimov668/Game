# Devlog: Phase 5, combat and equipment

Date: December 2026.

## What was built

- **Eight equipment slots** next to the backpack (Tab): head, chest, legs, back, two weapons, two
  gadgets. Double-click or drag to equip; tooltips compare with what you wear.
- **Visible gear** on every character: helmet, chest plate, leg pieces, back item, the active
  weapon in the hand and the other one slung on the back, gadgets on the belt. Quantum gear glows,
  RGB-Lit gear cycles through the rainbow.
- **23 weapon behaviours** in `combat.json`: hitscan beams, piercing rails, an 8-pellet shotgun,
  homing drones, exploding EMP shells, disks, arrows that drop, a charge railgun, twin crossing
  beams, seven melee weapons, plus fists for everyone.
- **Heat, energy, EMP, solar charging** and the armor formula `armor / (armor + 100)`.
- **16 gadgets** (grenades, puddles, smoke, scanner, decoy, turret, teleporter, vacuums, portals,
  rewind…) and **6 back items** (hover pack, glider wings, battery, spare arm, rucksack, kazan).
- **All 33 Phase 4 affixes** now do something in a fight (chain hits, blue screen, lag, jingle,
  confetti, rest heal, warranty, wear…).
- **Death**: killfeed, death screen with the full weapon name, 30% of your parts in a loot bag,
  5 s respawn far from the killer, 3 s spawn protection, self-revives.
- **Hit feedback**: hit marker (red on a kill), floating damage numbers, red edge flash with an
  arrow toward the attacker, sounds, a first-person weapon with recoil and aim zoom.
- `npm run bots -- 3 --fight`, and the evil client attacks combat too.

## Key concepts learned

- **Put the fire button in the input, not in its own message**: the shot is tied to the exact
  movement step and look direction, and the input time budget from Phase 2 automatically caps the
  fire rate.
- **Hitscan = ray vs boxes; projectiles = short rays every tick** (no tunnelling through walls).
- **Dot product for "is it in front of me"** (melee arc), **slab test** for ray vs box.
- **Diminishing returns** for armor: `x / (x + k)`.
- **Store cooldowns per item, not per slot**, or unequip/re-equip becomes a cooldown skip.
- **A small interface between systems** (`CombatHost`): the combat code can be tested and read
  on its own, and `Game.ts` doesn't grow to 2,000 lines.
- **Clear interpolation history on a teleport**, or remote players glide through walls.

## Problems hit and how they were solved

| Problem                                                                                                                                                               | Fix                                                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A slow weapon (railgun, 0.5 shots/s) never overheated in the test                                                                                                     | That's correct: heat cools 30/s after 0.5 s, faster than a slow gun adds it. The test now uses the spark minigun (14 shots/s), which does overheat.                           |
| Wings test: "falling without wings" kept jumping (Space held = jump on landing)                                                                                       | The glide test starts in the air at 10 m and compares heights after 1 s.                                                                                                      |
| The burn's slow used a made-up source id (`…_slow`), so its buff icon was a gray box                                                                                  | Same source as the burn: buffs are keyed by source + stat, so both live side by side with the right icon.                                                                     |
| In the browser test the fighting bot knocked me out while my backpack was open; the death closed the backpack, and the next Tab opened it again, so chat never opened | Correct game behaviour (death closes panels). The test script now checks whether a panel is open instead of pressing Tab blindly, and starts the bot only after I'm equipped. |
| Respawned players glided across the mall for 100 ms                                                                                                                   | The client clears a remote player's snapshot buffer when they come back from the dead.                                                                                        |
| `/hurt` stopped at 1 HP in Phase 4                                                                                                                                    | Now it can knock you out (that's how you test death alone).                                                                                                                   |

## Measurements

| What                                                      | Number                                                  |
| --------------------------------------------------------- | ------------------------------------------------------- |
| Tests                                                     | 608 passed (Phase 4: 555)                               |
| New shared combat tests                                   | 26                                                      |
| New server combat tests                                   | 26 + 1 validation test                                  |
| Snapshot size, 1 fighting bot                             | 16-20 KB/s per bot (Phase 4 idle: ~26 KB/s with 6 bots) |
| Fire flood from the evil client (180 fire inputs at once) | 2 punches went through (fists: 1.6/s), 0 hits landed    |
| Cheats on a server started without OVERCLOCK_CHEATS       | `/give`, `/luck`, `/hurt` all refused                   |

## Screenshots to take

Save them in `docs/devlog/screenshots/`. My reference images are in `docs/devlog/reference/`.

| File                            | What it shows                                                            |
| ------------------------------- | ------------------------------------------------------------------------ |
| `phase-5-equipment.png`         | The backpack with the 8 equipment slots filled, a tooltip comparing gear |
| `phase-5-shooting.png`          | Tracers, the weapon panel with the heat bar, the first-person weapon     |
| `phase-5-pvp-shooter.png`       | Hit marker and damage numbers on the second laptop's player              |
| `phase-5-pvp-hurt.png`          | The red flash and arrow on the player being shot                         |
| `phase-5-death.png`             | The KNOCKED OUT screen with the weapon's full name                       |
| `phase-5-killfeed.png`          | The killfeed line at the top                                             |
| `phase-5-loot-bag.png`          | The purple loot bag with the "[E] Pick up Loot bag" prompt               |
| `phase-5-gear-third-person.png` | Third person: helmet, plate, weapon in hand, pack on the back            |
| `phase-5-gadgets.png`           | A gadget in action (turret, puddle, portals or scanner marks)            |
