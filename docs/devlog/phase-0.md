# Phase 0: Setup and architecture

**Goal:** prove the whole pipeline works before writing any game code. That means a
TypeScript monorepo, a Three.js page served to several laptops over the LAN, and a realtime
Socket.IO round trip between them, plus tests, lint and docs.

## What was built

- **npm workspaces monorepo**: `shared/`, `server/` and `client/`, with strict TypeScript
  (`strict`, `noUncheckedIndexedAccess`) everywhere.
- **Scripts:** `dev` (Vite + auto-restarting server, both on the LAN), `build`, `host`
  (build + one server on port 3000 that prints the LAN URL and a QR code), `test`, `lint`,
  `typecheck`, `format` and `check`.
- **Shared package:** the network protocol as TypeScript types (`ClientToServerEvents` /
  `ServerToClientEvents`), constants, a seeded RNG (mulberry32 + `pick` / `weightedPick`),
  the five rarity tiers with `rollRarity()`, and `sanitizeDisplayText()`.
- **Server:** Express serves the built client with security headers; Socket.IO carries the
  realtime traffic. A packet guard validates, allow-lists and rate-limits every incoming
  message. It also finds the right LAN IP and skips WSL, Hyper-V, VirtualBox and VPN
  adapters.
- **Client:** a Three.js scene (a glowing rounded "loot cube" on a pedestal with a rarity
  light beam) and a HUD panel showing connection status, transport, ping, FPS, the live
  device list and the cube's state.
- **The pipeline demo:** click the cube (or press Space) on any device → the server rolls a
  rarity with the drop weights → every device's cube changes to the same color at once.
  It's a tiny preview of server authority and the loot system.
- **86 tests** (Vitest): RNG determinism and distribution, rarity weights, sanitizer
  attacks, rate limiter, LAN IP ranking, validation, and an **integration test that starts
  the real server and connects real Socket.IO clients** (hello, presence, cube sync, version
  mismatch, malformed messages, hello timeout, flooding, server full, unknown events, HTTP
  headers, no stack-trace leaks).
- **Docs:** `README.md`, `docs/ARCHITECTURE.md` (Mermaid + ASCII diagrams),
  `docs/SECURITY.md`.

## Key concepts learned

- **Monorepo with a shared package.** One copy of protocol types and logic, used by both
  sides, so they can't drift apart. `shared/` gets neither DOM nor Node types, so the
  compiler enforces "runs everywhere".
- **Typed Socket.IO events.** A typo in an event name is a compile error on both client and
  server. Types are compile-time only, though, so the server still validates at runtime with zod.
- **Server authority.** The client sends `cubeTap`, a request with no data. It never sends
  "the result is Quantum".
- **Seeded vs crypto randomness.** Pure functions take an `rng` parameter (testable with
  fixed seeds); the server seeds it from `crypto.randomBytes` (unpredictable).
- **Dev proxy.** Vite forwards `/socket.io` to the game server, so the browser only ever
  talks to one origin: no CORS setup, and the same `io()` call works in dev and production.
- **Defense in depth against XSS.** `textContent` only (enforced by ESLint), plus input
  sanitizing, plus a Content-Security-Policy.
- **Token bucket rate limiting.** It allows bursts but caps the sustained rate.
- **Content-hashed assets.** `index-3f9a.js` can be cached forever because a new build gets
  a new name; `index.html` is never cached.

## Problems hit (and fixes)

1. **TypeScript 7 vs typescript-eslint.** The newest TypeScript (7, the Go rewrite) isn't
   supported by typescript-eslint yet (it needs `< 6.1`), so the project pins TypeScript
   6.0.
2. **Vite couldn't import the shared package in `vite.config.ts`.** Vite bundles its config
   but leaves package imports for Node, and Node can't load TypeScript from `node_modules`.
   Fix: import the constants by **relative path** (`../shared/src/constants.ts`), which Vite
   bundles. Vite's old "runner" loader would also have worked, but it's deprecated.
3. **Sanitizer bug caught by tests.** Newlines are control characters, so removing control
   characters _before_ collapsing whitespace turned `"Line\nBreak"` into `"LineBreak"`.
   And the tag regex treated `"a < b > c"` as an HTML tag. Both fixed, with tests.
4. **A race in my own integration test.** The test waited for `welcome` and only then started
   listening for `presence`, which had already arrived. Lesson: subscribe before you trigger.
5. **Stack-trace leak.** Express's default error handler sends stack traces (file paths,
   versions) for bad URLs. Added a custom handler and a test that fails if a stack frame
   appears.
6. **Three.js deprecation:** `THREE.Clock` → `THREE.Timer` (it also handles background tabs).
7. **In-browser ping looked high in a headless test** (50–300 ms), while raw Socket.IO ping
   was **0.23 ms**. The browser measurement includes waiting for the main thread, and the
   headless test browser rendered 3D on the CPU at 10 FPS (100 ms per frame). On a real
   laptop with a GPU at 60 FPS, expect a few milliseconds. Worth remembering for Phase 2:
   a slow frame also delays network messages.
8. The cube and its wireframe cage clipped into the pedestal when tilted. Raised the cube
   and re-aimed the camera.

## What to screenshot for the portfolio

Save to `docs/devlog/screenshots/`:

- `phase-0-two-laptops.png`: a photo of two laptops side by side, both showing
  "Devices online (2)" with the same cube color.
- `phase-0-host-terminal.png`: the host console after `npm run host`, with the
  "Players join at" URL and the QR code.
- `phase-0-cube-quantum.png`: the cube after a lucky **Quantum** roll (gold, pulsing; keep
  clicking, it's a 2% chance).
- `phase-0-tests.png`: `npm test` output with all tests passing.
- `phase-0-check.png`: `npm run check` finishing with no errors.
- `phase-0-firewall.png` (optional): the PowerShell firewall rule command and its output.
