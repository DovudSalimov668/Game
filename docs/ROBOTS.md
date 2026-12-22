# Robots (Phases 6 and 8)

The rogue mall robots from spec section 11: how they think, how they find their way, what they
drop, and how to tune them. Every number lives in `shared/src/data/robots.json`.

## The five robots

| Robot             | HP (normal)                 | Armor | Speed (walk / chase)  | Sees                | Attack                                                                                           | Drops                                                      |
| ----------------- | --------------------------- | ----- | --------------------- | ------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| Robo-Vacuum       | 30                          | 0     | 2.2 / 5.4 m/s         | 12 m, all around    | Nibble: 4 damage, 2 per second, 0.95 m reach                                                     | 50%: 1 part, tier 1-2                                      |
| Security Drone    | 55                          | 10    | 3.2 / 4.6 m/s (flies) | 17 m, 70° spotlight | Taser: 9 damage, 0.8/s, 15 m, slows you 35% 1.2 s                                                | 1-2 parts, tier 1-3                                        |
| Display Mannequin | 90                          | 20    | 6.5 m/s               | 32 m, all around    | Grab: 18 damage, 1/s, 1.5 m                                                                      | 1-2 parts, tier 2-3                                        |
| Mall Cop Mech     | 650                         | 60    | 1.8 / 2.8 m/s         | 20 m, 200°          | Slam: 22 damage to everyone in front, 0.55/s; Charge: 34 damage + knockback                      | 3 parts, Prototype (80%) or Quantum (20%)                  |
| The Janitor Unit  | 1100, +200 per extra player | 45    | 1.7 / 3.4 m/s         | 26 m, all around    | Mop sweep: 24 damage in front, 0.6/s; soap puddles: 7 damage/s and 45% slower; charge: 34 damage | 4 parts, Prototype (65%) or Quantum (35%), and the keycard |

Armor works like the players' (Phase 5): damage × 100 / (armor + 100). The Mech's 60 armor takes
37.5% off every hit.

What makes each one different:

- **Robo-vacuums** live in groups of 3-4 inside a store. They hear well: a gunshot 32 m away brings
  the whole group. When one of them sees you or gets hit, every vacuum of its group comes for you.
- **Security drones** patrol a loop of the concourse on one floor, at 3.3 m. They look where their
  spotlight points (70° in front). When one sees you it **sounds the alarm**: every robot within
  26 m comes to the spot. Then it hovers about 7 m away and tases you. Tasers miss more from far
  away and against someone running. Drones stay on the concourse (store doorways have a sign band
  at 3.2 m they'd fly into), but they shoot into a store if they can see you.
- **Display mannequins** stand still in stores. While **any player** has one on screen (inside a
  50° cone of their view, with a clear line to its head or feet), it can't move at all. When nobody
  looks, it runs at 6.5 m/s. Every time someone looks back, it stands in a different pose.
- **The Mall Cop Mech** guards the warehouse in the basement (since Phase 8; before, it had a store on
  the ground floor). It only cares about intruders within 24 m of its post. Close up it slams everyone in front of it. From 5-16 m it **winds up**
  (0.9 s: it crouches, its light bar flashes white and red, an engine revs) and then **charges** in
  a straight line at 12 m/s for 1.3 s. The direction is locked when the charge starts, so you can
  step aside. If it runs into a wall it's stunned for 1.5 s: that's your chance. With nobody around
  for 10 s it repairs itself (5% per second).

- **The Janitor Unit** guards its room in the basement, next to the hidden Server Room. See below.

## The Janitor

| Phase       | Health    | Speed | Attack rate | Charges | Soap puddles per throw | Calls     |
| ----------- | --------- | ----- | ----------- | ------- | ---------------------- | --------- |
| Night Shift | 100-60%   | ×1    | ×1          | no      | 1                      |           |
| Wet Floor   | 60-30%    | ×1.15 | ×1.25       | yes     | 2                      | 3 vacuums |
| Deep Clean  | below 30% | ×1.35 | ×1.6        | yes     | 4                      | 4 vacuums |

Each phase is one row in `robots.json`. The code only reads the row for the current health.

- **Soap** flies for 0.9 s, up to 17 m, every 5 s. A ring on the floor shows where it will land. The
  puddle (2.4 m) stays for 9 s, slows you and hurts a little.
- **The charge** winds up for 1 s and runs into walls like the Mech's. A crash stuns it for 2 s.
- **Called vacuums** don't respawn and don't belong to a store group.
- **The keycard** drops only while the Server Room is locked. The Janitor comes back after 4 minutes,
  so a lost card isn't the end.

## The state machine

Every robot runs the same small state machine on the server (`server/src/systems/robots.ts`):

```text
idle ──(timer)──► patrol ──(arrived)──► idle
  │
  │ hears a noise / the drone alarm
  ▼
alert: walk to the noise, look around 3 s ──► return (walk home) ──► idle
  │
  │ sees you (after a short reaction time)
  ▼
chase ◄──► attack            (in reach: bite / tase / grab / slam)
  │   lost you for 4 s → alert at the spot it last saw you
  │   too far from home (leash) → return
  ▼
return

anything ──(EMP)──► stunned ──(time up)──► chase or return
Mech: chase ──► windup ──► charge ──► chase (or stunned after a crash)
```

Why a state machine: each state answers one question ("what am I doing right now?") with a few
lines of code, and the transitions are easy to read and test. A robot never needs to remember more
than its state, its target, the last place it saw that target and its path.

**Noise.** Shots (32 m), punches (12 m), explosions (40 m), a running fusion (24 m) and sprinting footsteps (9 m) are
"noise". Robots within that distance × their hearing (vacuums 100%, mannequins 60%, Mech 50%,
drones 40%) come to look. Walking quietly is a real tactic now.

**Reaction time.** When a robot first sees you it waits 0.35 s (difficulty changes this) before it
reacts. Without it, robots feel like aimbots. Shooting a robot skips the wait: it turns on you at
once.

**Leash.** Each robot gives up when the chase takes it too far from home (vacuums 40 m, mannequins
50 m, drones 60 m, Mech 24 m, Janitor 26 m). That stops you from dragging the whole mall's robots behind you, and
it keeps the bosses in their rooms.

Since Phase 8 a robot also ignores a target it couldn't follow that far. Without this rule it would
chase, give up, see the same player again and start over, with a new path search each time.

## Finding the way: the nav grid and A\*

Code: `shared/src/nav/navGrid.ts`. Tests: `navGrid.test.ts` (a tiny 20 × 10 m test mall with a
wall) and `server/src/Game.robots.test.ts` (the real mall).

1. **The grid.** A 1 m grid over each floor: 140 × 70 cells × 5 levels = 49,000 cells. A cell is
   walkable when there's a floor under its center and nothing solid within 0.45 m of it at body
   height. It's built from the same collision boxes players bump into, so the map can't disagree
   with the walls. Building it takes about 160 ms; the server keeps one per mall seed.
2. **Escalator and stair links.** Each escalator joins the cell at its bottom to the cell at its top;
   a stairwell does the same with a few points in between. The mall has 24 links. Elevators have none,
   so robots don't use them. For A\*, a link is just one more neighbor with a cost (the escalator's length). When a
   robot uses one, it walks to the bottom of the lane, straight up the middle, and steps off.
3. **A\*.** Start at the robot's cell. Always expand the cell with the lowest _cost so far +
   straight-line guess to the goal_. The guess is the "octile distance" (the exact cost on an empty
   8-direction grid), which never overestimates, so the first time A\* reaches the goal it has the
   shortest path. Diagonal steps are only allowed when both side cells are free, so robots don't cut
   the corner of a shelf. A binary heap keeps "the lowest cell" fast to find, and the search arrays
   are reused, so a search makes no garbage.
4. **Smoothing.** The cell path zig-zags (cell by cell). From each corner the robot skips ahead to
   the farthest cell it can still reach in a straight walkable line ("string pulling"). A trip
   across the mall becomes 5-10 straight lines instead of 150 steps.
5. **Shortcuts.** Most of the time a robot can see its goal in a straight walkable line (the
   concourse is wide open). Then it doesn't search at all. A\* only runs when something is in the
   way, at most once every 0.6 s per robot. All robots share a budget of 4,000 cells per server tick,
   and a robot that found no way waits 4 s before it asks again.
6. **Connected areas.** After building, a flood fill labels which cells can reach which. If the goal
   is in another area (say, someone standing on top of a shelf), `findPath` says no instantly
   instead of searching the whole mall.

Why a grid and not a navmesh: big engines use navmeshes (walkable polygons) because they're better
for huge open worlds. Our mall is small enough that a grid is fast (a full cross-mall search takes
about a millisecond), and a grid is much easier to build, debug and test. `toAscii()` even prints a
floor as text:

```text
........#........##.......#........#....   '.' walkable
.##.###################.#####.#########.   '#' shelves, walls, kiosks
......................##.......E........   'E' an escalator link
```

Ground robots move with the **players' own movement code** (`stepMovement`): same walls, same
ramps, same step height. Fast robots are moved in small sub-steps (at most 20 cm each), so a
charging Mech can't tunnel through a shop window. Drones fly: no gravity, they glide toward the
next point at their flying height and stop before walls.

**Stuck?** If a robot hasn't moved 35 cm in 1.5 s while trying to walk, it searches a new path.
After three tries it gives up on what it was doing. A robot that can't get home for 30 s is moved
home, but only when no player is within 40 m to see it.

## Cheap AI (spec: "update far enemies less often")

| Distance to the nearest player | Thinks                                         |
| ------------------------------ | ---------------------------------------------- |
| under 35 m                     | every tick (30/s)                              |
| 35-70 m                        | every 3rd tick, with the time step it saved up |
| over 70 m                      | every 10th tick                                |

Looking around (the line-of-sight raycasts) happens 10 times a second. Measured on the server
(whole server tick, Phase 8): 0.21 ms with 1 player and 25 robots, 0.48 ms with 8 players on Hard and
53 robots. The tick budget is 33 ms.

## How many robots

For N players (1-8): each kind = `base + perPlayer × N`, times the difficulty's density, at least
1 of each, at most 60 in total. The numbers grew with the mall in Phase 8.

| Players | Vacuum groups | Drones | Mannequins | Mech | Janitor |
| ------- | ------------- | ------ | ---------- | ---- | ------- |
| 1       | 4             | 4      | 5          | 1    | 1       |
| 4       | 5             | 5      | 7          | 1    | 1       |
| 8       | 7             | 7      | 9          | 1    | 1       |

The server checks every 5 s, so players joining mid-match bring more robots. Destroyed robots come
back after a while (vacuum groups 45 s after the last one falls, drones and mannequins 60 s, the
Mech 180 s, the Janitor 240 s), never within 25 m of a player.

Difficulty (picked by the host in the lobby):

| Difficulty | HP    | Damage | How many | Speed | Reaction time |
| ---------- | ----- | ------ | -------- | ----- | ------------- |
| Easy       | ×0.75 | ×0.6   | ×0.7     | ×0.9  | ×1.4 (slower) |
| Normal     | ×1    | ×1     | ×1       | ×1    | ×1            |
| Hard       | ×1.35 | ×1.35  | ×1.3     | ×1.1  | ×0.7 (faster) |

## Fighting robots

- Robots are targets for everything that hurts players: hitscan, pellets, projectiles, explosions,
  melee, the chain jump of Static-Charged, your Mini Turret and the Spare Arm.
- On-hit effects work on them: slow (taser whip), burn (flamethrower), EMP (stuns them). An **EMP
  grenade** shuts every robot in its radius down for its duration. **Memory leak puddles** slow and
  hurt ground robots.
- Robots never hurt each other, and they ignore players with spawn protection.
- When a robot knocks you out, the killfeed and death screen name it: "Security Drone [Taser]
  Dovud". When you destroy a boss, everyone sees it in the killfeed.
- Destroyed robots give Mall Mayhem points (the `score` in robots.json): vacuum 10, drone 40,
  mannequin 60, Mech 120, Janitor 150.

## Tuning

Everything is in `shared/src/data/robots.json`. A few examples:

- Mech too strong? Lower `kinds.mech.attack.damage` or `charge.damage`, or raise `charge.cooldown`.
- Drones too accurate? Lower `kinds.drone.attack.accuracy` (0.8 = 80% at point-blank range, standing
  still).
- Too many robots? Lower `population.*.perPlayer` or `difficulty.*.density`.
- Robots notice you too fast? Raise `ai.reactionSeconds`.

`npm run check` validates the file (`validateRobotData()` in `robots.test.ts`).

## Test cheats

Dev mode, or `$env:OVERCLOCK_CHEATS = "1"`:

| Command                                                  | Does                                                       |
| -------------------------------------------------------- | ---------------------------------------------------------- |
| `/spawn vacuum`, `drone`, `mannequin`, `mech`, `janitor` | Puts that robot 4 m in front of you                        |
| `/tp janitor`, `/tp mech`                                | To the boss's room                                         |
| `/robots off`                                            | Removes every robot and stops new ones (to test PvP alone) |
| `/robots on`                                             | Robots come back within 5 s                                |
| `/robots clear`                                          | Removes every robot; new ones arrive in 5 s                |
