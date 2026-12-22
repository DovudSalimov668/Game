# Combat and equipment (Phase 5)

This file explains how fighting works, where every number lives, and how to
change it. The short version:

- **Fusion** decides an item's **numbers** (damage, rate, range, heat, armor…).
- **`shared/src/data/combat.json`** decides its **behaviour**: is it a hitscan
  beam or a flying arrow, what does a hit do, what does a gadget do.
- The **server** does every check and every hit. The browser only sends "fire
  is held" (one bit in the input) or "use gadget 1", and draws what the server
  reports.

## 1. Equipment slots

Eight slots (spec 7.4): **Head, Chest, Legs, Back, Weapon 1, Weapon 2,
Gadget 1, Gadget 2**.

| Fused category | Slot                                                                  |
| -------------- | --------------------------------------------------------------------- |
| Ranged, melee  | Weapon 1 or Weapon 2                                                  |
| Armor          | its own slot (head/chest/legs, set in `fusionTables.json`)            |
| Back           | Back                                                                  |
| Gadget         | Gadget 1 or Gadget 2                                                  |
| Maker, junk    | can't be equipped (makers work from the backpack, junk is for fusing) |

- Open the backpack with **Tab**: the slots are on the left. **Double-click** a
  fused item to equip it, or **drag** it onto a slot. Drag it back onto the
  grid (or double-click the slot) to take it off.
- Equipped items **leave the backpack**, so they don't count toward its 30 kg.
- The tooltip of a backpack item **compares** it with what you're wearing
  (▲ better, ▼ worse).
- Everyone sees your gear: helmet on the head, plate on the chest, the weapon
  in your hand, the other weapon slung on your back, the hover pack on your back.

## 2. Weapons

No weapon = **fists** (8 damage, 1.6 hits per second, 1.7 m reach), so you can
fight from the first second.

Hold **left mouse** to attack, **right mouse** to aim (camera zooms in, spread
drops to 40%, you walk at 75%). **Mouse wheel** or **X** switches weapons.

| Mode               | Weapons                                                                                | How it works                                                                    |
| ------------------ | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `hitscan`          | beam rifle, laser pistol, railgun, taser whip, spark minigun, twin-core, laser pointer | instant line from your eyes; first thing on the line is hit; walls stop it      |
| `pierce` (hitscan) | railgun, Gauss-Mart railgun                                                            | the line goes through every player until a wall                                 |
| `pellets`          | capacitor shotgun                                                                      | 8 hitscan pellets in a cone share the damage                                    |
| `projectile`       | drone launcher, EMP launcher, disk thrower, antenna bow                                | a real flying object, simulated on the server, with speed, gravity and lifetime |
| `melee`            | hammers, mace, whip, blade, baton, axe                                                 | hits up to 2 targets in a 70° arc in front of you within the weapon's reach     |
| `charge`           | Gauss-Mart railgun                                                                     | hold to charge (1 s), release; a tap fires at 30%                               |

**On-hit effects** (`onHit` in combat.json): taser and shock baton **slow**,
the EMP launcher **EMPs** (no gadgets, no energy weapons, no hover pack), the
Thermal Throttle Hammer **burns** (damage over time) and slows.

### Fire rate

The time between attacks is `1 / rate`. Green Tea's "+40% faster cooldowns"
divides it by 1.4. The server counts this in **input time** (the same 1/60 s
steps as movement), so sending more inputs per second never fires faster.

### Heat

Every shot adds the weapon's **heat** stat. Thermal armor's **heat
resistance** reduces it (capped at 60%).

| Rule                   | Value                                             |
| ---------------------- | ------------------------------------------------- |
| Overheat at            | 100                                               |
| Lock after overheating | 3 s, then it's cold again                         |
| Cooling                | 30 per second, starting 0.5 s after the last shot |
| Vent (**R**)           | dumps all heat in 1.2 s, you can't fire meanwhile |
| Ayran                  | clears all weapon heat at once                    |

Heat belongs to the **item** (by its id), so taking a hot weapon off and
putting it back on doesn't cool it.

### Energy

Energy weapons (taser, drone launcher, EMP launcher, energy blade, shock
baton, antenna bow) spend their **energy** stat per attack. Energy regenerates
1 per second; Battery Backpacks and other `capacity` items raise the maximum.

## 3. The damage formula

```
outgoing = weapon damage
         × (1 + Shashlik damage buff)
         × 1.15 if the weapon is "of the Night Shift" and you stand in the dark
         × wear (Planned Obsolescence: −1% per minute carried, never below 50%)

taken    = outgoing × (1 − armor / (armor + 100))     (reduction capped at 80%)
         × (1 − Plov's damage resistance)
```

| Total armor | Damage taken |
| ----------- | ------------ |
| 0           | 100%         |
| 25          | 80%          |
| 50          | 67%          |
| 100         | 50%          |
| 200         | 33%          |

Why `armor / (armor + 100)`: every extra point still helps, but a little less
than the one before ("diminishing returns"), so stacking armor never makes
anyone immortal. Burns ignore armor; heat resistance reduces them instead.

Explosions deal 100% at the center and 50% at the edge, and only to people with
a clear line to the blast (a wall protects you).

## 4. Gadgets

**G** uses Gadget 1, **T** uses Gadget 2. Each gadget has its own cooldown (its
`cooldown` stat); the server stores it per item, so swapping slots doesn't reset
it. EMP stops all gadgets while it lasts.

| Gadget                            | Action                                                                          |
| --------------------------------- | ------------------------------------------------------------------------------- |
| Memory Leak Grenade               | thrown; leaves a puddle that hurts and slows (35%)                              |
| EMP Grenade                       | thrown; EMPs everyone in the radius and stuns enemy turrets/vacuums             |
| Wi-Fi Scanner                     | marks enemies within its radius through walls (cyan diamonds)                   |
| Hologram Decoy                    | a see-through copy of you; enemies' shots and drones go for it; one hit pops it |
| Mini Turret                       | shoots the nearest enemy in sight within 20 m; 60 HP                            |
| Router Teleporter                 | jumps you forward up to its range, stopping before walls                        |
| Robo-Vacuum Buddy                 | chases the nearest enemy and nibbles them                                       |
| Smoke Bomb                        | a cloud that blocks the sight of turrets and vacuums                            |
| Revive Power Bank                 | heals you over 2 s; **also** saves you once from a knock-out when charged       |
| Overclock Injector                | a short speed boost                                                             |
| The Memory Leak (jackpot)         | a puddle that grows to 3× its size                                              |
| Blue Screen Bomb (jackpot)        | EMP plus a "blue screen" over the enemy's HUD                                   |
| Router of Teleportation (jackpot) | two portals; walk into one, come out of the other (anyone can use them)         |
| Robo-Vac Commander (jackpot)      | three vacuums at once                                                           |
| Quantum Tandoor (jackpot)         | throws hot samsa: hurts who it hits and heals you                               |
| The Ctrl+Z (jackpot)              | rewinds your position and HP by 5 s, once per life                              |

## 5. Back items

| Item                   | Effect                                                                |
| ---------------------- | --------------------------------------------------------------------- |
| Fan-Jet Hover Pack     | hold **Space** in the air to climb; uses its `energy` stat per second |
| Solar Wings            | hold Space in the air to glide; free                                  |
| Battery Backpack       | more max energy                                                       |
| Spare Arm              | punches the nearest enemy within 2.2 m by itself                      |
| Case-Frame Rucksack    | the backpack holds more kg                                            |
| Golden Kazan (jackpot) | armor, and a free plov every 45 s                                     |

How hovering works: holding Space in the air pulls your vertical speed toward
`lift − 4` m/s at 30 m/s². A pack with lift 7 climbs at +3 m/s; wings with lift
3 sink at −1 m/s. The lift value travels in your movement state, so your
browser predicts it with the same shared code as the server.

## 6. Solar charging

Items made with a **solar** part (PV cell, panel, inverter, charge controller,
MPPT module, solar film, deep-cycle battery), with the Solar-Kissed affix, or
the Helios Aegis are **solar items**. For each one you wear:

- **+1.5 energy per second × light**, and
- its gadget cooldown runs at **0.6× in the dark up to 1.4× in full light**.

Light levels (`light` in combat.json): atrium under the skylight 0.85 (ground)
to 1.0 (top floor), inside a store 0.7, concourse 0.45, basement (Phase 8)
0.15. The HUD shows ☀ and the light where you stand when you wear solar gear.

## 7. Affix effects

All affixes from Phase 4 work now:

| Affix                   | Effect in a fight                                           |
| ----------------------- | ----------------------------------------------------------- |
| Quantum-Entangled       | 10% of attacks move you 1 m to the side                     |
| Buggy                   | 15% of attacks shoot confetti                               |
| Static-Charged          | hits jump to one more enemy within 5 m for 50%              |
| Bricked                 | 8% of attacks do nothing                                    |
| Ad-Supported            | plays a loud jingle every 30 s (everyone near you hears it) |
| of the Blue Screen      | hits freeze the target's HUD for 1 s                        |
| of the Night Shift      | +15% damage when you stand in the dark (light < 0.35)       |
| of Planned Obsolescence | −1% damage/armor per minute carried (min 50%)               |
| of the Chaikhana        | +1 HP per second while you stand still                      |
| of Spaghetti Code       | its stats shuffle ±10% every time you respawn               |
| of Extended Warranty    | the first hit of each life does nothing                     |
| of Lag                  | your hits land 0.2 s late                                   |
| of the Bazaar           | makers sometimes make two                                   |
| RGB-Lit                 | glows in rainbow colours on your character                  |
| Solar-Kissed            | counts as a solar item                                      |

## 8. Death and respawn (spec 12)

1. At 0 HP: if a charged **Revive Power Bank** is equipped, it saves you. If you
   have a **Golden Chocolate Milk** revive charge, you come back at 50% HP with
   2 s of protection. Otherwise you're **knocked out**.
2. The **killfeed** shows `Killer [full weapon name] Victim` to everyone. Burns
   and falls credit whoever hurt you in the last 10 s.
3. About **30% of your backpack parts** (rounded up, chosen at random) go into a
   glowing **loot bag** at the spot. Anyone can grab it with **E**; whatever
   doesn't fit stays in the bag. Equipped gear, food and other fused items stay
   with you. Bags disappear after 2 minutes.
4. The death screen shows who knocked you out and with what, and counts down.
5. After **5 s** you respawn at the spawn point farthest from your killer and
   everyone else, with full HP and **3 s of spawn protection** (no damage dealt
   or taken; attacking ends it early). Falling out of the mall counts as a death.

## 9. Changing the numbers

Everything above is in `shared/src/data/combat.json`:

- `rules`: armor constant, heat, respawn, protection, loot fraction, every affix
  number.
- `light`: how bright each part of the mall is.
- `fists`: the unarmed attack.
- `weapons.<base id>`: `mode`, `color`, `sound`, `spread`, `pellets`, `beams`,
  `pierce`, `projectile` (`shape`, `speed`, `gravity`, `lifetime`, `homing`,
  `explode`), `onHit`.
- `gadgets.<base id>`: `action` and its settings.
- `back.<base id>`: `hover`, `autoAttack`, `reach`.

**Adding a new weapon:** add the base to `fusionTables.json` (Phase 4, see
FUSION.md), then add an entry under `weapons` here. `npm test` fails with
"weapon without a behaviour in combat.json" until you do, so you can't forget.

## 10. What the server checks (see also SECURITY.md)

- Fire rate, heat, energy and EMP: per attack, in server/src/systems/combat.ts.
- Who gets hit: rays and boxes on the server, from your **server** position and
  the look direction of that exact input step.
- Gadget cooldowns per item, EMP, being alive, hands free (not eating or fusing).
- Equip: you own the item, it's fused gear, the slot fits.
- No message from the client contains damage, a target or a position.

**Not done (on purpose):** lag compensation. The server checks hits against
where players are on the server _now_. On a LAN with 1-5 ms ping you can't
notice; on the internet you'd have to lead your shots. NETCODE.md describes how
"rewind time" lag compensation would work.
