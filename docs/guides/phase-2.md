# Phase 2 guide: multiplayer core

Plan, reasoning, commands and manual tests. Read `docs/NETCODE.md` alongside this: it has the
diagrams for prediction, reconciliation and interpolation.

---

## 1. The plan

### Files created or changed

| Path                                   | Why                                                                                                     |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `shared/src/types/messages.ts`         | The full Phase 2 protocol: lobby, inputs, snapshots, chat, admin. Protocol version is now 3.            |
| `shared/src/constants.ts`              | Rate limits, input/queue limits, interest radius, interpolation delay, colors, match options.           |
| `shared/src/physics/raycast.ts`        | Ray vs boxes: third-person camera now; line of sight and hitscan later.                                 |
| `shared/src/logic/names.ts`            | Added `sanitizeChat` and `isValidSeed`.                                                                 |
| `server/src/Room.ts`                   | Replaces Phase 0's `hello.ts`: lobby, host, ready/start, late join, chat, admin, 30 Hz loop, snapshots. |
| `server/src/Game.ts`                   | The authoritative match simulation (no sockets, unit-tested).                                           |
| `server/src/validation.ts`             | Now zod schemas for every message.                                                                      |
| `server/src/admin.ts`                  | Host-only commands.                                                                                     |
| `server/src/bots/runBots.ts`           | `npm run bots -- N`.                                                                                    |
| `client/src/net/*`                     | NetClient (Socket.IO), prediction, interpolation, clock sync.                                           |
| `client/src/render/characterModel.ts`  | Placeholder toy character with walk animation.                                                          |
| `client/src/render/nameTag.ts`         | Name + health bar above heads.                                                                          |
| `client/src/player/cameraRig.ts`       | First/third person (V) with wall check.                                                                 |
| `client/src/ui/lobby.ts`, `ui/chat.ts` | Lobby screen and chat.                                                                                  |
| `tools/evil-client.mjs`                | Updated cheater simulator for the new protocol.                                                         |
| `docs/NETCODE.md`                      | Protocol, rates, prediction, interpolation, bandwidth, lag compensation.                                |

### Libraries

| Library          | Why                                                                                                                  | Alternatives                                                   |
| ---------------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| **zod** (new)    | Schemas for 10 message types instead of 10 hand-written validators. One schema both checks and gives a typed result. | valibot (smaller), ajv (JSON Schema, faster but wordier).      |
| Socket.IO (kept) | Still plenty fast: measured ~20 KB/s per player with 8 players.                                                      | Raw `ws` + binary encoding, if Phase 9 numbers say we need it. |

---

## 2. Key concepts, explained

**Server authority.** Your browser only sends "keys held + look direction", numbered (`seq`). The
server runs the same movement code and is the referee. That's why you can't speed-hack: try it with
the evil client (Test 8).

**Client-side prediction.** Waiting for the server before moving would add a full round trip of lag
to every key press. So your browser moves you immediately using the same shared code, and keeps the
inputs it sent as "pending".

**Reconciliation.** Each snapshot says "processed up to seq N, you're here". The browser jumps to
that state and replays its pending inputs. Same code on both sides → usually no visible change
(F3 shows "last fix 0.0 cm"). Small differences are smoothed out over ~0.1 s; big ones (> 2 m) snap.

**Interpolation.** Other players are shown 100 ms in the past and blended between two snapshots, so
they glide instead of hopping 20 times a second.

**Time budget.** The server gives each player exactly as much simulation time as really passed.
Flooding it with inputs only fills a queue that is capped at 1 second.

**Interest management.** You only receive players within 90 m. Less bandwidth, less to cheat with.

**Name tags: canvas Sprite, not CSS2DRenderer.** A Sprite is drawn inside the 3D scene, so walls
hide it automatically through the depth buffer. CSS2D labels are HTML on top of the canvas; we'd have
to raycast every frame to hide them. Sprite text is a texture, so it's redrawn only when the name or
health changes. With `sizeAttenuation: false` it keeps a readable size on screen at any distance and
fades out between 35 and 50 m.

**Third person.** A ray from your head to the over-the-shoulder spot stops the camera just before the
first wall, so the camera never ends up inside a wall.

**Host.** The player on the host laptop (connected from `localhost`) is always the host; if nobody
is, the first human to join. Bots can never host. If the host leaves, the next human becomes host.

### Spec changes (rule 7)

- **No `dt` in inputs.** The spec's input format had `dt`. Letting the client choose the time step is
  a speed hack waiting to happen, so every input is exactly 1/60 s.
- **Start needs everyone ready.** The host's Start button unlocks when every other player has pressed
  Ready (bots are always ready). If someone is AFK, the host can `/kick Name` them.
- **T (teleport) is gone.** With server authority, the client can't move itself. Debug teleports will
  come back as a host admin command if you want them.
- **Duplicate names get a number** ("Dovud 2"), so tags and chat stay unambiguous.

---

## 3. Commands

From the project folder:

```powershell
npm install
npm run check
npm run host
```

`npm install` adds **zod** this time. `npm run check` should end with **266 passed**.

In a second PowerShell window (same folder), for bots:

```powershell
npm run bots -- 4
```

Bots against the host from another laptop: `npm run bots -- 4 --url http://192.168.1.42:3000`.

---

## 4. Manual tests

### Test 1: the lobby, alone

Open `http://localhost:3000`. You see the lobby over a slowly orbiting view of the mall.

- The players list shows you with a **host** tag.
- Change your name or color: the list updates.
- Type a seed (e.g. `samarkand`) or press **Random**: after half a second the mall behind the panel
  changes. That's the preview everyone will play in.
- Press **Start match**. The lobby disappears, a timer appears at the top, and "Click to play" shows.
- Press Enter, type `/end`, Enter: you're back in the lobby.

### Test 2: two windows on one laptop

Open a second browser window at `http://localhost:3000/?name=Akbar` (the `?name=` keeps the two
apart). Put the windows side by side (`Win+Left`, `Win+Right`).

- Akbar is not the host: settings are greyed out, and there's a **Ready** button.
- The host's Start button says "Waiting for 1 player…" until Akbar presses Ready.
- Start. In both windows click to play. Walk toward each other: you see the other character with
  their name and a green health bar above the head.
- Hide behind a pillar or walk into a store: the other name tag disappears behind walls.
- Press Enter, type `salom`, Enter: it appears in both windows. Try `<b>hi</b>`: it shows as plain text.

> Only one window can capture the mouse at a time. Click into the window you want to control.

### Test 3: is the netcode working? (F3)

Press F3 during a match:

- **snapshots** about 20/s, a few KB/s.
- **prediction**: a few unconfirmed inputs (normal: they're on their way), **last fix 0.0 cm** most
  of the time.
- **others**: how many players are near you; **server tick** well under 1 ms.
  Watch the other player run around: their movement should be smooth, not jumpy.

### Test 4: third person

Press **V**. You see your own character from behind the shoulder. Walk backwards into a wall or a
corner: the camera moves closer instead of going through the wall. Press V again for first person.

### Test 5: second laptop + late join

1. Host with `npm run host` (firewall/Private network as in Phase 0).
2. Start a match on the host laptop **before** the friend opens the page.
3. On the second laptop, open the printed address: the lobby says "A match is in progress" with a
   **Join the match** button. Press it: you're spawned in, far from the other players.

### Test 6: bots and 8 players

1. With the lobby open, run `npm run bots -- 4` in a second terminal. Four `Bot-N` players appear,
   already ready.
2. Start the match. Bots wander around randomly, sprint and jump. You can watch them in third person.
3. The bot terminal prints `snapshots 20/s per bot | X KB/s per bot` every 5 seconds.
4. Stop the bots (Ctrl+C), end the match, run `npm run bots -- 7` (you + 7 = 8 players, the maximum)
   and repeat. Note your **FPS** in F3 with 8 players.

Write down for the devlog: FPS with 4 and 8 players, KB/s per bot, server tick ms.

### Test 7: host powers

- `/kick Bot-3` removes that bot (its terminal prints "disconnected").
- Akbar (not host) typing `/end` gets "Only the host can use admin commands."
- Close the host window: Akbar becomes host (the host tag moves).

### Test 8: try to cheat

With `npm run host` running, in a second terminal:

```powershell
node tools/evil-client.mjs
```

From the host laptop this connection counts as host (it comes from localhost), so it tests the
host-only paths and starts a short match to test movement cheats:

```text
admin command that does not exist              -> refused: "Unknown admin command."
settings with a path-like seed                 -> refused: "Seed: 1-32 letters, digits, - or _"
speed hack (moveZ 50) and NaN input            -> rejected: moved 0.00 m
flood 600 inputs (10 s of walking) at once     -> moved only 4.34 m in 1 s (walk speed 4.6 m/s)
spam 30 chat messages                          -> 4 delivered, 26 rate-limit warnings
send a 50 KB message                           -> server closed the connection (transport close)
```

Run it from the **second laptop** (`node tools/evil-client.mjs http://192.168.1.42:3000`, needs the
project and `npm install` there) to see the non-host refusals: start match, change settings, kick.

---

## 5. If something looks wrong

- **"Version mismatch":** an old tab from Phase 1. Press Ctrl+F5.
- **Other players jump around:** check F3 **snapshots** on that laptop. Far below 20/s means Wi-Fi
  trouble (try closer to the router, or the host on a cable).
- **Your own view jerks back now and then:** F3 **last fix** will show large numbers. Tell me the
  values and what you were doing (e.g. on an escalator).
- **`ws proxy error: read ECONNRESET` in the `npm run dev` window:** harmless. Vite prints it when a
  tab or bot disconnects while connected through its proxy.
- **Can't press Start:** someone isn't ready. The button says how many. `/kick Name` if they're AFK.

---

## 6. Commit

```powershell
git add .
git commit
```

```text
feat: phase 2 multiplayer core

- Lobby: names, colors, ready, host settings (seed with live preview,
  length, difficulty), late join, host election, /end and /kick
- Server-authoritative movement: 30 Hz tick, input queues with a
  real-time budget (no speed hacks), 20 Hz snapshots with interest
  management
- Client prediction + reconciliation with smoothed corrections,
  100 ms entity interpolation, server clock sync
- Placeholder characters with walk animation, sprite name tags with
  health bars hidden behind walls, first/third person camera (V)
- Chat with sanitizing and rate limits; zod validation for all messages
- npm run bots -- N load-test bots; NETCODE.md; 266 tests
```
