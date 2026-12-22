# Devlog: Phase 2, multiplayer core

**Date:** December 2026

## What was built

- A lobby: name and color, Ready, a players list with host/ready/bot tags. The host picks the mall
  seed (with a live 3D preview behind the panel), match length and robot difficulty, then starts.
- Server-authoritative movement: the server runs the shared movement code at 30 Hz from numbered
  inputs, with a per-player time budget, and sends 20 Hz snapshots filtered by distance.
- Client-side prediction with reconciliation and smoothed corrections; 100 ms interpolation of
  other players; server clock sync from pings.
- Placeholder toy characters with a walk cycle, sprite name tags with health bars that hide behind
  walls, and a first/third-person camera that doesn't clip through walls.
- Chat with host slash commands (`/end`, `/kick`), late joining, host hand-over.
- `npm run bots -- N` load-test bots; `docs/NETCODE.md`; zod validation for every message.
- 266 automated tests, including integration tests with real sockets and a speed-hack test.

## Key concepts learned

- Server authority vs client trust; inputs instead of results.
- Client-side prediction, server reconciliation (ack + replay), correction smoothing.
- Entity interpolation and the latency/smoothness trade-off.
- Fixed simulation step vs network tick rate vs snapshot rate.
- Clock synchronization with round-trip times (Cristian's algorithm).
- Rate limiting vs time budgets (why both are needed against speed hacks).
- Interest management.
- Schema validation with zod.
- Sprites vs DOM labels for name tags.

## Problems hit and how they were solved

- **Name tags were tiny:** with `sizeAttenuation: false`, a Sprite's scale is a fraction of the
  screen, not metres. Scaled up about 5x.
- **A click on Ready right after the page loaded was ignored** because it reached the server before
  the hello. The lobby redraws from the server's state, so the button shows the truth; clicking again
  works.
- **The first security script run "passed" for the wrong reason:** the 1000-input message was over
  the 16 KB limit, so the server closed the connection and every later test silently failed. The
  script now sends the oversized message last and reports the disconnect.
- **Testing mouse look headless:** same synthetic-event trick as Phase 1.

## Measurements (from the automated test, 8 players on one machine)

- Snapshots: 20/s per player, ~20 KB/s per player, ~160 KB/s total from the host.
- Server tick: 0.3–0.7 ms of the 33 ms budget.
- Prediction error: 0.0 cm (client and server compute identical movement).

Add your own numbers from Test 6 (FPS with 4 and 8 players on your laptop).

## Screenshots to take for the portfolio

Save to `docs/devlog/screenshots/`:

- `phase-2-lobby.png`: the lobby with several players and the host settings.
- `phase-2-two-windows.png`: two windows side by side, each seeing the other's character and name tag.
- `phase-2-third-person.png`: your character in third person.
- `phase-2-bots.png`: a crowd of bots in the atrium + the bot terminal output.
- `phase-2-f3-netcode.png`: F3 with the snapshot, prediction and server tick lines.
- `phase-2-evil-client.png`: the evil client's output.

References are in `docs/devlog/reference/phase-2-*.png`.
