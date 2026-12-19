# Phase 1: Movement and the first mall

**Goal:** walk around a real (if empty) mall in first person. That needs a movement and
collision system shared by client and server, a seeded generator that builds the same mall
from the same number, a renderer that draws it fast on a laptop, and an F3 overlay to see
what's going on.

## What was built

- **Shared movement** (`shared/src/logic/movement.ts`): walk 4.6 m/s, sprint 7.2 m/s with
  stamina (drains in ~4.5 s, locks until it refills to 30), jump (~0.96 m), hold-C crouch
  (can't stand up under a low ceiling), automatic step-up onto ledges up to 45 cm, ramps
  for escalators, ground snapping when walking down. One pure function, ready for the
  server in Phase 2.
- **Shared collision** (`shared/src/logic/collision.ts`): boxes, ramps, and a 4 m spatial
  grid so each step only tests nearby boxes.
- **Seeded mall generator** (`shared/src/mallgen/`): 2 floors (140 × 54 m) with a central
  atrium open to a skylight; roughly 30–40 stores (depends on the seed) in 8 zones with fictional brands (ByteForge PC,
  Pixel Palace, Frostbyte Appliances...); some stores closed behind shutters; fixtures per
  zone (shelves, display tables, fridges and washers, workbenches, arcade cabinets); 4
  escalators; fountain, benches, planters, kiosks, directory boards, exit doors; corridor
  and store lights (some flicker); 12 spawn points.
- **Renderer** (`client/src/render/`): the whole mall in about **100 draw calls / 120k
  triangles**, using batching by material and floor, instanced products and faked
  lighting. It has neon signs with glow, light pools on the floor, a night sky through the
  skylight, fog, and floor culling.
- **First-person controller:** Pointer Lock with raw mouse input where supported,
  physical-key bindings (WASD works on any keyboard layout), smoothed eye height for crouch
  and steps, light head bob, wider FOV while sprinting.
- **UI:** a "Click to play" screen with controls, seed and connection status; HUD with
  crosshair, stamina bar and a location label ("Floor 1 · Pixel Palace"); **F3 overlay**
  showing FPS (average and worst frame), draw calls, triangles, position, velocity, floor,
  store, seed, network status, ping, players online and GPU name.
- **`?seed=` in the URL** picks the mall; the same seed builds the same mall on every
  laptop.
- **Protocol v2:** the Phase 0 demo cube is gone; old tabs get a "refresh" message.
- **202 tests** (up from 86). The new ones cover collision, movement physics, rectangle
  cutting, generator invariants on 7 seeds, key mapping and seed parsing. The cube tests
  were rewritten as rate-limit and flood tests using pings.

## Key concepts learned

- **Pure functions make netcode possible.** `stepMovement(state, input, dt, world)` has no
  hidden inputs, so client and server get the same answer from the same input. Prediction
  and reconciliation in Phase 2 build on exactly this.
- **Axis-separated, clipped collision.** Move Y, then X, then Z, and clip each to the first
  obstacle. You get wall sliding for free, and no tunneling through thin walls even at
  500 m/s (there's a test for that).
- **Frame-rate independence.** Substeps of at most 1/60 s plus exponential smoothing
  (`e^(−k·dt)`) make 30 FPS and 144 FPS behave the same. The naive `v += (target − v)·k·dt`
  would accelerate differently at different frame rates.
- **Draw calls are the budget, not triangles.** Merging thousands of boxes into ~100 meshes
  (vertex colors instead of one material per color) and instancing the products is what
  keeps the frame rate up on integrated laptop graphics.
- **Faking light.** Unlit bright panels plus additive glow decals look like lighting and
  cost almost nothing. Real point lights would multiply the per-pixel cost.
- **World-space UVs.** Texture coordinates computed from vertex positions keep floor tiles
  1 m wide on every surface, with no per-object UV work.
- **Determinism discipline.** All layout randomness comes from one seeded RNG consumed in a
  fixed order. Decoration uses a _separate_ stream, so adding a product never moves a wall.
- **Pointer Lock rules.** Browsers only grant it from a click, and Esc always releases it.
  That's a security rule (a page must never trap your mouse), and it's why the start
  screen exists.

## Problems hit (and fixes)

1. **My stamina test was wrong, not the code.** The test held Shift for 2 s after
   exhaustion and expected ≥30 stamina, but once stamina reaches 30, sprinting (still
   held) legitimately resumes and drains it again. Rewrote the test to check the actual
   rules: no sprint while exhausted, then unlocked at the recover level.
2. **Rate-limit test off by one:** expected ≥120 answered pings, got 119, because the
   `hello` packet had already used one token from the same bucket. A correct result and a
   wrong expectation.
3. **Additive glow + fog.** Normal fog blends a color _toward_ the fog color, and additive
   blending then _adds_ that, so distant light pools would have turned into bright
   fog-colored squares. Patched the glow shader to fade to black instead
   (`fadeAdditiveWithFog`).
4. **Black ceilings.** Ceilings face down, and the hemisphere light's "ground" color was
   nearly black, so every ceiling rendered as a void. Brightening the ground color fixed
   it.
5. **A floating stripe on every wall.** The wall texture had a skirting band and repeats
   every 4 m, but floors are 6 m apart, so the band floated at a different height on each
   floor. Removed the band.
6. **Display tables glowed like brake lights.** A "thin neon strip" was accidentally the full
   height of the table side. Caught in a screenshot and turned into a real thin line.
7. **Overlapping coplanar faces flicker** (z-fighting): the fountain basin's two crossing
   boxes shared a top face. Split one into two non-overlapping pieces.
8. **Headless-browser illusions while testing:** speed looked ~2× too fast between samples
   (each sample waited for a slow, CPU-rendered frame; measured with the page's own clock
   it was 4.62 m/s, spec 4.6), and Esc didn't release Pointer Lock (headless has no browser
   UI to do it). Neither is a game bug. Also: the container renders on the CPU at 2–4 FPS,
   so performance must be judged on a real laptop with the F3 overlay.
9. **`instanceof THREE.Texture` gives `Texture<any, any>`**, which the strict lint rule
   `no-unsafe-argument` rejects. Typed the dispose set by what's needed
   (`{ dispose(): void }`).

## What to screenshot for the portfolio

Save to `docs/devlog/screenshots/`:

- `phase-1-atrium.png`: the first view after "Click to play" (fountain, escalators,
  skylight, neon signs).
- `phase-1-f3.png`: the F3 overlay on your own laptop. FPS and draw calls are the
  interesting numbers.
- `phase-1-escalator.png`: halfway up an escalator.
- `phase-1-gallery.png`: on floor 1, looking down into the atrium over the glass railing.
- `phase-1-store-pc.png` and `phase-1-store-arcade.png`: inside two different zones.
- `phase-1-seeds.png`: two tabs side by side with different `?seed=` values showing
  different store layouts.
- `phase-1-tests.png`: `npm run check` finishing with 202 tests passing.
