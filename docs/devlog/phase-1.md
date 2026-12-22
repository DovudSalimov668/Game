# Devlog: Phase 1, single-player movement in a basic mall

**Date:** December 2026

## What was built

- A first-person controller with Pointer Lock: walk, sprint with stamina, jump, crouch.
- Movement and collision in the **shared** package, so the server can run the same code in Phase 2:
  cylinder-vs-box collision with wall sliding, step-up onto low objects, and walkable ramps.
- A broadphase grid so collision checks only look at nearby boxes.
- A **seeded mall generator**: 2 floors, a central atrium with a skylight and fountain, 36 stores
  with fictional neon-sign names, glass shop fronts, shelves, counters, 4 escalators, glass railings,
  benches, planters and kiosks, plus safe spawn points.
- Rendering tuned for weak laptops: merged geometry and a sign texture atlas (about 30 draw calls for
  the whole mall), self-lit neon, 4 real lights, fog.
- The F3 debug overlay (FPS, frame time, draw calls, triangles, position, floor, seed, ping).
- The server now tells every client the mall seed, so all players build the same mall.
- 227 automated tests, including walking up every escalator and trying to jump over the railings
  in 30 different generated malls.

## Key concepts learned

- Deterministic shared simulation (the basis of client-side prediction).
- Fixed timestep + render interpolation ("Fix Your Timestep").
- AABB/cylinder collision: push-out, wall sliding, step height, ground snapping on ramps.
- Spatial partitioning (uniform grid broadphase).
- Seeded procedural generation and why `Math.sin` can break cross-browser determinism.
- Draw calls, static batching, texture atlases, world-space UVs.
- Pointer Lock API, `event.code` vs `event.key`.
- "Player clip": invisible collision added for gameplay reasons.

## Problems hit and how they were solved

- **Stores 11 m wide:** the partition code could leave a leftover too small to split. Fixed by
  letting the last store be a bit wider; a test now checks every store is 12–23 m.
- **Jumping over the atrium railing from a bench:** found by the fuzz test over 30 seeds. Added an
  invisible wall above the railing.
- **Standing on a planter's rim:** the plant box was smaller than its pot, leaving a ledge. Made them
  the same size.
- **99 draw calls on the first build:** each mesh with two material groups and each escalator part
  was its own draw call. Using one material where top and sides match and merging all escalator
  parts brought it to about 30.
- **Invisible wall under the escalators:** the collision panels were hidden. Added visible triangular
  side skirts and a visible back panel.
- **Testing mouse look in headless Chrome:** the locked mouse gets re-centred, so movement cancels
  out. The automated browser test sends synthetic mouse-move events instead.

## Screenshots to take for the portfolio

Save them to `docs/devlog/screenshots/`:

- `phase-1-concourse.png`: ground floor view along the concourse with neon store signs.
- `phase-1-escalator.png`: standing at the bottom of an escalator looking up.
- `phase-1-upper-floor.png`: view from the upper floor over the railing into the atrium.
- `phase-1-inside-store.png`: inside a store between the shelves.
- `phase-1-f3.png`: the F3 overlay showing FPS and draw calls **on your own laptop**.
- `phase-1-two-seeds.png`: two screenshots (default seed vs `dushanbe`) side by side.
- `phase-1-tests.png`: `npm test` output with 227 passing.

Reference pictures of what it should look like are in `docs/devlog/reference/`.
