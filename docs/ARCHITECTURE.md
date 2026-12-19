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

Phase 0 already follows this rule with the loot cube:

```mermaid
sequenceDiagram
  participant A as Browser A
  participant S as Server
  participant B as Browser B
  A->>S: connect (WebSocket)
  A->>S: hello {protocolVersion, deviceLabel}
  Note over S: validate (zod) · version check · server-full check · sanitize label
  S-->>A: welcome {yourId, cube state}
  S-->>A: presence {devices: [A]}
  B->>S: connect + hello
  S-->>B: welcome
  S-->>A: presence {devices: [A, B]}
  S-->>B: presence {devices: [A, B]}
  A->>S: cubeTap (a request, no data)
  Note over S: rate-limit check · rollRarity(serverRng)
  S-->>A: cubeState {tier: 4, rolledBy: "Edge on Windows"}
  S-->>B: cubeState {tier: 4, rolledBy: "Edge on Windows"}
```

Even if a player edits the client code in DevTools, all they can do is send `cubeTap` faster.
The server's rate limiter ignores the extras and the server still picks the result.

## 5. Randomness

- `shared/src/rng.ts` provides **mulberry32**, a seeded PRNG: the same seed always gives the
  same sequence.
- **Pure functions take the RNG as a parameter** (`rollRarity(rng)`, later `fuse(parts, rng)`).
  Tests pass a fixed seed and assert exact results.
- **The server picks seeds from `crypto.randomBytes`**, so players can't predict them.
- The mall layout (Phase 1) does the opposite on purpose: the server sends one seed and
  every client builds the identical mall from it, so megabytes of geometry never cross the
  network.

## 6. Tick model (from Phase 2)

| Loop                      | Rate  | Where                   |
| ------------------------- | ----- | ----------------------- |
| Server simulation         | 30 Hz | `server/src/Game.ts`    |
| Server → client snapshots | 20 Hz | per client, nearby only |
| Client → server input     | 30 Hz | batched from frames     |
| Client rendering          | 60 Hz | `requestAnimationFrame` |

These numbers already live in `shared/src/constants.ts`. Phase 0 has no game loop yet.

## 7. Folder map (Phase 0)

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
│   └── types/messages.ts   every Socket.IO event and payload type
├── server/
│   ├── build.mjs           esbuild production bundle
│   └── src/
│       ├── index.ts        CLI entry: reads PORT, starts server, prints banner
│       ├── app.ts          Express + Socket.IO + static files + security headers
│       ├── hub.ts          connection handling: hello, presence, cube, ping, packet guard
│       ├── validation.ts   zod schemas + small validators
│       ├── rateLimit.ts    token bucket
│       ├── lan.ts          finds the right LAN IP (skips WSL/VPN adapters)
│       └── banner.ts       startup banner + QR code
└── client/
    ├── index.html          canvas + HUD root
    ├── vite.config.ts      dev server on LAN, Socket.IO proxy
    └── src/
        ├── main.ts         wires scene + HUD + connection
        ├── net/connection.ts   typed Socket.IO client, hello, ping
        ├── render/CubeScene.ts Three.js scene (cube, beam, pedestal)
        ├── ui/statusPanel.ts   HUD panel (textContent only)
        └── util/deviceLabel.ts "Edge on Windows" from the user agent
```

## 8. Tooling choices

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
