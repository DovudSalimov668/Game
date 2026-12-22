# Architecture

How the code is organized and why. The first part explains the foundation, then every phase adds one
section with the pieces it brought. If you only have five minutes, read "The big picture" and "Where to
find things".

## The big picture

```mermaid
flowchart LR
  subgraph HostLaptop["Host laptop"]
    direction TB
    Server["server/ (Node.js)\nExpress: serves the built client\nSocket.IO: game messages\nTHE source of truth"]
    Shared1["shared/\ntypes, constants,\npure logic"]
    Server --- Shared1
    BrowserH["Browser tab\n(host plays too)"]
  end

  subgraph FriendLaptop["Friend's laptop (same Wi-Fi)"]
    BrowserF["Browser tab\nclient/ (Three.js + HUD)"]
    Shared2["shared/ (bundled in)"]
    BrowserF --- Shared2
  end

  BrowserH -- "http://localhost:3000" --> Server
  BrowserF -- "1. GET http://192.168.x.x:3000 (page + JS)" --> Server
  BrowserF <-- "2. WebSocket /socket.io (inputs ↔ snapshots)" --> Server
```

ASCII version, if Mermaid doesn't render where you read this:

```text
 Friend's laptop                        Host laptop
┌───────────────────────┐   Wi-Fi     ┌───────────────────────────────┐
│ Browser               │  ───────▶   │ server/ (Node.js, port 3000)  │
│  client/  Three.js    │  HTTP: page │  Express  → client/dist files │
│  HUD (HTML/CSS)       │  ◀───────▶  │  Socket.IO → game messages    │
│  shared/ (bundled in) │  WebSocket  │  shared/ (bundled in)         │
└───────────────────────┘             └───────────────────────────────┘
```

## Why three packages?

| Package  | Runs in              | May use                         | Must NOT use                          |
| -------- | -------------------- | ------------------------------- | ------------------------------------- |
| `shared` | browser **and** Node | plain TypeScript only           | `window`, `document`, `fs`, `process` |
| `server` | Node                 | Node APIs, Express, Socket.IO   | DOM, Three.js                         |
| `client` | browser              | DOM, Three.js, Socket.IO client | Node APIs                             |

The rule is enforced by each package's `tsconfig.json` (`lib` and `types`): the shared package has
neither DOM nor Node types, so `document.body` in shared code is a compile error.

The reason `shared` exists at all: from Phase 1 on, the **same movement and collision code** runs on
the client (to predict your own movement instantly) and on the server (to decide what really
happened). If the two sides had separate copies, they'd drift apart and you'd see rubber-banding.
Later, fusion, damage and inventory rules live there too.

## How the packages are wired (npm workspaces)

The root `package.json` lists `shared`, `server` and `client` as **workspaces**. `npm install`
then links `@overclock/shared` into `node_modules` as a shortcut to the `shared/` folder, so
`import { createRng } from '@overclock/shared'` works in both client and server and always uses the
current source (no publishing, no copying).

`shared` has no build step: its `package.json` points straight at `src/index.ts`.

- The **client** is built by **Vite**, which compiles TypeScript (including shared) for the browser.
- The **server** runs with **tsx** in dev (TypeScript directly, restart on save) and is bundled by
  **esbuild** for production (`server/build.mjs`), which inlines shared and keeps real npm packages
  external.
- **tsc** only type-checks (`noEmit`). That split is common today: tsc is the strict checker,
  esbuild/Vite are the fast compilers.

## Dev mode vs host mode

```text
npm run dev                                   npm run host
─────────────────────────────────            ─────────────────────────────────
Browser → Vite :5173 (hot reload)            Browser → server :3000
            │ /socket.io (proxy)                         ├ static files (client/dist)
            ▼                                            └ /socket.io
          server :3000 (tsx watch)
```

In both modes the browser connects to `/socket.io` on the **same origin** the page came from. That
is why `client/src/net/NetClient.ts` calls `io()` with no URL, and why the server needs no CORS
settings (see SECURITY.md).

## The first messages

This is the handshake of Phase 0. `hello` and its answer still work like this; `pulse` was a test and is
gone. All messages of today are in [NETCODE.md](NETCODE.md).

```mermaid
sequenceDiagram
  participant A as Browser A
  participant S as Server
  participant B as Browser B
  A->>S: connect (WebSocket)
  A->>S: hello {protocolVersion, name}
  S-->>A: ack {ok, welcome: yourId, color, players}
  S->>A: presence [A]
  B->>S: hello
  S-->>B: ack {welcome}
  S->>A: presence [A, B]
  S->>B: presence [A, B]
  A->>S: pulse
  S->>A: pulse {from A, color}
  S->>B: pulse {from A, color}
  loop every 2 s
    A->>S: ping
    S-->>A: ack serverTime (A measures round trip)
  end
```

All message types are declared once in `shared/src/types/messages.ts` and passed to Socket.IO as
generics, so both sides are type-checked against the same contract.

## Phase 1: the mall, movement and rendering

### Data flow

```text
 seed ("overclock")
     │
     ▼
 shared/mallgen/generateMall(seed) ──► MallLayout (plain data: boxes, ramps, stores, signs, spawns)
     │                                     │
     │                                     ├──► shared/physics CollisionWorld  ──► stepMovement() (client now, server in Phase 2)
     │                                     │
     │                                     └──► client/render/mallBuilder      ──► Three.js meshes
```

The layout is **plain data**. The same layout feeds collision (needed by client and server) and
rendering (client only). The server will never import Three.js.

### Why the same seed gives the same mall everywhere

- Every random choice comes from the seeded RNG (`shared/src/rng.ts`) in a fixed order.
- The generator uses only `+ - * /`, `Math.floor/min/max/round`. It avoids `Math.sin`, `Math.tan`,
  `Math.atan2`: the JavaScript standard lets browsers return slightly different last digits for
  those, so Chrome and Firefox could build malls that differ by a hair. (Movement does use sin/cos
  of the look direction; Phase 2's server reconciliation absorbs such tiny differences.)
- A test (`generateMall.test.ts`) checks that generating twice gives a deep-equal result.

### Collision: cylinder vs boxes, plus ramps

| Piece                       | File                                   | Notes                                                                                                               |
| --------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Boxes (AABB) and rectangles | `shared/src/physics/geometry.ts`       | Includes `subtractRects` (floors with an atrium hole).                                                              |
| Broadphase grid             | `shared/src/physics/collisionWorld.ts` | 8 m cells, each listing the boxes that touch it. A query looks at ~10 boxes instead of ~700.                        |
| Movement step               | `shared/src/logic/movement.ts`         | Fixed 60 Hz step. Horizontal pass (push out of walls, slide), then vertical pass (land on floors/ramps, bump head). |

The player is an upright **cylinder** (circle on the floor plan + height). The spec said capsule;
in a world made only of boxes, a cylinder gives the same feel (smooth wall sliding, round corners)
with simpler math. Low obstacles up to `STEP_HEIGHT` (0.4 m) are stepped onto; anything taller
blocks you. Escalators are **ramps**: a walkable slope with invisible side panels, so you can't
walk under them.

### Fixed timestep with interpolation

```text
real time  ──┬──────┬──────┬──────┬──────┬──  (frames: 30-144 per second, uneven)
sim steps  ─┬─┬─┬─┬─┬─┬─┬─┬─┬─┬─┬─┬─┬─┬─┬──  (always exactly 60 per second)
                       ▲
         draw at prev + (current - prev) × alpha
```

The simulation always advances in 1/60 s steps, so the result doesn't depend on the frame rate
(and Phase 2 can replay the exact same steps on the server). The camera is drawn between the last
two steps, so motion stays smooth on any monitor.

### Rendering budget

| Technique                                                                     | Where                              | Effect                                                      |
| ----------------------------------------------------------------------------- | ---------------------------------- | ----------------------------------------------------------- |
| Static batching: all boxes of one material and floor merged into one geometry | `client/src/render/boxGeometry.ts` | ~1,400 boxes → ~25 draw calls                               |
| World-space UVs                                                               | same                               | A 140 m floor and a 2 m bench show tiles at the same size   |
| Sign atlas: all neon signs drawn into one canvas texture                      | `client/src/render/textures.ts`    | 36 signs → 1 draw call                                      |
| Escalators merged with `mergeGeometries`                                      | `client/src/render/mallBuilder.ts` | 4 escalators → 4 draw calls                                 |
| Self-lit materials for lamps and neon (`MeshBasicMaterial`)                   | `client/src/render/materials.ts`   | Lots of "lights" at zero lighting cost                      |
| Few real lights, no shadows                                                   | `client/src/render/sceneSetup.ts`  | Phase 9 added soft shadows as decals, and real ones on High |
| Fog + camera far plane at 120 m                                               | same                               | Far geometry fades out and isn't drawn                      |
| Meshes grouped per floor, shelf stock in 35 m pieces                          | `mallBuilder.ts`                   | Phase 8: 739,000 → 336,000 triangles in the busiest view    |

Press **F3** in the game to see draw calls and triangles live. Phase 1 had about 30 calls and 16k
triangles; the full mall of Phase 8 has 105-163 calls and 230k-336k triangles. After the
performance pass of Phase 9 it's 63-160 calls and 59k-195k triangles in the same kind of places.

## Phase 2: multiplayer

```text
 Browser (each player)                              Host laptop: server/
 ─────────────────────                              ───────────────────────────────
 ui/lobby.ts ── name, color, ready, host settings ─► Room.ts  (sockets, lobby, host,
 ui/chat.ts  ── chat, /end, /kick ────────────────►          chat, admin, 30 Hz loop)
 net/prediction.ts ── input batches (30/s) ───────►   │
                                                       ▼
 net/interpolation.ts ◄── snapshots (20/s) ──────── Game.ts  (mall, players, input
 render/characterModel.ts, render/nameTag.ts                  queues, shared movement,
 player/cameraRig.ts (V: first/third person)                  interest management)
```

| File                              | Role                                                                                                                      |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `server/src/Room.ts`              | One room per server: lobby state, host election (localhost first, else first human), every socket handler, the tick loop. |
| `server/src/Game.ts`              | One match: generated mall, players, input queues with a time budget, snapshots. No sockets: unit-tested directly.         |
| `server/src/validation.ts`        | zod schemas for every client message.                                                                                     |
| `server/src/admin.ts`             | Host-only commands (`/end`, `/kick`). The host check itself is in Room.ts.                                                |
| `server/src/bots/runBots.ts`      | `npm run bots -- N`: load-test bots speaking the real protocol.                                                           |
| `client/src/net/NetClient.ts`     | The only client file that touches Socket.IO.                                                                              |
| `client/src/net/prediction.ts`    | Client-side prediction + reconciliation.                                                                                  |
| `client/src/net/interpolation.ts` | Snapshot buffers for other players.                                                                                       |
| `client/src/net/clock.ts`         | Server clock estimate.                                                                                                    |

Full protocol and the reasoning behind every rate: `docs/NETCODE.md`.

## Phase 3: loot and inventory

```text
 shared/src/data/*.json ── parts, food, rarity, brands, loot tables (plain data)
          │
 shared/src/logic/items.ts      rollLoot(), partStats(), validateItemData()
 shared/src/logic/inventory.ts  backpack: stacks, 30 kg
 shared/src/logic/status.ts     HP, energy, buffs, eating
 shared/src/logic/pickup.ts     canReachItem(): distance + line of sight
          │                                   │
          ▼                                   ▼
 server/src/systems/loot.ts           client/src/render/worldItems.ts (instancing, beams)
 server/src/Game.ts (rules)           client/src/ui/inventory.ts, hotbar.ts, statusHud.ts
```

| File                              | Role                                                                                   |
| --------------------------------- | -------------------------------------------------------------------------------------- |
| `shared/src/logic/items.ts`       | Loads and checks the JSON data; rolls items (rarity first, then the item).             |
| `shared/src/logic/status.ts`      | Pure functions for food effects and timers, shared so tests run without a server.      |
| `server/src/systems/loot.ts`      | World items, respawn timers, dropped items; collects changes for one message per tick. |
| `server/src/Game.ts`              | Pickup/drop/use rules, eating timers, buffs written into the predicted movement state. |
| `client/src/render/itemModels.ts` | 44 procedural shapes, merged into one vertex-colored geometry per item type.           |
| `client/src/render/itemIcons.ts`  | Icons rendered from the models into a render target, read back as PNG data URLs.       |

Rules: the server is the only place that creates items; the client refers to them only by id.

## Phase 3.1: the night-mall look

`client/src/render/mallStyle.ts` turns the layout into decoration only: light pools, sign spill,
neon trims, store floors, gondola shelves with stock, counters, food stalls, window frames and
failing lights. `mallBuilder.ts` draws it. The server never loads it and it never adds collision.

| Technique                                         | Where                         | Effect                                      |
| ------------------------------------------------- | ----------------------------- | ------------------------------------------- |
| Additive light-pool decals instead of real lights | `mallStyle.ts`                | ~600 "lights", 1 draw call per floor        |
| `fadeAdditiveWithFog` shader patch                | `materials.ts`                | Glows fade in fog instead of turning bright |
| Instanced stock with per-instance colors          | `mallBuilder.ts`              | ~18,000 boxes, 1 draw call per floor        |
| Instanced flickering panels and pools             | `mallBuilder.ts`              | Colors uploaded only when a light changes   |
| Seeded `decor:<seed>` stream and seeded textures  | `mallStyle.ts`, `textures.ts` | Every player sees the same details          |

## Phase 4: fully random fusion

```text
 shared/src/data/fusionTables.json, affixes.json, jackpots.json
          │
          ▼
 shared/src/logic/fusion.ts   fuse(parts, rng) → item     (pure, seeded, unit-tested)
          │                    disassemble(), rerollAffixes(), powerScore(), riskText()
          ├──────────────────────────────────┐
          ▼                                  ▼
 server/src/Game.ts                   client/src/ui/fusionPanel.ts (slots, stars, reel)
   startFusion → channel → stepFusion   client/src/ui/collectionLog.ts (J, localStorage)
   (crypto seed, roll at the end)       client/src/render/workbenchFx.ts (sparks, beam)
```

| File                                 | Role                                                                                       |
| ------------------------------------ | ------------------------------------------------------------------------------------------ |
| `shared/src/logic/fusion.ts`         | The whole fusion algorithm, no globals: the same function runs in tests and on the server. |
| `shared/src/logic/workbench.ts`      | Distance to a workbench, shared so the [F] prompt and the server check agree.              |
| `shared/src/mallgen/generateMall.ts` | Workbenches at fixed spots (no RNG), so older seeds stay identical.                        |
| `server/src/Game.ts`                 | Channel timer, locked parts, cancel on damage or distance, jackpot events, food makers.    |
| `server/src/tools/fusionSim.ts`      | `npm run fusion-sim`: the balance report.                                                  |

Rules: only the server calls `fuse()` for real; the browser computes only the power stars and
the risk text, which depend on the inputs and never on the result.

## Phase 5: combat and equipment

```text
browser                                 server (30 Hz)                        browser(s)
───────                                 ──────────────                        ──────────
input {buttons: FIRE} ──────────────▶   stepMovement() for that step
                                        Combat.onStep(): cooldown, heat,
                                        energy, EMP? → ray / projectile
                                        Combat.tick(): projectiles, puddles,
                                        turrets, vacuums, portals, deaths,
                                        respawns
                                        drain() ─────────────────────────▶  fx (tracers, booms)
                                                                            feedback (hit marker, numbers)
                                                                            killfeed, death, gear
snapshot ◀───── you.combat, projectiles, zones, deployables
```

- `shared/src/logic/combat.ts`: pure rules (slots, armor formula, heat, light, hit boxes, melee
  arc, loot-bag picks), tested in `combat.test.ts`. `shared/src/data/combat.json`: how each item
  behaves.
- `server/src/systems/combat.ts`: the `Combat` class, owned by `Game`. It reaches back into the
  game only through the small `CombatHost` interface (players, clock, loot, spawn picker), which
  keeps it testable and keeps `Game.ts` readable.
- Client: `render/characterModel.ts` (visible gear, swing, knocked-down pose, protection shimmer,
  jet flame), `render/combatFx.ts` (tracers, explosions, projectiles, puddles, gadgets),
  `render/viewModel.ts` (first-person weapon), `ui/combatHud.ts` (weapons, heat, gadgets, hit
  markers, damage numbers, killfeed, death screen), `ui/inventory.ts` (equipment slots).
- Movement got two new state fields, `thrust` and `hovering`, so hover packs are predicted by the
  same shared code on both sides.

Details: [COMBAT.md](COMBAT.md).

## Phase 6: robots and AI

```text
server tick (30 Hz)
  players' inputs → Combat (shots can hit robots)
  Combat.tick()
  RobotSystem.tick()
    population check every 5 s (players × difficulty), respawn queue
    per robot: LOD (near every tick, mid every 3rd, far every 10th)
      senses (10/s): sight + FOV + raycast; mannequin "watched" check
      state machine → goal → NavGrid (straight line, or A* path) → stepMovement()
      attacks → Combat.robotHitPlayer() → same damage path as players
  snapshot: robots within 70 m as [id, kind, x, y, z, yaw, hp, maxHp, state, pose]
```

- `shared/src/nav/navGrid.ts`: the walkable grid (1 m cells per floor, built from the collision
  boxes), escalator links, A\* with a binary heap, smoothing, connected areas. Shared, so a client
  debug view or tools can use it too; only the server runs it in the game.
- `shared/src/logic/robots.ts` + `data/robots.json`: robot numbers and small pure rules (population,
  hit boxes, view cones).
- `server/src/systems/robots.ts`: `RobotSystem`, owned by `Game` like `Combat`. It talks to the game
  through `RobotHost` (players, clock, world, nav, loot) and to combat through `RobotCombat`
  (hurt a player, line of sight, effects, killfeed). `Combat` sees robots through `CombatHost.robots`.
  Two small interfaces instead of the systems reaching into each other's internals.
- Client: `render/robotModels.ts` (models), `render/robots.ts` (`RobotsView`: interpolation,
  animation, health bars, boss info), effects and sounds in `combatFx.ts` and `sfx.ts`, the boss
  bar in `ui/combatHud.ts`.

Details: [ROBOTS.md](ROBOTS.md).

## Phase 7: character customization

```text
localStorage ─ repairAppearance() ─► profile ─ hello / customizeUpdate ─► Room: appearanceSchema
      ▲                                 │                                      │
      └── CustomizerScreen ◄────────────┘                     lobbyState (all players' looks)
              │ onChange                                                       ▼
              ▼                                               CharacterModel per remote player
      CharacterPreview (lobby)                                  characterGeometry: shapes
                                                                characterFace: face textures
                                                                characterPose: joint angles
                                                                gearFit: weapons and armor
```

- `shared/src/logic/appearance.ts` is the only list of styles. The customizer's buttons, the server's
  zod schema, random characters and the tests all read it. To add a hairstyle, add its id there and
  its shape in `characterGeometry.ts`.
- Appearances travel in the lobby state because they rarely change. Snapshots only got one new flag
  (`fus`, working at a bench).
- `characterPose.ts` is pure math and `gearFit.ts` only builds meshes, so both are tested in Node
  without a browser.
- Item models follow two rules: weapons lie along X with the business end at +X, and armor shows its
  details on +Z. `gearFit.ts` turns them for a character that faces -Z.

## Phase 8: the full mall and Mall Mayhem

```text
 seed ─► generateMall ─► MallLayout (plus areas, elevators, stairs, sealed boxes, the secret door)
                            │
                            ├─► MallWorld (CollisionWorld + elevator floors, doors, secret door)
                            │      world.time = server clock  ──► the same elevator everywhere
                            ├─► NavGrid (5 levels, linked by escalators and stairs)
                            └─► client: mallBuilder (still parts) + movingParts (elevators, lids)

 Combat, RobotSystem, fusion, loot ── events ─► ScoreSystem ─► scores (2/s) ─► scoreboard
                                                     └────────► matchEnd.results ─► podium
```

- The generator is split by topic: `config.ts` (sizes), `builder.ts` (the helper), `vertical.ts`
  (escalators, stairs, elevators, signs), `basement.ts`, `foodCourt.ts`. Each has its own random
  stream, so a change in one place doesn't reshuffle the others.
- `elevator.ts`: `elevatorState(elevator, time)` is a pure function. `MallWorld.queryBoxes()` adds the
  moving boxes, so movement, bullets, line of sight and robots handle them without extra code. Whoever
  uses the world sets `world.time` first: the server once per tick, the client for every predicted and
  every replayed step.
- `places.ts` answers "where is this?" (`placeAt`, `floorOf`) for the HUD, light levels, robot homes and
  loot, and `canShareView` for the server's interest filter.
- `interact.ts` holds the rules for holding E. The client uses them for the prompt, the server for the
  decision.
- `server/src/systems/score.ts`: `ScoreSystem` counts points and statistics. It keeps the rows of
  players who left, so the results show everyone.
- Floors start at -1, arrays at 0. The renderer calls an array index a **slot** (`floorSlots.ts`):
  slot 0 is the basement.
- `canvasStage.ts` draws a small 3D scene onto a normal canvas with the game's own renderer. The lobby
  character and the podium share it.

## Phase 9: polish

```text
 localStorage ─► SettingsStore ─ watch() ─┬─► sceneSetup.setQuality, mallBuilder.setQuality, BlobShadows, Particles
                    ▲                     ├─► PlayerInput.setBindings, setKeyLabels (all prompts)
              SettingsScreen              └─► Soundscape.apply (volumes, voice)

 every frame ─► Soundscape.update({me, others, robots, benches...}) ─► Mixer: effects / music / announcer ─► limiter
             └► Maps.update(...) ─► Minimap, FullMap, MarkerLayer
             └► Particles.update

 middle mouse ─► pickMarkTarget ─ mark {kind, id} ─► Game.mark: checks, real name and place ─► everyone
```

- `settings.ts` holds the presets as plain numbers (`QUALITY`). Modules get the numbers they need and
  don't know which preset is active.
- `player/bindings.ts` is the only list of actions and keys. `PlayerInput` translates codes into actions.
- `audio/soundscape.ts` is the only file that knows both the game and the sounds. `Sfx` makes single
  sounds, `LoopBank` the endless ones, `MallMusic` the music. `spatial.ts`, `footsteps.ts` and the
  composer are pure functions with tests.
- `map/floorMap.ts` turns the layout into a plan (rectangles and icons) without drawing anything, so
  it's tested in Node. `MapPainter` paints each floor once onto a hidden canvas.
- `logic/wire.ts` packs snapshots in `Room.ts` and unpacks them in `NetClient.ts`. Everything in between
  works with the readable `SnapshotPayload`.
- What gets drawn is decided in three places: `MallView.cull` (floors, shelves, stock), `itemFilter` in
  `main.ts` (loot), and Three.js itself (whatever is outside the view).

## Phase 10: the last pieces

- `mallgen/furniture.ts` adds the basement workbench and the info boards to a finished mall. It tries a
  fixed list of places and takes the first free one. Without random numbers, older seeds keep their mall.
- `render/infoBoards.ts` paints the boards with the same `MapPainter` as the map on M.
- The server checks all data files when it starts (`validateItemData`, `validateFusionData`,
  `validateCombatData`, `validateRobotData`) and names the broken entry.

## Where to find things

| I want to change...                  | Look in                                                             |
| ------------------------------------ | ------------------------------------------------------------------- |
| An item, a store name, a chance      | `shared/src/data/*.json`, see [CONTENT.md](CONTENT.md)              |
| How you move or jump                 | `shared/src/logic/movement.ts`, numbers in `constants.ts`           |
| The mall                             | `shared/src/mallgen/`, its look in `client/src/render/mallStyle.ts` |
| Fusion                               | `shared/src/logic/fusion.ts`                                        |
| Damage, heat, gadgets                | `shared/src/logic/combat.ts`, `server/src/systems/combat.ts`        |
| Robots                               | `server/src/systems/robots.ts`, [ROBOTS.md](ROBOTS.md)              |
| Points and results                   | `shared/src/logic/score.ts`, `server/src/systems/score.ts`          |
| A message between browser and server | `shared/src/types/messages.ts`, `server/src/validation.ts`          |
| Something on the screen              | `client/src/ui/`, `client/index.html`, `client/src/style.css`       |
| Keys and settings                    | `client/src/player/bindings.ts`, `client/src/settings.ts`           |
| Sound and music                      | `client/src/audio/`                                                 |
