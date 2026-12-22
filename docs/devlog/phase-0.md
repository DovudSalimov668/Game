# Devlog: Phase 0, setup and architecture

**Date:** December 2026

## What was built

- An npm-workspaces monorepo with three TypeScript (strict) packages: `shared`, `server`, `client`.
- Tooling: ESLint (typescript-eslint), Prettier, Vitest, `npm run dev | build | host | test | check`.
- A Node.js server (Express + Socket.IO) that serves the built client, prints every LAN address
  ranked by how likely it is to work (Wi-Fi first, virtual/VPN adapters flagged) and a QR code.
- A Three.js client: spinning cube on a neon grid with an HTML HUD showing connection status, your
  server-assigned name and color, ping, transport, FPS and the list of players online.
- A "pulse" button that proves messages flow both ways across devices: press P on any screen and
  every connected cube flashes that player's color.
- Security basics from day one: runtime validation, rate limiting, name sanitizing, CSP headers.
- 48 automated tests, including an integration test with a real server and real socket clients.

## Key concepts learned

- **Monorepo with workspaces:** one install, shared code linked as `@overclock/shared`.
- **Why a shared package:** the same logic must run on client (prediction) and server (authority).
- **Type-checking vs compiling:** `tsc --noEmit` checks; Vite and esbuild compile.
- **Typed Socket.IO events:** one message contract for both sides.
- **Never trust the client:** types disappear at runtime, so the server validates `unknown` input.
- **Token-bucket rate limiting.**
- **Frame-rate independence with delta time.**
- **Networking basics:** `0.0.0.0` vs `localhost`, IPv4 vs IPv6 `localhost`, Windows network
  profiles and firewall rules, Wi-Fi client isolation.

## Problems hit and how they were solved

- **TypeScript 7 vs typescript-eslint:** the newest TypeScript isn't supported by the linter yet,
  so TypeScript is pinned to 6.0.
- **`localhost` resolving to `::1` on Windows:** the Vite proxy targets `127.0.0.1` explicitly,
  because the game server listens on IPv4.
- **Node can't run `.ts` from `node_modules`:** the production server is bundled with esbuild so
  the shared TypeScript source gets inlined.
- **Grid lines vanished in software rendering** when they passed behind the camera: the grid now
  ends in front of the camera.
- **Line endings:** `.gitattributes` forces LF so Git on Windows doesn't make Prettier flag every file.

## Screenshots to take for the portfolio

Save them to `docs/devlog/screenshots/`:

- `phase-0-two-windows.png`: two browser windows side by side, both showing "Players online 2",
  one cube mid-flash.
- `phase-0-host-terminal.png`: the `npm run host` console with the LAN address and QR code.
- `phase-0-second-laptop.png`: the game open on the second laptop (or phone) showing 2 players.
- `phase-0-tests.png`: `npm test` output with all tests passing.
- `phase-0-xss-name.png`: the `?name=<img src=x onerror=alert(1)>` test showing harmless text.
- `phase-0-security-headers.png`: DevTools → Network → response headers with the CSP.

A reference picture of what two connected windows should look like is in
`docs/devlog/reference/phase-0-expected.png`.
