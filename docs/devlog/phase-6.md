# Devlog: Phase 6, robots and AI

Date: December 2026.

## What was built

- **Four rogue robots** (all original designs, built from simple shapes):
  - **Robo-vacuums** in groups of 3-4: fast, they hunt as a pack and come to noise.
  - **Security drones** that fly patrol loops over the concourse with a spotlight cone. When one
    spots you: a siren, nearby robots come running, and it tases you from a distance (slows you).
  - **Display mannequins** that can't move while any player looks at them, and stand in a new pose
    every time you look back.
  - **The Mall Cop Mech**, a 3 m mini-boss guarding the biggest ground-floor store: slams, a
    telegraphed wind-up charge with knockback, a stun when it crashes into a wall, self-repair, a
    boss bar, and 3 Prototype/Quantum parts when it falls.
- **A state machine** for every robot (idle, patrol, alert, chase, attack, return, stunned; windup
  and charge for the Mech) with reaction time, leash distances and hearing.
- **Pathfinding**: a 1 m walkable grid per floor built from the collision boxes, escalator links
  between floors, A\* with a binary heap, string-pulling smoothing, connected-area checks.
- **Drops, respawns, density** by player count and difficulty (easy, normal, hard).
- **Robots in combat**: every weapon and gadget hurts them, EMP stuns them, puddles slow them,
  turrets shoot them; robots appear in the killfeed and on the death screen.
- **Client**: robot models and animation, status-light colors, health bars, the Mech boss bar,
  taser bolts, robot explosions, siren, slam and windup sounds.
- `/spawn` and `/robots` test cheats; fighting bots punch robots; the evil client tries robot cheats.

## Key concepts learned

- **Finite state machines** for game AI: one state at a time, small code per state, clear
  transitions, easy to test.
- **A\***: expand the lowest "cost so far + honest guess"; octile distance as the guess on an
  8-direction grid; a binary heap for the open list; no corner cutting.
- **Path smoothing by line of sight** (string pulling): 150 cells become a few straight lines.
- **Graph links** for multi-floor maps: an escalator is just an extra neighbor with a cost.
- **Flood fill for connected areas**: answer "unreachable" instantly instead of searching everything.
- **Reuse code across players and NPCs**: robots move with the same `stepMovement()` as players.
- **Sub-stepping** fast movers so they can't tunnel through thin walls.
- **AI level of detail**: think less often when nobody is near, with the saved-up time step.
- **Compact network encoding**: arrays of numbers instead of named objects for frequent data.
- **View cones** with a dot product (the mannequin) and **field of view** for robot sight.

## Problems hit and how they were solved

| Problem                                                                                                   | Fix                                                                                                                                             |
| --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| The path test said an escalator segment wasn't walkable                                                   | Correct: the escalator lane itself isn't on the grid (riding it is the link). The test now checks only segments whose both ends are grid cells. |
| A shot at a freshly spawned mannequin missed in the test                                                  | Robots snap to the center of a 1 m cell when placed; the test now aims at where the robot really is.                                            |
| A robot that reached the end of its path stood still while the target moved less than the repath distance | When the path runs out it walks straight at the goal (the physics slides it along walls).                                                       |
| Drones chasing someone on the other floor would have climbed into the upper floor's slab                  | Drones stay on their own floor's concourse and shoot across the atrium when they can see you.                                                   |
| In the browser test my player kept dying to robots between steps and respawning upstairs                  | Robots work. The test now turns robots off while gearing up and checks positions after every teleport.                                          |
| The Mech's slam (24 damage, 0.7/s) killed an unarmored player in 5 s: too fast for a "slow" robot         | 22 damage at 0.55/s; the charge stays the dangerous move.                                                                                       |
| Drones were hard to hit from below (a 0.5 m tall hit box)                                                 | Hit box 1.1 m wide, 0.7 m tall: roughly what you see.                                                                                           |
| The boss bar and the "Teleported" toast overlapped at the top                                             | The boss bar sits above your health bar instead.                                                                                                |
| Vacuums dropped nothing most of the time (55% × "0 or 1")                                                 | 50% chance of exactly one part.                                                                                                                 |

## Measurements

| What                                                 | Number                                                                                            |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Tests                                                | 647 passed (Phase 5: 608)                                                                         |
| New tests                                            | 26 robot game tests, 8 robot rule tests, 5 nav grid tests                                         |
| Nav grid build (seed "overclock")                    | ~60 ms, 14,111 walkable cells, 4 escalator links, 1 area                                          |
| Longest A\* search (across the mall, between floors) | ~4,300 cells looked at, a few ms                                                                  |
| Robots: 1 player, normal                             | 13 robots, 0.05 ms per tick                                                                       |
| Robots: 4 players, normal                            | 18 robots, 0.13 ms per tick                                                                       |
| Robots: 8 players, hard                              | 38 robots, 0.21 ms per tick (whole tick 0.24 ms of 33 ms)                                         |
| A\* searches                                         | 1.5-5 per second for the whole mall                                                               |
| Bandwidth, 4 fighting bots + 1 host                  | 36-42 KB/s per bot; robots ≈ 25% of it (13-16 in view)                                            |
| Bandwidth, 1 player in the browser                   | ~22 KB/s with 9 robots within 70 m                                                                |
| Browser test (swiftshader, no GPU)                   | 0 page errors; Mech, drone, mannequin and vacuums all fought back and the death screen named them |
| Evil client                                          | `/spawn`, `/robots` refused without cheats; fake kind refused                                     |

## Screenshots to take

Save them in `docs/devlog/screenshots/`. My reference images are in `docs/devlog/reference/`.

| File                          | What it shows                                                   |
| ----------------------------- | --------------------------------------------------------------- |
| `phase-6-vacuums.png`         | A vacuum group chasing you (red light rings)                    |
| `phase-6-drone-spotlight.png` | A drone over the concourse with its light cone                  |
| `phase-6-taser.png`           | A drone's blue taser bolt and the slow icon next to your health |
| `phase-6-mannequin.png`       | A mannequin close behind you after you looked back              |
| `phase-6-mech.png`            | The Mall Cop Mech with the boss bar                             |
| `phase-6-mech-windup.png`     | The Mech crouching and flashing before a charge                 |
| `phase-6-mech-drops.png`      | The Prototype/Quantum parts after the Mech falls                |
| `phase-6-death-by-robot.png`  | The death screen naming a robot                                 |
| `phase-6-f3.png`              | F3 with the robots line, FPS and server tick                    |
