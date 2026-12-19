# OVERCLOCK MALL

A 3D, first/third-person **LAN multiplayer** scavenger-crafting-combat game that runs in the
browser. One laptop hosts, everyone on the same Wi-Fi opens a URL, and nobody installs
anything. You scavenge electronic parts in a gigantic after-hours megamall, fuse them into
random, unique gadgets and weapons, and fight rogue mall robots and each other.

> **Status: Phase 1 (movement + first mall).** Walk, sprint, jump and crouch through a
> seeded, procedurally generated two-floor mall at night: atrium with escalators,
> roughly 30–40 neon-lit stores in 8 zones, kiosks, a fountain and an F3 debug overlay. Multiplayer
> movement arrives in Phase 2; for now every connected device shows up in the online count.
> The full design is in [`GAME_PROMPT.md`](GAME_PROMPT.md).

## Requirements

| Tool        | Version                     | Install on Windows (PowerShell)    |
| ----------- | --------------------------- | ---------------------------------- |
| **Node.js** | 22.12+ (24 LTS recommended) | `winget install OpenJS.NodeJS.LTS` |
| **npm**     | comes with Node             |                                    |
| **Git**     | any recent                  | `winget install Git.Git`           |

After installing, **close and reopen** PowerShell so the new `PATH` is picked up, then check:

```powershell
node --version
npm --version
git --version
```

Players need nothing but a modern browser: Chrome, Edge or Firefox on a laptop.

## Quick start

```powershell
git clone https://github.com/DovudSalimov668/Game.git overclock-mall
cd overclock-mall
npm install
npm run host
```

The console prints something like:

```
  OVERCLOCK MALL  (host mode)

  Players join at:  http://192.168.1.42:3000
                     (Wi-Fi)
  This laptop:       http://localhost:3000
  Health check:      http://192.168.1.42:3000/healthz
  [QR code]
```

Open the **Players join at** URL on every laptop (the host can use `http://localhost:3000`).
Other laptops can only connect after the one-time firewall setup below.

## Controls

Click **Click to play** to capture the mouse (Pointer Lock). **Esc** gives it back.

| Key      | Action                                    |
| -------- | ----------------------------------------- |
| W A S D  | Move (arrow keys work too)                |
| Mouse    | Look around                               |
| Shift    | Sprint (uses stamina; the bar shows up)   |
| Space    | Jump                                      |
| C (hold) | Crouch                                    |
| F3       | Debug overlay (FPS, position, draw calls) |
| Esc      | Release the mouse                         |

**Different mall:** add `?seed=` to the address, e.g. `http://localhost:3000/?seed=pizza-night`.
The same seed gives the same mall on every laptop. The default seed is `overclock`.

## Scripts

Run these from the project root folder (the one containing this README).

| Command              | What it does                                                                            |
| -------------------- | --------------------------------------------------------------------------------------- |
| `npm run dev`        | Development: Vite client with hot reload on **:5173** + auto-restarting server on :3000 |
| `npm run host`       | LAN party: production build, then one server on **:3000** that serves everything        |
| `npm run build`      | Production build only (`client/dist` + `server/dist`)                                   |
| `npm start`          | Start the already-built server (skips the build)                                        |
| `npm test`           | Run all unit + integration tests once (Vitest)                                          |
| `npm run test:watch` | Re-run tests on every file save                                                         |
| `npm run typecheck`  | TypeScript check of every package                                                       |
| `npm run lint`       | ESLint (type-aware rules, bans `innerHTML`)                                             |
| `npm run format`     | Format all files with Prettier                                                          |
| `npm run check`      | typecheck + lint + format check + tests: run before every commit                        |

Use a different port with: `$env:PORT=3001; npm run host`

## One-time Windows setup for LAN play

Other laptops can only reach the host if Windows allows it. Do both steps on the **host**
laptop, in **PowerShell as Administrator** (Start menu → type "PowerShell" → right-click →
_Run as administrator_).

### 1. Set your Wi-Fi network to "Private"

Windows blocks incoming connections on "Public" networks.

```powershell
Get-NetConnectionProfile
```

Look at `NetworkCategory`. If it says `Public`, change it (use the `InterfaceAlias` shown,
usually `Wi-Fi`):

```powershell
Set-NetConnectionProfile -InterfaceAlias "Wi-Fi" -NetworkCategory Private
```

Or with the mouse: **Settings → Network & internet → Wi-Fi → (your network) → Network
profile type → Private network**.

> Only do this on networks you trust (your home, a friend's place). On café or campus Wi-Fi,
> keep it Public.

### 2. Allow port 3000 through the firewall (Private networks only)

```powershell
New-NetFirewallRule -DisplayName "Overclock Mall (TCP 3000)" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 3000 -Profile Private
```

Optional, only to test `npm run dev` from a second laptop (Vite's port):

```powershell
New-NetFirewallRule -DisplayName "Overclock Mall dev (TCP 5173)" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 5173 -Profile Private
```

Check the rules, or remove them later:

```powershell
Get-NetFirewallRule -DisplayName "Overclock Mall*" | Format-Table DisplayName, Enabled, Profile, Action
```

```powershell
Remove-NetFirewallRule -DisplayName "Overclock Mall (TCP 3000)"
```

The first time Node.js opens a port, Windows may also show a **"Windows Defender Firewall has
blocked some features"** popup. Tick **Private networks** only and click **Allow**.

## LAN troubleshooting

**"npm : running scripts is disabled on this system"** (PowerShell execution policy).
Allow locally created scripts for your user only:

```powershell
Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned
```

**Friends can't connect.** Work through these in order:

1. **Can the host open its own URL?** Open `http://localhost:3000/healthz` on the host. It
   should show `{"ok":true,...}`. If not, the server isn't running.
2. **Right IP?** Use the address printed after **Players join at**. The banner already hides
   virtual adapters (WSL, Hyper-V, VirtualBox, VPN). To double-check, run `ipconfig` and use
   the **IPv4 Address** under **Wireless LAN adapter Wi-Fi**, not one under
   `vEthernet (...)`.
3. **Firewall?** From the friend's laptop (PowerShell, use the host's IP):

   ```powershell
   Test-NetConnection 192.168.1.42 -Port 3000
   ```

   `TcpTestSucceeded : True` means the network path is fine. `False` means a firewall,
   the network profile, or router isolation is in the way.

4. **Network profile is "Public"?** See setup step 1.
5. **A "Block" rule for Node.js?** If someone once clicked _Cancel_ on the firewall popup,
   Windows created a rule that **blocks** Node, and block rules beat allow rules:

   ```powershell
   Get-NetFirewallRule -DisplayName "*node*" | Format-Table DisplayName, Enabled, Profile, Direction, Action
   ```

   Disable any inbound `Block` rule it lists (`Disable-NetFirewallRule -DisplayName "<name>"`).

6. **Router "AP / client isolation".** Guest networks, hotel, café and many university Wi-Fi
   networks stop devices from talking to each other. `ping 192.168.1.42` from the friend's
   laptop times out even with the firewall open. Use a home router, or turn on **Mobile
   hotspot** on the host laptop (Settings → Network & internet → Mobile hotspot) and have
   friends join that.
7. **VPN running on the host?** Disconnect it: VPNs often hijack local routing.
8. **Same network?** Both laptops must be on the same Wi-Fi (not one on 5 GHz guest and
   one on the main network).

**High ping / rubber-banding.** Weak Wi-Fi (move closer to the router), the host laptop on
battery saver (plug it in, use "Best performance"), or another heavy download on the network.

**Low FPS.** Plug in the laptop; make sure **hardware acceleration** is on in the browser
(Chrome: Settings → System; Edge: Settings → System and performance → "Use graphics acceleration when available"); on laptops with
two GPUs, pick the dedicated one for the browser (Windows Settings → System → Display →
Graphics). A Low graphics preset arrives in Phase 9.

**"WebGL is not available"** in the game panel: hardware acceleration is off (see above), or
the graphics driver is very old.

**"Version mismatch"** error: the browser has an old copy of the page. Press **Ctrl+F5**.

## Project structure

```
shared/   types, constants, seeded RNG, game data, pure logic (used by both sides)
server/   Node.js: Express + Socket.IO, authoritative game state
client/   Browser: Vite + Three.js + HTML/CSS HUD
docs/     ARCHITECTURE.md, SECURITY.md, DECISIONS.md, devlog/
```

Read [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for diagrams and the reasoning behind
each choice, [`docs/SECURITY.md`](docs/SECURITY.md) for the threat model, and
[`docs/DECISIONS.md`](docs/DECISIONS.md) for changes made to the original spec (e.g. crouch
is on **C**, the collection log on **L**).

## Devlog

One entry per phase in [`docs/devlog/`](docs/devlog/), with screenshots in
`docs/devlog/screenshots/`.
