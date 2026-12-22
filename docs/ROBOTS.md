# Robots (Phase 6)

The rogue mall robots from spec section 11: how they think, how they find their way, what they
drop, and how to tune them. Every number lives in `shared/src/data/robots.json`.

## The four robots

| Robot             | HP (normal) | Armor | Speed (walk / chase)  | Sees                | Attack                                                                      | Drops                                     |
| ----------------- | ----------- | ----- | --------------------- | ------------------- | --------------------------------------------------------------------------- | ----------------------------------------- |
| Robo-Vacuum       | 30          | 0     | 2.2 / 5.4 m/s         | 12 m, all around    | Nibble: 4 damage, 2 per second, 0.95 m reach                                | 50%: 1 part, tier 1-2                     |
| Security Drone    | 55          | 10    | 3.2 / 4.6 m/s (flies) | 17 m, 70° spotlight | Taser: 9 damage, 0.8/s, 15 m, slows you 35% 1.2 s                           | 1-2 parts, tier 1-3                       |
| Display Mannequin | 90          | 20    | 6.5 m/s               | 32 m, all around    | Grab: 18 damage, 1/s, 1.5 m                                                 | 1-2 parts, tier 2-3                       |
| Mall Cop Mech     | 650         | 60    | 1.8 / 2.8 m/s         | 20 m, 200°          | Slam: 22 damage to everyone in front, 0.55/s; Charge: 34 damage + knockback | 3 parts, Prototype (80%) or Quantum (20%) |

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
- **The Mall Cop Mech** guards the biggest store on the ground floor. It only cares about intruders
  within 22 m of its post. Close up it slams everyone in front of it. From 5-16 m it **winds up**
  (0.9 s: it crouches, its light bar flashes white and red, an engine revs) and then **charges** in
  a straight line at 12 m/s for 1.3 s. The direction is locked when the charge starts, so you can
  step aside. If it runs into a wall it's stunned for 1.5 s: that's your chance. With nobody around
  for 10 s it repairs itself (5% per second).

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

**Noise.** Shots (32 m), punches (12 m), explosions (40 m) and sprinting footsteps (9 m) are
"noise". Robots within that distance × their hearing (vacuums 100%, mannequins 60%, Mech 50%,
drones 40%) come to look. Walking quietly is a real tactic now.

**Reaction time.** When a robot first sees you it waits 0.35 s (difficulty changes this) before it
reacts. Without it, robots feel like aimbots. Shooting a robot skips the wait: it turns on you at
once.

**Leash.** Each robot gives up when the chase takes it too far from home (vacuums 40 m, mannequins
50 m, drones 60 m, Mech 22 m). That stops you from dragging the whole mall's robots behind you, and
it keeps the Mech in its store.

## Finding the way: the nav grid and A\*

Code: `shared/src/nav/navGrid.ts`. Tests: `navGrid.test.ts` (a tiny 20 × 10 m test mall with a
wall) and `server/src/Game.robots.test.ts` (the real mall).

1. **The grid.** A 1 m grid over each floor: 140 × 70 cells × 2 floors = 19,600 cells. A cell is
   walkable when there's a floor under its center and nothing solid within 0.45 m of it at body
   height. It's built from the same collision boxes players bump into, so the map can't disagree
   with the walls. Building it takes about 60 ms; the server keeps one per mall seed.
2. **Escalator links.** Each escalator joins the cell at its bottom (floor 0) to the cell at its top
   (floor 1). For A\*, a link is just one more neighbor with a cost (the escalator's length). When a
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
   way, at most once every 0.6 s per robot and at most 6 searches per server tick.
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
(`Game.robots.test.ts`, and the numbers in the devlog): 13 robots for 1 player take about
0.05 ms per tick; 38 robots for 8 players on hard take about 0.2 ms. The tick budget is 33 ms.

## How many robots

For N players (1-8): each kind = `base + perPlayer × N`, times the difficulty's density, at least
1 of each, at most 40 in total.

| Players | Vacuum groups | Drones | Mannequins | Mech |
| ------- | ------------- | ------ | ---------- | ---- |
| 1       | 2             | 2      | 2          | 1    |
| 4       | 3             | 3      | 3          | 1    |
| 8       | 5             | 5      | 5          | 1    |

The server checks every 5 s, so players joining mid-match bring more robots. Destroyed robots come
back after a while (vacuum groups 45 s after the last one falls, drones and mannequins 60 s, the
Mech 180 s), never within 25 m of a player.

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
  Dovud". When you destroy the Mech, everyone sees it in the killfeed.
- Robot kills are counted per player on the server (`RobotSystem.kills`). Phase 8 turns them into
  Mall Mayhem points (the `score` in robots.json: 10 / 40 / 60 / 150).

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

| Command                                       | Does                                                       |
| --------------------------------------------- | ---------------------------------------------------------- |
| `/spawn vacuum`, `drone`, `mannequin`, `mech` | Puts that robot 4 m in front of you                        |
| `/robots off`                                 | Removes every robot and stops new ones (to test PvP alone) |
| `/robots on`                                  | Robots come back within 5 s                                |
| `/robots clear`                               | Removes every robot; new ones arrive in 5 s                |
