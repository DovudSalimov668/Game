# Phase 0 guide: setup and architecture

Read this top to bottom once. It has the plan, the reasoning behind each choice, the exact
commands, and the manual test steps.

---

## 1. The plan

### Files created, and why

| Path                                   | Why it exists                                                                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `package.json`                         | npm **workspaces** root: one `npm install` for all three packages, and the top-level scripts (`dev`, `build`, `host`, `test`…). |
| `tsconfig.base.json`                   | Strict TypeScript settings shared by every package, so the rules are identical everywhere.                                      |
| `eslint.config.js`, `.prettierrc.json` | Lint (finds bugs) and format (ends style arguments).                                                                            |
| `vitest.config.ts`                     | One test runner for the whole repo.                                                                                             |
| `.gitattributes`, `.editorconfig`      | Force LF line endings so Windows Git and Prettier don't fight.                                                                  |
| `shared/src/constants.ts`              | Tick rates, ports, limits: one place so client and server never disagree.                                                       |
| `shared/src/types/messages.ts`         | The client↔server message **contract**, used by Socket.IO's typed events.                                                       |
| `shared/src/rng.ts`                    | Seeded RNG (mulberry32). Needed in Phase 1 (mall from a seed) and Phase 4 (testable fusion).                                    |
| `shared/src/logic/names.ts`            | Name sanitizer, shared so the client can preview what the server will accept.                                                   |
| `server/src/index.ts`                  | HTTP server: serves the built client, starts Socket.IO, prints LAN IPs + QR code.                                               |
| `server/src/hello.ts`                  | Phase 0 game logic: hello/welcome, presence list, ping, pulse.                                                                  |
| `server/src/validation.ts`             | Runtime validation of client messages.                                                                                          |
| `server/src/rateLimit.ts`              | Token-bucket rate limiter.                                                                                                      |
| `server/src/lan.ts`                    | Finds and ranks LAN addresses (Wi-Fi first, virtual adapters flagged).                                                          |
| `server/build.mjs`                     | esbuild production bundle of the server.                                                                                        |
| `client/index.html`, `client/src/*`    | Spinning cube (Three.js), HUD panel, Socket.IO connection.                                                                      |
| `docs/*`                               | Architecture, security notes, this guide, devlog.                                                                               |
| `*.test.ts`                            | 48 tests: RNG, names, rate limiter, validation, LAN ranking, and a real client↔server integration test.                         |

### Libraries: what, why, and the alternatives

| Library                                  | Why this one                                                                                                          | Alternatives considered                                                                                                                                                                                                          |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Three.js**                             | Huge community, endless examples, low-level enough to build everything procedurally.                                  | Babylon.js (more "engine", heavier), PlayCanvas (editor-centric).                                                                                                                                                                |
| **Vite**                                 | Instant dev server and hot reload, TypeScript out of the box, simple config.                                          | Webpack (slow and verbose), Parcel.                                                                                                                                                                                              |
| **Socket.IO**                            | Reconnects by itself, request/response with acks, typed events, falls back to HTTP polling if WebSockets are blocked. | Raw `ws` + binary protocol: smaller packets, but we'd rebuild reconnection and acks ourselves. For 2–8 players on LAN, Socket.IO's overhead is tiny. We can revisit in the Phase 9 performance pass if bandwidth numbers say so. |
| **Express 5**                            | Serves the built client in two lines. Familiar if you know ASP.NET routing/middleware.                                | Node's bare `http` + a static file module (fewer deps, more code).                                                                                                                                                               |
| **tsx**                                  | Runs TypeScript directly in dev and restarts on save (`tsx watch`).                                                   | `ts-node` (slower), `nodemon` + `tsc` (two tools).                                                                                                                                                                               |
| **esbuild** (server build)               | Bundles `shared` TS source into one JS file in ~10 ms.                                                                | Plain `tsc` can't, because Node can't import `.ts` from `node_modules`.                                                                                                                                                          |
| **Vitest**                               | Same config style as Vite, fast, Jest-compatible API.                                                                 | Jest (needs extra TypeScript setup).                                                                                                                                                                                             |
| **ESLint + typescript-eslint, Prettier** | Industry standard.                                                                                                    | Biome (one fast tool, smaller ecosystem).                                                                                                                                                                                        |
| **qrcode-terminal**                      | Prints a QR code in the console.                                                                                      | None needed.                                                                                                                                                                                                                     |
| **concurrently**                         | Runs server and Vite together from one `npm run dev`, with colored prefixes.                                          | `npm-run-all`, two terminals.                                                                                                                                                                                                    |

**Not used yet, on purpose:** `zod` (schema validation). Phase 0 has one message, so a hand-written
validator teaches more; we switch to zod in Phase 2 when there are about 10 message types.

### One version note

The newest TypeScript is 7.x (the rewrite in Go). **typescript-eslint doesn't support it yet**
(it needs TypeScript below 6.1), so the project pins **TypeScript 6.0**. Nothing in our code
depends on 7. We can upgrade when typescript-eslint catches up.

---

## 2. Key concepts, explained

**Server authority.** The server is the referee. Even in Phase 0 the client only _asks_ ("hello,
I'd like the name X"), and the server decides the id, the color and the final name. Same habit
later for position, health, loot, damage: clients send inputs, never results.

**Request/response with acks.** `socket.emit('hello', payload, callback)` sends a message and the
server answers by calling `callback(result)`. It's like an HTTP request, but over the already-open
socket. On the server we check `typeof ack === 'function'` first, because a hand-crafted message
might not include one, and calling `undefined()` would throw.

**Types vs runtime validation.** The shared message types make _our_ code type-safe, but types
vanish at runtime. A cheater can send `{ protocolVersion: "lol" }`. So the server forgets the
compile-time type (`payload as unknown`) and proves the shape before using it. Try it yourself in
Section 5, test 6.

**Token bucket.** Each socket gets a bucket of tokens (pulse: 5). Each action costs one, tokens
drip back (2 per second). Bursts feel fine; spam runs dry.

**Delta time.** The cube rotates by `speed × dt` (seconds since the last frame), so it spins at the
same speed on a 30 FPS laptop and a 144 Hz screen. Every movement in the game will use this.

**Why `0.0.0.0` and `127.0.0.1`.** The server listens on `0.0.0.0` = all network adapters (if it
listened on `localhost` only, friends couldn't reach it). Vite's proxy targets `127.0.0.1` rather
than `localhost`, because on Windows Node may turn `localhost` into the IPv6 address `::1`, and our
server listens on IPv4.

**Polling vs WebSocket.** Socket.IO first connects with plain HTTP requests ("polling"), then
upgrades to a WebSocket. The HUD shows which one you're on. Stuck on polling means something on the
network blocks WebSockets.

---

## 3. Check your tools

Open PowerShell (normal, not admin) and run:

```powershell
node -v
npm -v
git --version
```

You need Node **v22.12.0 or newer**. If it's older or missing:

```powershell
winget install OpenJS.NodeJS.LTS
winget install Git.Git
```

Close PowerShell and open a new one so it sees the new versions.

---

## 4. Install and run

1. Unzip `overclock-mall-phase-0.zip` somewhere without spaces or Cyrillic letters in the path,
   for example `C:\dev\overclock-mall`. (Some build tools still trip over unusual paths.)
2. Open PowerShell in that folder:

   ```powershell
   cd C:\dev\overclock-mall
   npm install
   ```

3. Run the tests (should print `48 passed`):

   ```powershell
   npm test
   ```

4. Run the full check (types + lint + formatting + tests):

   ```powershell
   npm run check
   ```

5. Start dev mode:

   ```powershell
   npm run dev
   ```

   Open `http://localhost:5173`. Stop with `Ctrl+C`.

6. Start host mode (what you'll use for LAN games):

   ```powershell
   npm run host
   ```

   Open `http://localhost:3000`. The console shows the LAN address and a QR code.
   If the QR code looks like garbage characters, use **Windows Terminal** (the default on
   Windows 11) instead of the old blue PowerShell window.

---

## 5. Manual tests

### Test 1: one tab

With `npm run host` running, open `http://localhost:3000`.

- **Server** says `connected` (green), **You** shows `Guest-1234` in a color, **Ping** is a few ms,
  **Transport** says `websocket`, **FPS** is near your screen's refresh rate.
- The cube spins in your color.
- Click the scene or press **P**: the cube glows and pops, and the log says `you sent a pulse`.

### Test 2: two tabs, two names

Open a second **window** (not just a tab, so both are visible) at
`http://localhost:3000/?name=Dovud` and the first at `http://localhost:3000/?name=Akbar`.
Put them side by side (`Win + Left`, `Win + Right`).

- Both show **Players online 2** with two different colors.
- Press **P** in one window: **both** cubes flash that window's color, and the other window logs
  `pulse from …`.
- Close one window: the other drops to 1 player within a second or two.

### Test 3: rate limit

Hold nothing, just mash **P** as fast as you can for 3 seconds. After 5 quick pulses the log shows
`Slow down! Pulse is rate limited.` in yellow.

### Test 4: server restart

Stop the server (`Ctrl+C`). The page shows `disconnected… retrying` in red. Run `npm start` again
(no rebuild needed): within ~2 seconds the page reconnects by itself and gets a new id.

### Test 5: second laptop on the same Wi-Fi

1. On the host: do the one-time setup in README Section 5 (Private network + firewall rule).
2. Run `npm run host` and note the address marked **Wi-Fi**, e.g. `http://192.168.1.42:3000`.
3. On the second laptop, first test the connection in PowerShell (use the host's IP):

   ```powershell
   Test-NetConnection 192.168.1.42 -Port 3000
   ```

   `TcpTestSucceeded : True` means the network path is open. `False` means firewall, Public
   network, or Wi-Fi client isolation (see README Section 6).

4. Open the address in the second laptop's browser. Both screens show 2 players, and **P** on
   either laptop flashes both cubes.
5. No second laptop right now? Scan the QR code with your phone. This phase works on phones too
   (tap = pulse), which is enough to prove the network path. Real gameplay stays laptop-only.

> University and guest Wi-Fi often block laptop-to-laptop traffic ("client isolation"). If Test 5
> fails there but `localhost` works, try a home router or a phone hotspot before debugging
> anything else.

### Test 6: try to break it (security)

1. Open `http://localhost:3000/?name=<img src=x onerror=alert(1)>`. No popup appears, and the name
   shows as harmless text (`img src=x onerro`, cut to 16 characters).
2. Attack the server like a cheater would. Keep `npm run host` running, open a **second**
   PowerShell in the project folder and run:

   ```powershell
   node tools/evil-client.mjs
   ```

   This script skips the browser and sends bad messages: wrong types, an old protocol version, an
   XSS name, a second hello to rename itself, 100 pulses in a burst, and an unknown event. Expected:

   ```text
   hello with a string instead of an object     -> {"ok":false,"error":"Hello must be an object."}
   hello with wrong protocol type               -> {"ok":false,"error":"Hello is missing a valid protocolVersion."}
   hello from an "old" client                   -> {"ok":false,"error":"Version mismatch ..."}
   hello with an XSS name                       -> {"ok":true,... "name":"img src=x onerro" ...}
   second hello (try to rename yourself)        -> {"ok":false,"error":"You already said hello."}
   spam 100 pulses                              -> 5 accepted, 95 rate-limit warnings
   server still alive? (ping)                   -> 1797875933336
   ```

   Read `tools/evil-client.mjs` and `server/src/validation.ts` side by side to see which check
   stopped each attack. You can also aim it at the host from the second laptop:
   `node tools/evil-client.mjs http://192.168.1.42:3000` (that laptop needs the project and
   `npm install` too).

3. Look at the response headers: F12 → **Network** → reload → click the first request →
   **Headers**. You'll see `Content-Security-Policy`, `X-Content-Type-Options` and
   `Referrer-Policy`, and **no** `X-Powered-By`. See `docs/SECURITY.md`.

### Test 7: hot reload (dev mode)

Run `npm run dev`, open `http://localhost:5173`. Edit `client/src/render/cubeScene.ts`, change
`SPIN_RADIANS_PER_SECOND = { x: 0.6, y: 0.9 }` to `{ x: 3, y: 3 }` and save: the page updates
instantly. Change it back. Edit `server/src/hello.ts` (e.g. a color in `PLAYER_COLORS`) and save:
the console shows the server restarting and the page reconnects.

---

## 6. Save your work in Git

From the project folder:

```powershell
git init
git add .
git commit -m "chore: phase 0 monorepo with Three.js cube and Socket.IO hello"
```

Full suggested commit message (use `git commit` without `-m` to type it in the editor):

```text
chore: phase 0 monorepo with Three.js cube and Socket.IO hello

- npm workspaces: shared, server, client (TypeScript strict)
- ESLint, Prettier, Vitest (48 tests incl. client/server integration)
- npm run dev / build / host / test / check
- Server prints ranked LAN IPs + QR code, serves client with CSP headers
- Validated hello, server-assigned ids/colors, rate-limited pulse
- Docs: README, ARCHITECTURE, SECURITY, devlog phase 0
```

Then fill in the screenshots listed in `docs/devlog/phase-0.md`.

---

## 7. Heads-up for Phase 1 (spec notes)

Rule 7 of the spec asks me to flag problems. Two to decide before or during the next phases:

1. **Ctrl for crouch will close the browser tab.** Ctrl+W (crouch + walk forward) closes the tab,
   and browsers don't let a page block that. My default for Phase 1: **crouch on C**, and the
   collection log moves from C to **J**. Also, the scoreboard can't share Tab with the inventory, so
   the scoreboard stays on the backtick key **`** only.
2. **Two names in the spec use real trademarks:** "Roomba" (Roomba Commander) and "SLI"
   (SLI Apocalypse). The spec itself bans real brands. My default for Phase 4: **Robo-Vac Commander**
   and **Twin-Core Apocalypse**. Easy to change, they're just JSON.
