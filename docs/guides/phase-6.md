# Phase 6 guide: robots and AI

Plan, reasoning, commands and manual tests for Phase 6: robo-vacuum swarms, security drones with
spotlights and tasers, mannequins that only move when nobody looks, and the Mall Cop Mech. They
patrol, hear noise, chase you between floors over the escalators (A\* pathfinding), drop parts, and
scale with the number of players and the difficulty. All the rules and numbers in detail:
`docs/ROBOTS.md`.

---

## 1. The plan

### Files created or changed

| Path                                              | Why                                                                                                                   |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `shared/src/data/robots.json`                     | **New.** Every robot number: HP, speed, sight, attacks, drops, difficulty, population, AI timings.                    |
| `shared/src/logic/robots.ts`                      | **New.** Robot types, how many robots for N players, hit boxes, "is this mannequin being looked at", data checks.     |
| `shared/src/logic/robots.test.ts`                 | **New.** 8 tests: data, view cones, facing, hit boxes, taser odds.                                                    |
| `shared/src/nav/navGrid.ts`                       | **New.** The robots' map: 1 m walkable grid per floor, escalator links, A\* with a binary heap, path smoothing.       |
| `shared/src/nav/navGrid.test.ts`                  | **New.** 5 tests on a tiny test mall (around a wall, straight lines, budget, snapping).                               |
| `shared/src/types/messages.ts`                    | Protocol 7: `robots` in snapshots, robot effects (alarm, zap, robot hit, windup, robot down), 2 test cheats.          |
| `server/src/systems/robots.ts`                    | **New.** `RobotSystem`: spawning, the state machine, senses, noise, movement, attacks, damage, drops, respawns, LOD.  |
| `server/src/systems/combat.ts`                    | Robots are targets for every weapon and gadget; robots hurt players through the same damage path; killfeed by robots. |
| `server/src/Game.ts`                              | Builds the nav grid (cached per seed), runs the robots every tick, footstep noise, robots in snapshots, cheats.       |
| `server/src/Room.ts`, `admin.ts`, `validation.ts` | `/spawn` and `/robots` test cheats (host only, cheats on).                                                            |
| `server/src/Game.robots.test.ts`                  | **New.** 26 tests: nav grid, population, chasing, packs, alarm, taser, mannequin, Mech charge, upstairs, drops, LOD.  |
| `server/src/bots/runBots.ts`                      | `--fight` bots punch robots too; the report shows robots in view and their share of the bytes.                        |
| `client/src/render/robotModels.ts`                | **New.** The four robot models from simple shapes, mannequin poses, status light colors.                              |
| `client/src/render/robots.ts`                     | **New.** `RobotsView`: interpolation, animation (brushes, rotors, Mech stride, slams), health bars, boss info.        |
| `client/src/render/combatFx.ts`, `sfx.ts`         | Taser bolts, alarm flash, robot explosions; siren, taser, slam, windup and break-apart sounds.                        |
| `client/src/ui/combatHud.ts`, `statusHud.ts`      | Boss bar for the Mech; the taser slow shows as a buff icon.                                                           |
| `client/src/main.ts`, `index.html`, `style.css`   | Wiring, `/spawn` and `/robots` chat commands, F3 robot count.                                                         |
| `docs/ROBOTS.md`                                  | **New.** Every rule and number, the pathfinding explained, tuning.                                                    |
| `tools/evil-client.mjs`                           | Robot cheat attempts.                                                                                                 |

No new libraries this phase.

### One server tick for one robot

```text
tick (30/s)
  far from every player? think only every 3rd or 10th tick (with the saved-up time)
  burning? take damage. EMP? stunned: do nothing (drones sink)
  mannequin? is anyone looking at it? → frozen
  every 100 ms: look around (sight range, field of view, raycast for walls and smoke)
    → sees someone: reaction time, then chase (vacuums: the whole group)
    → drone sees someone: alarm, robots within 26 m come
  state machine: idle → patrol → alert → chase ↔ attack → return
    chase: straight line if clear, otherwise A* path (refreshed every 0.6 s)
    move with the players' own stepMovement() (walls, escalators), in small sub-steps
  attack in reach → Combat.robotHitPlayer() → armor → HP → maybe knocked out
snapshot: robots within 70 m as small arrays [id, kind, x, y, z, yaw, hp, maxHp, state, pose]
```

---

## 2. Key concepts, explained

**State machine.** A robot is always in exactly one state (idle, patrol, alert, chase, attack,
return, stunned, and for the Mech windup and charge). Each state is a small piece of code that
answers "what do I do this tick, and when do I switch?". This is the classic way to write game AI:
easy to read, easy to test ("put a player in front of a vacuum, run 6 seconds, it should be
biting"), and each robot kind only changes a few decisions instead of having its own big brain.

**A\* in one paragraph.** Breadth-first search would spread out evenly in all directions, like
water. A\* adds a guess of the remaining distance and always expands the cell with the lowest
"cost so far + guess", so it rushes toward the goal and only spreads out around obstacles. As long
as the guess never overestimates (ours is the exact distance on an empty grid), the path is the
shortest one. Escalators are just extra neighbors, which is how the same search crosses floors.
Details and pictures: `docs/ROBOTS.md`.

**Why robots use the players' movement code.** We already have a tested `stepMovement()` that
handles walls, ramps, steps and gravity. A robot "presses W" toward its next waypoint and the same
code moves it. No second physics system, and robots can never walk through a wall a player can't.
The only difference: a fast robot's step is cut into pieces of at most 20 cm, so the charging Mech
can't tunnel through a 30 cm shop window in one 33 ms tick.

**Level of detail (LOD) for AI.** The spec says "update far enemies less often". Robots near a
player think every tick; 35-70 m away every 3rd tick; farther every 10th tick, with a bigger time
step so they still move at the right speed. Line of sight (the expensive raycasts) runs 10 times a
second. With 38 robots for 8 players on hard, the robots cost about 0.2 ms of the 33 ms tick.

**Compact snapshots.** 30 robots × 20 snapshots per second adds up. Each robot travels as a plain
array of 10 numbers, not an object with names (`[12,0,-61.2,0,-24.7,1.57,30,30,1,0]` instead of
`{"id":12,"kind":"vacuum",...}`), and only robots within 70 m are sent. Measured with 4 fighting
bots and 15 robots in view: robots are about a quarter of each snapshot.

**The mannequin trick.** "Frozen while you look at it" is decided by the server, from your look
direction (it's in every input). Inside a 50° cone of your view and with a clear line to its head
or feet = you see it. The client only draws the pose the server picked, and snaps to it without
blending, so it never "moves" while it's on your screen.

**Robots can't be fooled by the client either.** Robots exist only on the server. The client
draws them from snapshots and can't spawn, move, hurt or kill one except by shooting (the same
FIRE bit as Phase 5). A modified browser can draw robots wherever it likes; the server doesn't
care.

### Spec changes and open points (rule 7)

- **The Mech's warehouse.** The spec says the Mall Cop Mech guards "the warehouse", but the
  warehouse comes with the full mall in Phase 8. Until then it guards **the biggest store on the
  ground floor** (on seed "overclock" that's a supermarket). Phase 8 moves it.
- **The Janitor Unit** (basement boss) and **robot-kill points** are Phase 8, as the spec plans.
  The server already counts each player's robot kills by kind, and robots.json has their points.
- **Drones stay on the concourse** of their floor: store doorways have a sign band at 3.2 m, right
  where they fly. They still shoot into a store when they can see you. They don't follow you to
  another floor (but they shoot across the atrium if they can see you).
- **Who gets the kill.** If a robot's attack knocks you out, the robot gets it, even if another
  player hurt you a moment before. That's simpler to read in the killfeed; Phase 8 can revisit it
  for scoring.
- **Players don't bump into robots** (or each other). Robots stop at your feet to attack. Solid
  bodies would need the same collision on both sides of the prediction, for very little fun.
- **The hologram decoy** fools players and homing drones, not robots (robots go by what they see
  and hear). An idea for Phase 9.

---

## 3. Commands

Unzip into a fresh folder (keep your Phase 5 folder as a backup), then:

```powershell
npm install
npm run check
npm run dev
```

`npm install` adds nothing new. `npm run check` should end with **647 passed**.

Test cheats (dev mode, or `$env:OVERCLOCK_CHEATS = "1"` before `npm run host`):

| Command                  | Does                                                                     |
| ------------------------ | ------------------------------------------------------------------------ |
| `/spawn mech`            | A Mall Cop Mech 4 m in front of you (`vacuum`, `drone`, `mannequin` too) |
| `/robots off`            | Removes every robot and stops new ones (to test PvP alone)               |
| `/robots on`             | Robots come back within 5 s                                              |
| `/robots clear`          | Removes every robot; new ones arrive in 5 s                              |
| `/give beam_rifle 4`     | A Prototype beam rifle (from Phase 5)                                    |
| `/give pc_case_helmet 4` | Some armor                                                               |
| `/tp mech`               | Into the Mall Cop Mech's store                                           |

Bots that fight (they punch players and ground robots):

```powershell
npm run bots -- 3 --fight
```

---

## 4. Manual tests

Start `npm run dev`, open `http://localhost:5173`, start a match. Press **F3**: the overlay now has
a "robots" line (how many are within 70 m of you).

### Test 1: robots are there

Walk into a few stores. Expect: groups of 3-4 round vacuums with a cyan light ring, mannequins
standing in stores, a white drone with a faint light cone flying over the concourse. Their lights
are **cyan** when calm, **amber** when they heard something, **red** when they're after you.

### Test 2: vacuum swarm and noise

Stand 20 m from a vacuum group and fire one shot into the air. Expect: they turn amber and come to
where you were. Let them see you: they turn red and chase you, biting (small red arrows, your HP
drops a little at a time). Shoot one: the whole group comes. Destroyed vacuums burst into bits,
and sometimes leave a part on the floor.

### Test 3: drone alarm

Walk in front of a drone's light cone. Expect: a siren, red light, nearby robots come running, the
drone hovers a few metres away and shoots blue lightning (taser). A hit slows you for a moment (a
"-35% speed" icon appears next to your health). It misses more when you run.

### Test 4: mannequin

`/spawn mannequin`, look at it, then turn around for 2 seconds and turn back. Expect: it doesn't
move while you look, it's much closer (and in a different pose) when you look back. Keep your back
turned: it grabs you (18 damage). Two players: it can't move while either of you looks at it.

### Test 5: the Mall Cop Mech

Equip a weapon and armor (`/give beam_rifle 4`, `/give pc_case_helmet 4`, Tab, double-click), then
`/tp mech` (the Mech's own store) or `/spawn mech`. Step back 10 m. Expect:

- the boss bar appears above your health bar ("MALL COP MECH · 650 / 650"),
- the Mech crouches, flashes white and red, an engine revs: **step sideways**. It charges in a
  straight line; if it hits you, you take damage and fly back. If it runs into a wall it's stunned,
- up close it raises both fists and slams the ground (everyone in front of it gets hurt),
- when it's destroyed: a big explosion, everyone sees it in the killfeed, and **3 Prototype or
  Quantum parts** lie on the floor.

### Test 6: robots follow you upstairs

Get a vacuum or mannequin to chase you, then run up an escalator. Expect: it follows you up the
escalator (A\* path through the escalator link), not into the wall under it.

### Test 7: second laptop

Both laptops in the same match. Expect: both see the same robots in the same places, both can hurt
them, the health bar of a hurt robot shows on both. A robot chasing laptop B can be shot by
laptop A.

### Test 8: try to cheat

```powershell
node tools/evil-client.mjs http://192.168.x.x:3000
```

New lines: `/spawn mech` and `/robots off` say the cheats are off; a fake robot kind (`__proto__`)
is "Unknown admin command"; there's no message to hurt or kill a robot directly.

### Test 9: performance

`npm run bots -- 3 --fight`, start the match, play near the robots. Watch F3: FPS, server tick,
KB/s. Please send me your FPS and the server tick while fighting the Mech or a vacuum swarm.

---

## 5. If something looks wrong

| You see                               | Likely cause and fix                                                                         |
| ------------------------------------- | -------------------------------------------------------------------------------------------- |
| "Version mismatch (server 7, page 6)" | An old tab: press Ctrl+F5.                                                                   |
| No robots at all                      | Someone typed `/robots off`: type `/robots on`.                                              |
| Robots ignore you                     | You have spawn protection (3 s after a respawn, cyan shimmer), or they can't see you yet.    |
| A robot stands still and red          | It's waiting at the edge of its home area (leash) or can't reach you (you're on a shelf).    |
| The mannequin never moves             | Someone (maybe the other laptop) is looking at it.                                           |
| Low FPS near many robots              | Tell me the F3 numbers; the robot models are simple, but many at once still cost draw calls. |

---

## 6. Commit

```powershell
git add .
git commit
```

```text
feat: phase 6 robots and AI

- Four rogue robots: robo-vacuum swarms, security drones with a
  spotlight and taser, mannequins that only move while nobody looks,
  and the Mall Cop Mech (slam, wind-up charge, knockback, crash stun)
- Server-side state machine: idle, patrol, alert, chase, attack,
  return, stunned; reaction time, leash, hearing (shots, explosions,
  sprinting), drone alarm, vacuum packs
- Nav grid per floor with escalator links, A* with a binary heap,
  string-pulling smoothing, connected areas; robots move with the
  players' own stepMovement()
- AI level of detail: far robots think every 3rd/10th tick
- Robots are targets for every weapon and gadget (EMP stuns, puddles
  slow); robots name themselves in the killfeed and death screen
- Drops scale with the robot (the Mech: Prototype/Quantum parts);
  respawns; density scales with players and difficulty
- Compact robot arrays in snapshots (70 m interest radius)
- Client: original robot models, animation, health bars, Mech boss
  bar, taser and explosion effects, sounds
- /spawn and /robots test cheats; robots.json; 647 tests
```

---

## 7. Next

Phase 7 is character customization: the full customizer, a lobby preview, saving in localStorage,
server validation and procedural animations. It waits for your "next".
