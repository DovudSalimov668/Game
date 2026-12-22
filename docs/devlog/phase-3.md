# Devlog: Phase 3, loot and inventory

**Date:** December 2026

## What was built

- Data files for every item in the spec: 57 parts with fictional brands, all 13 foods and drinks,
  the 5 rarity tiers and a loot table for each store type plus the food stalls. The server checks
  the files when it starts.
- Loot spots generated with the mall (shelf boards, counters, kiosks). The server fills about 55%
  of them, refills taken spots after a rarity-based timer and removes dropped items after 3 minutes.
- Pickups, drops and eating checked by the server: reach, line of sight, the 30 kg limit, who was
  first, and whether you own the item. The client only ever sends ids.
- Food effects: instant heals, heal over time, max HP, speed, stamina regen, damage resistance,
  energy, cleanse and a revive charge. Eating takes time, slows you, and damage interrupts it.
- Procedural 3D models for all 70 items, drawn with one instanced mesh per item type, with rarity
  light beams and glow rings. Icons rendered from the same models.
- The backpack screen (sort, tooltips, drag & drop, weight bar), a 5-slot hotbar, HP and energy
  bars, buff icons with timers, eating progress and a pickup feed in rarity colors.
- Host test cheats `/give`, `/hurt`, `/tp`, off unless you ask for them.
- 422 automated tests (156 new), including every loot spot being reachable in 30 different malls.

## Key concepts learned

- Data-driven design: adding an item is a JSON edit, not a code change.
- Definitions vs instances; weighted random choice; rolling rarity before the item.
- Server authority for items: ids on the wire, every rule checked server-side, first message wins.
- Line-of-sight checks with ray casting.
- Separate random streams so new features don't change old seeded content.
- Instanced rendering, additive blending, render targets and reading pixels back.
- Timers as absolute server times plus clock sync.
- Keeping prediction exact when gameplay changes movement (buffs inside the predicted state).
- HTML5 drag and drop; why UI state like the hotbar can stay on the client.

## Problems hit and how they were solved

- **The same seed would have given a different mall.** Picking loot spots with the mall's RNG
  shifted every later random number. Loot spots now use their own RNG stream.
- **Items looked like they were floating** in front of plain shelf boxes. Added shelf boards (drawn
  only, no collision) under every item level.
- **E sometimes did nothing at the edge of reach.** The browser's prediction can be a few
  centimetres ahead of the server's copy of you. The server now allows 35 cm of slack.
- **A short freeze on the first pickup of each item type:** reading the icon pixels back from the
  GPU stalls it. Icons are now drawn two per frame while you're in the lobby.
- **The test machine renders without a GPU** (about 4 frames per second), so the browser tests
  waited for conditions instead of fixed times, and checked results through a read-only `?debug`
  hook.
- **Snapshot counter showed 172/s once:** when the page froze for seconds, the per-second counter
  ran late and counted several seconds at once. Not a server problem; with normal FPS it reads 20/s.

## Measurements (automated test, one machine)

- Items in the mall: about 250-275 at the start (55% of ~460 spots).
- Item draw calls: about 60 (one per item type present, plus beams and rings).
- 7 players (host + 6 bots): server tick 0.4-0.6 ms, 20 snapshots/s, about 25 KB/s per player
  (Phase 2: about 20 KB/s; the difference is your own HP, energy and buffs in each snapshot).

Add your own: FPS in a store full of items, and FPS in the atrium, from F3.

## Screenshots to take for the portfolio

Save to `docs/devlog/screenshots/`:

- `phase-3-shelf.png`: a store shelf with items of several rarities and their beams.
- `phase-3-pickup-prompt.png`: the `[E] Pick up …` box under the crosshair.
- `phase-3-backpack.png`: the backpack open with a tooltip showing a part's stats.
- `phase-3-eating.png`: the progress bar while drinking chocolate milk, with HP rising.
- `phase-3-buffs.png`: two or three buff icons with timers (kompot, protein bar, plov).
- `phase-3-two-players.png`: the second player eating, seen in third person.
- `phase-3-evil-client.png`: the evil client's item lines.

References are in `docs/devlog/reference/phase-3-*.png`.
