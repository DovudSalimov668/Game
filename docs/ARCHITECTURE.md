# Architecture

This document explains how OVERCLOCK MALL is put together and why. It grows with every
phase. Netcode details (prediction, interpolation, snapshots) get their own document,
`docs/NETCODE.md`, in Phase 2.

## 1. The big picture

One laptop (the **host**) runs a Node.js server. Every player, the host included, plays in a
browser that loads the game from that server. Nothing touches the internet during play.

```mermaid
flowchart LR
  subgraph HostLaptop["Host laptop"]
    direction TB
    Server["Node.js game server<br/>(server/)<br/>Express + Socket.IO<br/>port 3000"]
    Dist["client/dist<br/>(built HTML/JS/CSS)"]
    BrowserH["Browser tab<br/>(host plays too)"]
    Server -- serves files --> BrowserH
    Dist -. read by .-> Server
  end

  subgraph Laptop2["Friend's laptop"]
    Browser2["Browser tab"]
  end

  subgraph Laptop3["Friend's laptop"]
    Browser3["Browser tab"]
  end

  BrowserH <-- "WebSocket (Socket.IO)" --> Server
  Browser2 <-- "Wi-Fi: http://192.168.x.x:3000" --> Server
  Browser3 <-- "Wi-Fi: http://192.168.x.x:3000" --> Server
```

The same picture as ASCII, for terminals:

```
                 ┌──────────────────── Host laptop ────────────────────┐
                 │                                                     │
 Friend laptop   │   ┌──────────────────────────┐    reads   ┌─────────┐ │
 ┌───────────┐   │   │  Node.js game server     │◄───────────│ client/ │ │
 │ Browser   │◄──┼──►│  Express  (HTTP files)   │            │  dist   │ │
 └───────────┘ Wi-Fi │  Socket.IO (WebSocket)   │            └─────────┘ │
                 │   │  port 3000               │                        │
 Friend laptop   │   └──────────▲───────────────┘                        │
 ┌───────────┐   │              │ localhost                              │
 │ Browser   │◄──┼──►           ▼                                        │
 └───────────┘   │        ┌───────────┐                                  │
                 │        │ Browser   │ (the host plays too)             │
                 │        └───────────┘                                  │
                 └─────────────────────────────────────────────────────┘
```

## 2. The three packages (npm workspaces)

The repository is a **monorepo**: three packages in one git repo, managed by npm workspaces.
`npm install` at the root installs everything, and npm links the packages to each other.

```mermaid
flowchart TB
  Shared["@overclock/shared<br/>types · constants · data · pure logic<br/>(no DOM, no Node APIs)"]
  Client["@overclock/client<br/>Three.js · HUD · Socket.IO client<br/>(browser)"]
  ServerPkg["@overclock/server<br/>Express · Socket.IO server · game loop<br/>(Node.js)"]
  Client -- imports --> Shared
  ServerPkg -- imports --> Shared
```

| Package   | Runs in | Responsibility                                                                                                              |
| --------- | ------- | --------------------------------------------------------------------------------------------------------------------------- |
| `shared/` | both    | The network protocol (message types), constants, the seeded RNG, game data (later: parts, fusion tables) and **pure** logic |
| `server/` | Node.js | The **source of truth**: validates every message, owns all game state, rolls all randomness                                 |
| `client/` | Browser | Rendering, input, UI. Sends requests and renders what the server says                                                       |

**Why a shared package?** Some logic must be identical on both sides. In Phase 2 the client
runs the movement code to predict your own movement instantly, and the server runs the
_same_ code to decide where you really are. If the two copies differed by one line, you
would rubber-band constantly. With one copy in `shared/`, they can't drift.

**Why is `shared/` so strict?** Its tsconfig gives it neither DOM nor Node types, so writing
`window` or `process` in shared code is a compile error. That guarantees it runs in both
places.

**How is `shared/` consumed?** As TypeScript source, with no build step of its own:

- the client: Vite compiles it along with the client code
- the server in dev: `tsx` runs TypeScript directly
- the server in production: `esbuild` (see `server/build.mjs`) bundles server + shared into
  one file, `server/dist/index.js`. A bundle is needed because Node can't import `.ts`
  files from `node_modules`, which is where npm links workspaces.

## 3. Dev mode vs host mode

```mermaid
flowchart LR
  subgraph Dev["npm run dev"]
    direction LR
    B1["Browser<br/>:5173"] -- page + hot reload --> Vite["Vite dev server<br/>:5173"]
    Vite -- "proxy /socket.io" --> S1["Game server<br/>tsx watch :3000"]
  end
  subgraph Host["npm run host"]
    direction LR
    B2["Browser<br/>:3000"] -- "page + Socket.IO" --> S2["Game server<br/>node dist/index.js :3000"]
  end
```

- **Dev** (`npm run dev`): two processes run side by side (via `concurrently`). Vite serves
  the page with hot reload, so a saved file shows up in the browser instantly. `tsx watch`
  restarts the server whenever server or shared code changes. Vite **proxies**
  `/socket.io` to port 3000, so the browser sees a single origin and the client always
  connects with a plain `io()`.
- **Host** (`npm run host`): builds everything, then one Node process serves both the files
  and Socket.IO on port 3000. That's what you run for a real LAN party: it's faster, has
  no hot-reload machinery, and needs only one firewall port.

## 4. Server authority (the most important rule)

> The server is the source of truth. Clients send **requests**, never **results**.

The client never says "I picked up the GPU" or "I hit Ali for 50". It says "I'd like to pick
up item #12" or "I pressed fire while aiming here". The server checks whether that's possible
(distance, cooldown, ammo, line of sight...) and then tells everyone what happened.

Phase 0 demonstrated this with a demo "loot cube": clients could only send `cubeTap` (a
request with no data) and the server rolled the rarity. Phase 1 removed the demo
(protocol version 2). The connection flow today:

```mermaid
sequenceDiagram
  participant A as Browser A
  participant S as Server
  participant B as Browser B
  A->>S: connect (WebSocket)
  A->>S: hello {protocolVersion, deviceLabel}
  Note over S: validate (zod) · version check · server-full check · sanitize label
  S-->>A: welcome {yourId, protocolVersion, serverStartedAt}
  S-->>A: presence {devices: [A]}
  B->>S: connect + hello
  S-->>B: welcome
  S-->>A: presence {devices: [A, B]}
  S-->>B: presence {devices: [A, B]}
  loop every 2 s
    A->>S: pingCheck(clientTime, ack)
    S-->>A: ack(serverTime)
  end
```

In Phase 2 the client starts sending movement **input** (keys + view angle, never
positions) and the server answers with **snapshots** of where everyone really is.

## 5. Randomness

- `shared/src/rng.ts` provides **mulberry32**, a seeded PRNG: the same seed always gives the
  same sequence.
- **Pure functions take the RNG as a parameter** (`rollRarity(rng)`, later `fuse(parts, rng)`).
  Tests pass a fixed seed and assert exact results.
- **The server picks seeds from `crypto.randomBytes`**, so players can't predict them.
- The mall layout (Phase 1) does the opposite on purpose: one seed goes to every client and
  each builds the identical mall from it, so megabytes of geometry never cross the network.
  (In Phase 1 the seed comes from the URL, `?seed=`; from Phase 2 the server picks it.)
- **Separate streams for separate jobs.** The layout uses `mulberry32(seed)`; purely visual
  decoration (which products sit on which shelf, which lights flicker) uses
  `mulberry32(seed ^ constant)`. Adding a decoration can then never shift the layout's
  random sequence and move a wall.

## 6. The mall generator (Phase 1)

`generateMall(seed)` in `shared/src/mallgen/` is a pure function that returns plain data, a
`MallLayout`. The client draws it; in Phase 2 the server will load the same data for
collisions. Neither side ever sends geometry over the network.

```
 Top view of one floor (X →, Z ↓), 140 m × 54 m. Floor 1 is the same with the atrium cut out.

 z=-27 ┌────────┬──────┬────────┬──────┬─────┬────────┬──────┬────────┐
       │ store  │store │ store  │ shut │store│ store  │store │ store  │  south row
 z=-9  ├──door──┴─door─┴──door──┴──────┴door─┴──door──┴─door─┴──door──┤  (glass + doors)
       │ EXIT  kiosk  planter  bench  ┌─────atrium─────┐  bench  kiosk  EXIT
       │                              │ ⇗⇗  fountain ⇖⇖│              │  corridor
       │                              └─escalators─────┘              │
 z=+9  ├──door──┬─door─┬──────┬──door─┬─door─┬──door──┬──────┬──door──┤
       │ store  │store │ shut │ store │store │ store  │ shut │ store  │  north row
 z=+27 └────────┴──────┴──────┴───────┴──────┴────────┴──────┴────────┘
      x=-70                           x=0                             x=+70
```

Steps, all consuming one seeded RNG in a fixed order:

1. **Shell:** floor slabs (the atrium is cut out of every slab above the ground floor with
   `subtractRects`), exterior walls, roof and skylight.
2. **Store rows:** each row is cut into stores of random width (12–20 m). Each store gets a
   zone (weighted, never the same as its neighbor), a unique fictional brand name, and a
   20% chance to be closed (roll-down shutter). Open stores get a doorway, glass, a sign
   and fixtures in the zone's style (shelves, display tables, appliances, workbenches,
   arcade cabinets).
3. **Atrium:** glass railings around the void on floor 1, and two pairs of 30° escalators
   that stand inside the void and arrive at its edges.
4. **Props, lights, exits, spawn points.**

The output has two halves: **collision** (`colliders`: ~770 boxes, `ramps`: 4 escalator
slopes) for movement, and **visuals** (pieces, stores, fixtures, props, lights) for the
renderer.

Tests (`generateMall.test.ts`) check invariants on several seeds: the same seed gives the
same mall, every store name is unique, rows fill wall to wall, fixtures stay inside their
store, every spawn point is free with ground below it, a simulated player can **walk into
every open store**, **ride every escalator up and walk it down**, can't walk off the gallery
into the void, and stays inside the outer walls.

## 7. Movement and collision (Phase 1, shared)

`stepMovement(state, input, dt, world)` in `shared/src/logic/movement.ts` is a **pure
function**: same arguments, same result, no clock, no randomness. That's what makes the
Phase 2 netcode possible: the client predicts with it and the server confirms with it.

- **Player shape:** an axis-aligned box (0.6 × 1.75 m, 1.2 m crouched), not a capsule.
  The mall is made of axis-aligned boxes, and box-vs-box tests are exact and cheap.
- **Collision:** the move is applied one axis at a time (Y, then X, then Z), and each axis
  is **clipped** to stop exactly at the first box in the way. Clipping (instead of "move,
  then check") means even a very fast player can't tunnel through a thin wall, and moving
  axes separately is what makes you slide along walls.
- **Step-up:** blocked while walking? Try again lifted by 0.45 m and drop back down. If that
  gets further, it was a low ledge (curb, escalator plate).
- **Ramps:** escalators are sloped surfaces, not boxes. While on the ground the player snaps
  to the ramp's height under them (up or down), so walking down doesn't bounce.
- **Frame-rate independence:** a frame is split into substeps of at most 1/60 s, and
  velocity approaches its target exponentially (`v = target + (v − target)·e^(−k·dt)`),
  which is exact for any step length. Tests check that 30 FPS and 144 FPS end within 5 cm.
- **Spatial grid:** `CollisionWorld` files every box into 4 × 4 m cells, so each step only
  tests the handful of boxes near the player, not all 770.

## 8. Rendering (Phase 1, client)

```mermaid
flowchart LR
  L["MallLayout<br/>(plain data)"] --> S["buildStructure<br/>floors · walls · storefronts<br/>lights · signs"]
  L --> F["buildFixtures<br/>shelves · tables · products"]
  L --> A["buildAtrium<br/>escalators · props · sky"]
  S & F & A --> MB["MeshBuilder buckets<br/>(material, floor, chunk)"]
  F --> I["Instanced products<br/>& screens"]
  S & A --> T["Textured planes<br/>(signs, boards)"]
  MB & I & T --> Scene["Three.js scene<br/>~100 draw calls"]
```

- **Batching.** Draw calls, not triangles, are what slows laptop GPUs first. Every static box
  is written as triangles into a bucket keyed by (material, floor, 35 m chunk) and each
  bucket becomes one mesh. Colors are vertex colors, so one material serves hundreds of
  objects. Result: about 100 draw calls and 120k triangles for the whole mall.
- **Instancing.** Thousands of shelf products are one box geometry drawn many times in one
  call, each copy with its own position, size and color.
- **Faked lighting.** Only two real lights (hemisphere + a "moonlight" directional). The
  ceiling panels are unlit bright boxes, and soft additive glow decals on the floor fake the
  light pools under them and the colored spill of neon signs. No shadow maps.
- **Fog** fades the far end of the 140 m corridors into the night color. Additive glows get
  a small shader patch so they fade to nothing instead of to the fog color.
- **Floor culling.** Each floor is its own group; floors more than one level away from the
  player are hidden (matters from Phase 8, when the mall gets 4 floors).
- **Procedural textures.** Floor tiles, ceiling tiles, shutters, neon signs, the night sky
  and the directory board are drawn on `<canvas>` at startup. No image files, nothing to
  download.

Frame loop (`client/src/game/Game.ts`), once per screen refresh:

```
read mouse + keys → stepMovement (shared) → camera (eye height, head bob, sprint FOV)
→ hide far floors → flicker lights → render → HUD (stamina, location) → F3 overlay (4×/s)
```

## 9. Tick model (from Phase 2)

| Loop                      | Rate  | Where                   |
| ------------------------- | ----- | ----------------------- |
| Server simulation         | 30 Hz | `server/src/Game.ts`    |
| Server → client snapshots | 20 Hz | per client, nearby only |
| Client → server input     | 30 Hz | batched from frames     |
| Client rendering          | 60 Hz | `requestAnimationFrame` |

These numbers already live in `shared/src/constants.ts`. Until Phase 2 the client runs its
own movement every rendered frame; the server has no game loop yet.

## 10. Folder map (Phase 1)

```
overclock-mall/
├── package.json            workspaces + top-level scripts (dev, build, host, test, lint)
├── tsconfig.base.json      strict compiler settings every package extends
├── tsconfig.json           type-checks the tooling configs (vitest/vite)
├── eslint.config.js        lint rules (type-aware, bans innerHTML)
├── vitest.config.ts        one test run for all packages
├── shared/src/
│   ├── constants.ts        ports, limits, tick rates, protocol version
│   ├── rng.ts              seeded RNG + helpers (pick, weightedPick, ...)
│   ├── rarity.ts           the 5 rarity tiers + rollRarity()
│   ├── text.ts             sanitizeDisplayText() for names/chat/labels
│   ├── types/messages.ts   every Socket.IO event and payload type
│   ├── logic/
│   │   ├── collision.ts    Box, Ramp, CollisionWorld (spatial grid)
│   │   └── movement.ts     stepMovement(): walk, sprint, jump, crouch, steps, ramps
│   └── mallgen/
│       ├── config.ts       mall dimensions (floors, corridor, atrium, escalators)
│       ├── zones.ts        the 8 store zones, colors, fictional brands
│       ├── rects.ts        2D rectangles + subtractRects (cut the atrium out of slabs)
│       ├── generateMall.ts the seeded generator
│       ├── types.ts        MallLayout and its parts
│       └── query.ts        storeAt(): which store is this point in?
├── server/
│   ├── build.mjs           esbuild production bundle
│   └── src/
│       ├── index.ts        CLI entry: reads PORT, starts server, prints banner
│       ├── app.ts          Express + Socket.IO + static files + security headers
│       ├── hub.ts          connection handling: hello, presence, ping, packet guard
│       ├── validation.ts   zod schemas + small validators
│       ├── rateLimit.ts    token bucket
│       ├── lan.ts          finds the right LAN IP (skips WSL/VPN adapters)
│       └── banner.ts       startup banner + QR code
└── client/
    ├── index.html          canvas + HUD root
    ├── vite.config.ts      dev server on LAN, Socket.IO proxy
    └── src/
        ├── main.ts             wires game + UI + connection
        ├── game/Game.ts        renderer, scene, frame loop, F3 data
        ├── player/
        │   ├── input.ts        keyboard + mouse, Pointer Lock
        │   ├── inputMapping.ts keys → MoveInput (pure, tested)
        │   └── PlayerController.ts  movement state + first-person camera
        ├── render/
        │   ├── lighting.ts     hemisphere + moonlight, fog
        │   └── mall/           MallView + build steps, MeshBuilder, materials, textures
        ├── ui/                 start screen, HUD, F3 overlay (textContent only)
        ├── net/connection.ts   typed Socket.IO client, hello, ping
        └── util/               device label, ?seed= parsing
```

## 11. Tooling choices

| Tool                  | Why                                                                                    | Alternatives considered                                                                                                                                      |
| --------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **TypeScript 6.0**    | Strict types across client/server/shared                                               | TypeScript 7 (the new Go-based compiler) is out, but typescript-eslint doesn't support it yet                                                                |
| **Vite 8**            | Instant dev server, hot reload, zero-config TypeScript                                 | Webpack (slower, more config), Parcel                                                                                                                        |
| **Three.js**          | The most-used WebGL library, huge example base                                         | Babylon.js (heavier, more engine-like), raw WebGL (far too much work)                                                                                        |
| **Socket.IO 4**       | Rooms, auto-reconnect, acknowledgements, typed events, falls back to polling if needed | Raw `ws` + binary protocol: smaller packets, but we'd rebuild rooms/reconnect ourselves. Worth revisiting only if bandwidth becomes a problem with 8 players |
| **Express 5**         | Well known, serves static files safely (no path traversal bugs to write ourselves)     | `node:http` by hand, Fastify                                                                                                                                 |
| **zod 4**             | Declarative runtime validation with TypeScript types derived from the schema           | Hand-written checks (verbose, easy to forget a field)                                                                                                        |
| **tsx**               | Runs TypeScript in Node directly, with watch mode                                      | ts-node (slower, ESM quirks), `node --experimental-strip-types` (can't load our workspace TS)                                                                |
| **esbuild**           | Bundles the server in ~10 ms                                                           | `tsc` emit (can't inline the shared TS package)                                                                                                              |
| **Vitest 5**          | Same transform pipeline as Vite, Jest-like API, fast                                   | Jest (needs extra TS/ESM setup)                                                                                                                              |
| **ESLint + Prettier** | Catch bugs (floating promises, `any`, innerHTML) / never argue about formatting        | Biome (fast, but no type-aware lint rules)                                                                                                                   |
| **concurrently**      | Runs Vite and the server in one terminal on Windows too                                | Two terminals by hand                                                                                                                                        |
| **qrcode-terminal**   | Prints the join URL as a QR code in the console                                        | `qrcode` package (bigger)                                                                                                                                    |
