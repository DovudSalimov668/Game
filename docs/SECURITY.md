# Security

OVERCLOCK MALL runs on a home or dorm LAN among friends, so the threat model is modest:
**a curious friend with browser DevTools** who wants to cheat or mess with others. It isn't
built to face the open internet. This document lists what each defense protects against
and, just as important, what it doesn't. It grows with each phase.

## Threat model

| Attacker                                                      | In scope?                                                                           |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| A player editing client JS / sending custom Socket.IO packets | **Yes**: the main concern                                                           |
| A player flooding the server with messages                    | **Yes**                                                                             |
| A player injecting HTML/JS through names or chat              | **Yes**                                                                             |
| Someone else on the same Wi-Fi (not a player)                 | Partly: the server is reachable by anyone on the LAN while it runs                  |
| An attacker on the internet                                   | **No**: the firewall rule only allows **Private** networks; never port-forward 3000 |
| Network sniffing on the Wi-Fi                                 | **No**: traffic is plain HTTP/WebSocket (no TLS) because it never leaves the LAN    |

## Defenses in place (Phases 0–1)

### 1. Server authority

The server owns all state and makes all random rolls. The client sends **requests**, never
results. Phase 0 showed this with a demo "loot cube" (the client could only ask for a roll);
Phase 1 removed the demo, and the protocol is now `hello` + `pingCheck` until Phase 2 adds
movement input. Faking a better result is impossible because the client never produces
results in the first place.
_Prevents:_ "I rolled Quantum" lies and, from later phases, fake pickups, damage and
teleports.

### 2. Runtime validation of every message (`server/src/validation.ts`)

TypeScript types vanish at runtime, so every payload is checked with a **zod** schema:
types, integer ranges, string length limits, and `strictObject` (unknown extra fields are
rejected, so `{ ..., isAdmin: true }` fails). Ack callbacks are checked to really be
functions before they're called.
_Prevents:_ crashes from malformed data and type confusion (`"1"` instead of `1`).

### 3. A packet guard in front of every handler (`server/src/hub.ts`)

Socket.IO middleware (`socket.use`) inspects each packet before any handler runs:

- **Unknown event names are dropped** (allow-list from `CLIENT_EVENT_NAMES`) and logged.
- **Nothing but `hello` is accepted before a valid hello.**
- A socket that never says hello is disconnected after 10 s, so idle connections can't pile up.
- **Version check:** clients with a different `PROTOCOL_VERSION` are rejected with a clear
  message instead of half-working.
- **Server full:** at most 8 devices (`MAX_PLAYERS`).

### 4. Rate limiting (`server/src/rateLimit.ts`)

A token bucket per socket: 60 packets/s overall (burst 120). Later phases add tighter
per-action buckets (Phase 0's demo cube had 3 rolls/s). A client that keeps hitting the
limit 200 times in a row is disconnected. The integration tests check both: a burst of 180
pings gets about 120 answers and no kick; a flood of 1000 gets `RATE_LIMITED` and a
disconnect.
_Prevents:_ one client hogging the server's CPU or spamming everyone's screen.

### 5. Message size cap

`maxHttpBufferSize` is lowered from Socket.IO's default of 1 MB to **16 KB**
(`MAX_MESSAGE_BYTES`). No legitimate message comes close.
_Prevents:_ memory and CPU exhaustion from huge payloads.

### 6. XSS prevention: two layers

1. **Output:** UI code only ever uses `textContent` for network text. ESLint fails the build
   on `innerHTML`, `outerHTML`, `insertAdjacentHTML` and `document.write`
   (`eslint.config.js`).
2. **Input:** `sanitizeDisplayText()` (`shared/src/text.ts`) strips HTML tags, control
   characters, **bidi overrides (U+202E)** that can visually reverse text, zero-width
   characters, and "Zalgo" combining-mark stacks; normalizes look-alike full-width letters;
   and caps the length (by code points, so emoji never get split).

### 7. HTTP security headers (`server/src/app.ts`)

- **Content-Security-Policy:** scripts, styles and connections are allowed only from the
  game server itself, with no inline scripts and no `eval`. Even if text were ever injected
  into the page, the browser would refuse to run it.
- `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` / `frame-ancestors 'none'`
  (no clickjacking via iframes), `Referrer-Policy: no-referrer`.
- `X-Powered-By` is removed (don't advertise the framework).
- **No stack traces in responses:** a custom error handler sends plain "Not found" /
  "Request failed"; Express's default handler would leak file paths and versions.
- The info page at `/` never echoes request data like the `Host` header (attacker-controlled).

### 8. Static file serving

Files are served by `express.static`, which already handles path traversal
(`/../../etc/passwd`) safely, so there's no hand-written file serving code to get wrong.

### 9. Phase 1 additions

- **Movement refuses nonsense input.** `stepMovement()` (shared) clamps the move axes to
  [-1, 1], turns NaN/Infinity into 0 and simulates at most 0.25 s per call. It runs on the
  client today; in Phase 2 the server runs the same function on received input, so a modded
  client can't send `moveZ: 1000` to run 1000× faster or a huge `dt` to teleport. Tests
  cover both.
- **The `?seed=` URL parameter is user input** and goes through `sanitizeDisplayText()`
  (max 32 characters) before it's displayed. All UI is still `textContent` only.
- **Dev-only console hook.** In `npm run dev`, `overclock.teleport(x, y, z)` is available
  in the browser console for testing. It sits behind `import.meta.env.DEV`, so Vite removes
  it from the production build (verified: the string is absent from `client/dist`). Once
  the server owns positions (Phase 2), teleporting locally would only move your own camera
  until the next correction anyway.
- **The GPU name** shown in the F3 overlay is read locally and never sent anywhere.

## Known limitations (what this design does NOT prevent)

- **No authentication.** Anyone on the LAN who knows the URL can join while the server runs.
  Fine for a LAN party; don't run it on public or university Wi-Fi you don't trust.
- **No encryption (plain HTTP/WS).** Someone sniffing the same Wi-Fi could read game traffic.
  There are no passwords or personal data in it.
- **Socket IDs are visible** to other players (in the device list). They're random and grant
  nothing, but they aren't secrets.
- **Client-side cheats that don't need the server:** a wallhack-style mod that renders hidden
  things, or an aimbot that moves the mouse. The server can limit what it sends (interest
  management in Phase 2 helps), but it can't stop a player from reading what their own
  browser received.
- **Denial of service by a determined LAN attacker** (opening thousands of TCP connections)
  isn't fully mitigated; the per-socket limits only stop single-connection floods.

## Planned (later phases)

- Phase 2: the server simulates movement itself with the shared `stepMovement()` (max
  speed and collisions enforced by construction, no teleports), name sanitizing
  (16 chars), chat rate limits, host-only admin commands (the host is whoever connects from
  localhost).
- Phase 3+: pickup range and cooldown checks, inventory changes only on the server.
- Phase 4: fusion RNG seeded per fusion from `crypto`, so results can't be predicted or rerolled.
