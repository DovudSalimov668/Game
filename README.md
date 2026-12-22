# Overclock Mall

A 3D first/third-person **LAN multiplayer** scavenger-crafting-combat game for the browser.
2 to 4 friends (up to 8) explore a giant electronics megamall after closing time, scavenge parts,
fuse them into random weapons and gadgets, eat samsa and chocolate milk, and fight robots and each
other.

> **Status: Phase 9** (polish: settings, sound, maps, pings). The mall has four floors and a
> basement with 69 stores, a Central Asian food court, a parking garage and a warehouse, connected by
> escalators, stairs and elevators. You design your own character, pick up parts and food (E), carry
> them in a 30 kg backpack (Tab) and eat for buffs. At a Fusion Workbench (F) any 2-4 parts fuse into
> a random, one-of-a-kind item: 44 item bases, 33 affixes, 12 legendary jackpots. Equip what you fuse
> (8 slots) and fight each other and the rogue robots: robo-vacuum swarms, security drones, mannequins
> that move when you don't look, the Mall Cop Mech, and the Janitor, who guards the key to a secret
> room. Everything you do scores points until the mall closes; then the best three stand on the podium.
> The game is built phase by phase (see `GAME_PROMPT.md`, Section 14; each phase has a guide in
> `docs/guides/`).

---

## 1. What you need

| Tool    | Version                                 | Check with      | Install on Windows                 |
| ------- | --------------------------------------- | --------------- | ---------------------------------- |
| Node.js | **22.12 or newer** (24 LTS recommended) | `node -v`       | `winget install OpenJS.NodeJS.LTS` |
| npm     | comes with Node                         | `npm -v`        | (installed with Node)              |
| Git     | any recent                              | `git --version` | `winget install Git.Git`           |
| Browser | Chrome, Edge or Firefox                 |                 |                                    |

After installing anything, **close and reopen PowerShell** so it finds the new programs.

## 2. Install (once)

Open PowerShell **in the project folder** (the one with this README):

```powershell
npm install
```

This downloads all libraries for the three workspaces (`shared`, `server`, `client`) into one
`node_modules` folder.

## 3. Scripts

Run all of these from the project root folder.

| Command              | What it does                                                                                                                                                 |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run dev`        | Development mode: game server on port 3000 with auto-restart, plus Vite on port **5173** with hot reload. Open `http://localhost:5173`.                      |
| `npm run host`       | **LAN party mode**: builds everything, then serves the game on port **3000** and prints the address + QR code for your friends.                              |
| `npm start`          | Same as `host` but skips the build (use after you've built once).                                                                                            |
| `npm run bots -- 4`  | Connects 4 fake players for load testing (up to 7 next to you). Add `--url http://IP:3000` to target another laptop, `--fight` to make them chase and punch. |
| `npm run fusion-sim` | Simulates 10,000 fusions for four kinds of input and prints tiers, categories and jackpots. Add `-- --n 50000` or `-- --bias 0`.                             |
| `npm run build`      | Type-check, then build the client (`client/dist`) and server (`server/dist`).                                                                                |
| `npm test`           | Run all unit + integration tests once (Vitest).                                                                                                              |
| `npm run test:watch` | Re-run tests whenever you save a file.                                                                                                                       |
| `npm run lint`       | ESLint over the whole project.                                                                                                                               |
| `npm run format`     | Auto-format every file with Prettier.                                                                                                                        |
| `npm run check`      | Everything a CI server would check: types, lint, formatting, tests.                                                                                          |

## 4. Hosting a LAN game

1. Make sure your Wi-Fi network is set to **Private** and port 3000 is allowed in the firewall
   (Section 5, one-time setup).
2. Run `npm run host`.
3. The console prints something like:

   ```text
     Players join at:
       http://192.168.1.42:3000   (Wi-Fi: Wi-Fi  <- give this one to your friends)
   ```

   plus a QR code. Friends on the **same Wi-Fi** open that address in their browser.

4. Press `Ctrl+C` to stop the server.

**Lobby.** Everyone enters a name, picks a color and designs a character (**Customize character**;
it's saved in your browser). The host (the player on the host laptop, or
the first to join) picks the mall seed, match length (10 or 15 minutes) and robot difficulty (easy,
normal or hard: robot health, damage, numbers and reaction time), and presses **Start** once
everyone is **Ready**. Late joiners can jump into a
running match. Host chat commands: `/end` ends the match, `/kick Name` removes a player.

**Mall Mayhem.** Whoever has the most points when the mall closes wins: 100 for knocking out a player
(50 more for ending a streak of 3), 10 to 150 for robots, 5 to 55 for a fusion, 200 more for a jackpot,
and 10 or 25 for finding a Prototype or Quantum part.

## 4b. Controls

| Key              | Action                                                                    |
| ---------------- | ------------------------------------------------------------------------- |
| Click            | Capture the mouse and play                                                |
| W A S D          | Move                                                                      |
| Mouse            | Look                                                                      |
| Space            | Jump                                                                      |
| Shift            | Sprint (uses stamina)                                                     |
| C (hold)         | Crouch. Not Ctrl: Ctrl+W would close the browser tab.                     |
| E                | Pick up the item you're looking at                                        |
| E (hold)         | Open a sealed box; use the keycard on the secret door                     |
| Left mouse       | Attack (no weapon = fists)                                                |
| Right mouse      | Aim: zoom, less spread, slower walk                                       |
| Middle mouse / Z | Ping what you look at: everyone sees it for 10 seconds                    |
| Wheel / X        | Switch weapon                                                             |
| R                | Vent weapon heat                                                          |
| G / T            | Use gadget 1 / gadget 2                                                   |
| Space in the air | Hover pack / Solar Wings                                                  |
| Tab              | Backpack and equipment (double-click gear to equip)                       |
| F                | Fusion Workbench (when you stand next to one)                             |
| M                | Full map: wheel changes the floor, a click sets your private marker       |
| J                | Collection log                                                            |
| 1-5              | Eat/drink the food on that hotbar slot                                    |
| Q                | Drop one of the selected hotbar item (or the hovered one in the backpack) |
| V                | First person / third person (over the shoulder)                           |
| ` (hold)         | Scoreboard. Shift+Tab works too.                                          |
| Enter            | Chat (Enter sends, Esc cancels)                                           |
| F3               | Debug overlay (FPS, script time, draw calls, position, seed, ping)        |
| Esc              | Release the mouse; the pause screen has the settings                      |

**Settings** (in the lobby and on the pause screen): graphics Low, Medium or High, field of view, mouse
speed, volumes, and every key in the table above except Esc and F3. They're saved in your browser.
Your first match shows a few tips; you can switch them on again there.

**Mall seed.** Every player gets the same mall because the server sends only a seed. The host
picks it in the lobby (the lobby background is a live preview). `$env:MALL_SEED="dushanbe"; npm start`
changes the default the lobby starts with. `?name=Dovud` in the URL sets your name for that tab
(handy for testing several tabs on one laptop).

## 5. One-time Windows network setup (host laptop only)

Open **PowerShell as Administrator** (Start menu → type "PowerShell" → right-click →
"Run as administrator").

**a) Set your Wi-Fi to Private.** Windows blocks most incoming connections on "Public" networks.

```powershell
Get-NetConnectionProfile
# Look at "InterfaceAlias" (usually "Wi-Fi") and "NetworkCategory".
Set-NetConnectionProfile -InterfaceAlias "Wi-Fi" -NetworkCategory Private
```

Or by clicking: Settings → Network & internet → Wi-Fi → your network's properties →
Network profile type → **Private network**.

**b) Allow port 3000 in, on Private networks only.**

```powershell
New-NetFirewallRule -DisplayName "Overclock Mall (TCP 3000)" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private
```

Optional, only if you want friends to open the **dev** server (`npm run dev`) too:

```powershell
New-NetFirewallRule -DisplayName "Overclock Mall dev (TCP 5173)" -Direction Inbound -Protocol TCP -LocalPort 5173 -Action Allow -Profile Private
```

To remove the rules later:

```powershell
Remove-NetFirewallRule -DisplayName "Overclock Mall (TCP 3000)"
Remove-NetFirewallRule -DisplayName "Overclock Mall dev (TCP 5173)"
```

Why "Private only"? On a café or university network (Public) nobody can reach your game server,
which is exactly what you want.

**c) The "Allow Node.js?" popup.** The first time the server starts, Windows may ask whether
Node.js may use the network. Tick **Private** only and click Allow. If you ever clicked
**Cancel**, Windows created a **Block** rule for `node.exe`, and block rules beat allow rules.
Find and delete it:

```powershell
Get-NetFirewallRule -Direction Inbound | Where-Object { $_.DisplayName -like "*Node*" } | Format-Table DisplayName, Action, Profile, Enabled
# If you see a "Block" rule for Node.js:
Remove-NetFirewallRule -DisplayName "Node.js JavaScript Runtime"
```

## 6. Quick troubleshooting

Full LAN troubleshooting comes in Phase 10. The most common problems:

| Symptom                                              | Likely cause                                  | Check                                                                                                                                                  |
| ---------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Friend's browser spins, then "can't reach this page" | Firewall, Public network, or wrong IP         | From the friend's laptop: `Test-NetConnection 192.168.1.42 -Port 3000` (use the host's IP). `TcpTestSucceeded : False` means it's blocked on the host. |
| Several addresses printed                            | VirtualBox/WSL/VPN adapters                   | Use the one marked **Wi-Fi**. Adapters marked "virtual/VPN" won't work.                                                                                |
| Works at home, not at university                     | Wi-Fi "client isolation"                      | Many public/guest networks block laptop-to-laptop traffic. Use a home router or a phone hotspot.                                                       |
| "Port 3000 is already in use"                        | Old server still running                      | The error message prints the exact commands to find and stop it.                                                                                       |
| Status says "Version mismatch"                       | Old browser tab after an update               | Refresh with `Ctrl+F5`.                                                                                                                                |
| `/give` says "Test cheats are off"                   | Cheats are off in a normal `npm run host`     | `$env:OVERCLOCK_CHEATS = "1"` then `npm run host` (this window only), or use `npm run dev`.                                                            |
| Low FPS                                              | Weak or wrong graphics card                   | Settings → **Low**. Laptops with two graphics cards: Windows Settings → Display → Graphics → your browser → High performance.                          |
| No sound                                             | Browsers wait for a click                     | Click into the page once, then check the volumes in the settings.                                                                                      |
| No robots in the mall                                | Someone typed the `/robots off` test cheat    | `/robots on` (host, cheats on).                                                                                                                        |
| Transport stuck on "polling"                         | Something blocks WebSockets (proxy/antivirus) | Still works, just slower. Try another network.                                                                                                         |

## 7. Project layout

```text
overclock-mall/
├── shared/   code used by BOTH sides: constants, message types, seeded RNG, pure logic
├── server/   Node.js + Socket.IO game server (the source of truth)
├── client/   Vite + Three.js browser game
├── tools/    helper scripts (e.g. evil-client.mjs for security testing)
└── docs/     architecture, security notes, phase guides and the devlog
```

Each phase has a guide in `docs/guides/` (setup, reasoning, test steps). Read `docs/ARCHITECTURE.md` for how the pieces fit together and `docs/SECURITY.md` for what the
server defends against. Game rules: `docs/FUSION.md` (fusion), `docs/COMBAT.md` (weapons and
gear), `docs/ROBOTS.md` (robots, their AI and the pathfinding).
