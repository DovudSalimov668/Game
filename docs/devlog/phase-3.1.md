# Devlog: Phase 3.1, the night-mall look

**Date:** December 2026

## What was built

- The look of my other build of this game, rebuilt on top of Overclock Mall's generator: a darker
  blue-purple night, thicker fog, terrazzo floors and acoustic ceiling tiles.
- Fake lighting: self-lit lamp panels plus additive light pools on the floor (about 600 per mall),
  sign colors spilling onto the concourse, neon on the atrium pillars and gallery edges. Only two
  real lights remain.
- Store details: zone-colored floors, painted back-wall bands with a neon line, framed shop
  windows, gondola shelves stocked with ~18,000 instanced product boxes, counters with tills.
- Food stalls with posts, canopies and name boards; a starry skylight shaft; flickering lights.
- UI restyle: glassy panels, neon title, gradient buttons, cross crosshair, thin stamina line and
  a location pill that names the store you're in.
- 6 new tests (428 total). No server, shared or protocol changes.

## Key concepts learned

- Faking light with self-lit materials and additive decals instead of real lights.
- Patching a Three.js shader with `onBeforeCompile` (fog that fades glows instead of tinting them).
- Z-fighting and `polygonOffset`.
- Keeping decoration out of collision, and giving it its own seeded random stream.
- Instanced meshes with per-instance colors that change at run time.
- CSS backdrop blur, layered text shadows, the `~` sibling selector.

## Numbers (headless software renderer, so FPS is not meaningful)

- Draw calls in the concourse with items: 104 (Phase 3: ~92).
- Products per mall: about 18,000 (2-3 draw calls).
- Tests: 428 passed.

## Screenshots to take

Save them in `docs/devlog/screenshots/`. My reference images are in `docs/devlog/reference/`.

| File                         | What it shows                                  |
| ---------------------------- | ---------------------------------------------- |
| `phase-3.1-lobby.png`        | The restyled lobby over the darker mall        |
| `phase-3.1-concourse.png`    | Light pools, sign spill, window frames         |
| `phase-3.1-store-pc.png`     | Navy floor, stocked gondolas, back-wall neon   |
| `phase-3.1-store-arcade.png` | Purple store, the location pill with its name  |
| `phase-3.1-food-stall.png`   | A kiosk with canopy and name board             |
| `phase-3.1-gallery.png`      | Upper floor neon edges and the starry skylight |
| `phase-3.1-f3.png`           | F3 overlay with your FPS and draw calls        |

## Problems and fixes

- The first version had ~23,500 product boxes (about 280,000 triangles). Fewer, slightly wider
  gaps brought it to ~18,000 without the shelves looking empty.
- Toasts overlapped the new location pill under the timer; moved them lower.
