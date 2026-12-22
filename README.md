# Overclock Mall

![The atrium of the mall at night, seen from the first floor](docs/images/atrium.jpg)

A 3D multiplayer game for a **LAN party**, played in the browser. You and your friends are locked in a
giant electronics mall after closing time. Collect parts, throw 2 to 4 of them into a Fusion Workbench,
and get a random weapon, armor or gadget that nobody has ever had before. Fight rogue robots and each
other, eat samsa when it hurts, and have the most points when the mall closes.

- **2 to 4 players, up to 8**, on the same Wi-Fi. One laptop hosts, everyone else opens a link.
- **Nothing to install for your friends**, and no internet needed while you play.
- Everything is made from code: the mall, the characters, the sounds and the music.

## Screenshots

|                                                                                    |                                                                         |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| ![A legendary item comes out of the workbench](docs/images/fusion.jpg)             | ![The Janitor attacks with its mop](docs/images/janitor.jpg)            |
| **Fusion:** nobody knows what comes out, not even the server until the last moment | **The Janitor** guards the key to a secret room                         |
| ![Shashlik grill and plov center](docs/images/food-court.jpg)                      | ![The winners on the podium](docs/devlog/reference/phase-8-results.png) |
| **The food court:** plov, samsa, shashlik, lagman                                  | **The podium** after 10 or 15 minutes                                   |
| ![The full map with store names](docs/devlog/reference/phase-9-map.png)            | ![Four different characters](docs/devlog/reference/phase-7-styles.png)  |
| **69 stores** on four floors and a basement                                        | **Your own character**, designed in the lobby                           |

## Host a game in 5 minutes

Only the host does this. You need a Windows, Mac or Linux laptop.

**1. Install Node.js** (the LTS version; it must be 22.12 or newer) and Git. In PowerShell:

```powershell
winget install OpenJS.NodeJS.LTS
```

```powershell
winget install Git.Git
```

Then **close PowerShell and open it again**, so it finds the new programs. `node -v` should print
v22.12 or higher.

**2. Get the game** and its libraries (about 220 MB on disk):

```powershell
git clone -b phase-7-character-customization https://github.com/DovudSalimov668/Game.git overclock-mall
```

```powershell
cd overclock-mall
```

```powershell
npm install
```

**3. Start it:**

```powershell
npm run host
```

After about 10 seconds it prints an address and a QR code:

```text
  Players join at:
    http://192.168.1.42:3000   (Wi-Fi: Wi-Fi  <- give this one to your friends)
```

If Windows asks whether Node.js may use the network, tick **Private networks** and click Allow.

**4. Open the address** on your own laptop, and give it to everyone on the same Wi-Fi. Done. `Ctrl+C` in
PowerShell stops the server.

Can't they open the page? That's almost always the Windows firewall or the network type. The fix takes
one minute: [Windows network setup](#windows-network-setup-once-host-only).

## The LAN party, step by step

1. **Before your friends arrive:** do the steps above once, and the [Windows network
   setup](#windows-network-setup-once-host-only). Test with a second laptop if you can.
2. **Plug in the host laptop.** On battery, Windows slows down the processor, and everybody feels it.
3. Everybody joins the **same Wi-Fi**. University and café networks often block laptops from seeing each
   other. A phone hotspot works.
4. Everybody opens the address, picks a name and a color, and clicks **Customize character**.
5. The host picks the **mall seed** (any word; the same word always gives the same mall), 10 or 15
   minutes, and how strong the robots are. **Easy** is best for the first match.
6. Everybody clicks **Ready**, and the host clicks **Start match**. Late friends can still join.
7. New players get five short tips in their first match, so you don't have to explain anything.

Host commands in the chat (press Enter): `/end` ends the match, `/kick Name` removes a player.

## How to play

1. **Collect.** Parts glow on the shelves. The color is the rarity: gray Refurbished, green Stock, blue
   Overclocked, purple Prototype, orange Quantum.
2. **Fuse.** Bring 2 to 4 parts to a workbench (the pink ◆ on the map). WHAT you get is random. HOW
   STRONG it is depends on your parts. Fusing is loud: robots come to look.
3. **Wear it.** Open the backpack, double-click the item.
4. **Eat.** Chocolate milk heals, plov heals a lot but slowly, kompot makes you fast, green tea cools
   you down.
5. **Fight and explore.** Sealed boxes, elevators, two bosses in the basement, and a room that isn't on
   the map.

| Points    | For                                                                         |
| --------- | --------------------------------------------------------------------------- |
| 100       | knocking out a player (+50 if they had a streak of 3 or more)               |
| 10 to 150 | a robot (vacuum 10, drone 40, mannequin 60, Mall Cop Mech 120, Janitor 150) |
| 5 to 55   | a fusion, more for rarer results                                            |
| +200      | a legendary jackpot                                                         |
| 10 or 25  | finding a Prototype or Quantum part                                         |

Being knocked out costs no points, but you drop about 30% of your parts in a bag. Your gear and your
food stay with you, and you're back after 5 seconds.

## Controls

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
speed, volumes, tips, and every key above except Esc and F3. They're saved in your browser.

## Troubleshooting

### Friends can't open the page

Go through this list from the top. Replace `192.168.1.42` with your address.

**1. Is it the correct address?** Use the one marked **Wi-Fi** in the server's output. Addresses marked
"virtual/VPN" (VirtualBox, WSL, Hyper-V, a VPN) don't work for others. To look it up yourself:

```powershell
ipconfig
```

Find "Wireless LAN adapter Wi-Fi" and its "IPv4 Address". It usually starts with `192.168.` or `10.`.

**2. Does the server answer at all?** On the **host** laptop:

```powershell
Test-NetConnection 192.168.1.42 -Port 3000
```

`TcpTestSucceeded : True` means the server runs. `False` means it doesn't, or the address is wrong.

**3. Does the friend's laptop reach it?** Run the same command on the **friend's** laptop.

| Host  | Friend | What it means                                       | Fix                                                                                 |
| ----- | ------ | --------------------------------------------------- | ----------------------------------------------------------------------------------- |
| True  | True   | The connection is fine                              | Check the address in the browser: `http://`, not `https://`, and `:3000` at the end |
| True  | False  | Something in between blocks it                      | Steps 4 to 6                                                                        |
| False | False  | The server isn't running, or it's the wrong address | Look at the server window; step 1                                                   |

`ping 192.168.1.42` is a weaker test: Windows often ignores pings even when the game works. Trust
`Test-NetConnection`.

**4. Firewall or "Public" network.** The most common reason. Do the [Windows network
setup](#windows-network-setup-once-host-only) below.

**5. VPN.** A VPN on the host or on the friend's laptop can swallow local traffic. Disconnect it and try
again.

**6. The router keeps laptops apart.** Guest networks and many university networks do that on purpose
("AP isolation" or "client isolation"). You can't fix it on your laptop. Use another network: your home
Wi-Fi (not its guest network), a phone hotspot, or the hotspot of Windows (Settings → Network & internet
→ Mobile hotspot).

### Windows network setup (once, host only)

Open **PowerShell as Administrator** (Start menu → type "PowerShell" → right-click → "Run as
administrator").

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

### Lag: high ping, or you jump back while walking

Press **F3** and look at these lines:

| F3 shows                                  | What it means                     | Fix                                                                                                     |
| ----------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `ping` above 50 ms or jumping up and down | Weak or crowded Wi-Fi             | Move closer to the router, use its 5 GHz network, pause downloads. A cable for the host helps everyone. |
| `server tick` above 15 ms                 | The host laptop is too slow       | Plug it in. Windows Settings → System → Power → "Best performance". Close other programs.               |
| `KB/s in` above 60                        | Unusually much is happening       | Pick Easy or Normal robots, or fewer players. 20 to 30 is normal.                                       |
| `last fix` often above 10 cm              | The server corrects your position | Usually follows from one of the lines above                                                             |

### Low FPS

1. **Settings → Low.** It draws about half the pixels.
2. **Does the browser use the graphics card at all?** Open `chrome://gpu` (Edge: `edge://gpu`). "WebGL"
   must say "Hardware accelerated". If not: browser settings → System → turn on "Use graphics
   acceleration when available", and restart the browser.
3. **Laptops with two graphics cards** often give the browser the weak one. Windows Settings → System →
   Display → Graphics → add your browser → Options → **High performance**.
4. In F3, compare `frame` with `script`. If `script` is small and `frame` is large, the graphics card is
   the slow part (steps 1 to 3). If both are large, it's the processor: plug in the laptop and close
   other tabs.

### Everything else

| Problem                                                                          | Reason and fix                                                                                      |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| "Port 3000 is already in use"                                                    | An old server is still running. The message shows the two commands to find and stop it.             |
| "Version mismatch"                                                               | An old tab from before an update. Refresh with `Ctrl+F5`.                                           |
| No sound                                                                         | Browsers wait for a click. Click into the page, then check the volumes in the settings.             |
| Middle mouse does nothing on a touchpad                                          | Press **Z** to ping, or choose another key in the settings.                                         |
| `/give` says "Test cheats are off"                                               | They're for testing. Use `npm run dev`, or `$env:OVERCLOCK_CHEATS = "1"` before `npm run host`.     |
| "The game data has problems" at the start                                        | A mistake in a JSON file. The message names the entry. See [CONTENT.md](docs/CONTENT.md).           |
| `npm install` warns "Unsupported engine", or the build fails with strange errors | Node.js is too old (`node -v`). Run `winget upgrade OpenJS.NodeJS.LTS`, then open a new PowerShell. |

## Add your own content

Most of the game is data. Nothing has to be programmed to add:

| What                                             | Where                                       | Effort     |
| ------------------------------------------------ | ------------------------------------------- | ---------- |
| A part, a food, a store name, a brand, an affix  | one entry in `shared/src/data/*.json`       | 2 minutes  |
| A weapon, a gadget, a legendary item             | two entries: what it is, and how it behaves | 5 minutes  |
| Stronger or weaker robots, more or fewer of them | numbers in `robots.json`                    | 1 minute   |
| A hairstyle, a new 3D shape                      | a few lines of TypeScript                   | 15 minutes |

If something is missing or misspelled, the server doesn't start and tells you which entry is wrong.
Step by step, with examples you can copy: **[docs/CONTENT.md](docs/CONTENT.md)**.

## How it works

```text
 Friend's laptop                          Host laptop
┌─────────────────────────────┐  Wi-Fi  ┌──────────────────────────────────────┐
│ Browser                     │ ──────► │ Node.js server, port 3000            │
│  client/  draws and predicts│ inputs  │  server/  decides everything:        │
│  shared/  the same rules    │ ◄────── │   movement, hits, loot, fusion, score│
└─────────────────────────────┘ 20 snap-│  shared/  the same rules             │
                                shots/s └──────────────────────────────────────┘
```

- **The server decides.** Browsers send what you press, never "I hit him" or "I have a Quantum chip".
  That's also the core of the cheat protection.
- **The mall is a seed.** The server sends one word, and every browser builds exactly the same mall.
- **No waiting for the server.** Your browser moves you at once with the same code the server uses, and
  corrects itself if they disagree. Other players are drawn 100 ms in the past, so they move smoothly.

| Folder    | Contents                                                            |
| --------- | ------------------------------------------------------------------- |
| `shared/` | Rules, data and the mall generator. Used by both sides.             |
| `server/` | Node.js, Express and Socket.IO. The source of truth.                |
| `client/` | Three.js, the HUD, sound. Built with Vite.                          |
| `tools/`  | `evil-client.mjs`: attacks your own server and shows that it holds. |
| `docs/`   | Everything below.                                                   |

| Read this                                                                             | To learn about                                            |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md)                                               | How the pieces fit together                               |
| [NETCODE.md](docs/NETCODE.md)                                                         | Prediction, interpolation, messages, bandwidth            |
| [SECURITY.md](docs/SECURITY.md)                                                       | Which cheats are stopped, how, and which aren't           |
| [FUSION.md](docs/FUSION.md), [COMBAT.md](docs/COMBAT.md), [ROBOTS.md](docs/ROBOTS.md) | The rules and formulas                                    |
| [CONTENT.md](docs/CONTENT.md)                                                         | Adding your own things                                    |
| [guides/](docs/guides), [devlog/](docs/devlog)                                        | How it was built, phase by phase, with problems and fixes |

## Commands for developers

| Command              | What it does                                                                                                         |
| -------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `npm run host`       | Builds everything and serves the game on port 3000                                                                   |
| `npm start`          | The same without building again                                                                                      |
| `npm run dev`        | Development: restarts and reloads by itself. Open `http://localhost:5173`. Test cheats are on (`/help` in the chat). |
| `npm run check`      | Types, lint, formatting and all tests                                                                                |
| `npm test`           | Only the tests                                                                                                       |
| `npm run bots -- 4`  | Four fake players. Add `--fight` to make them fight, `--url http://IP:3000` for another laptop.                      |
| `npm run fusion-sim` | 10,000 fusions, to check the balance                                                                                 |

`?name=Dovud` at the end of the address gives a tab its own name and character, so you can test with
several tabs. `$env:MALL_SEED = "samsa"` sets the seed the lobby starts with.

## Ideas for later

Nothing here is promised. The first three are other game modes from the original plan.

- A team mode, 2 against 2, with teammates on the map.
- A survival mode: everybody together against waves of robots.
- A battle royale, where one store after another closes its shutters.
- Lag compensation: the server checks a shot against what the shooter saw. It makes weak Wi-Fi fairer.
- Send only nearby loot to each browser. Today a modified browser could show all of it
  ([SECURITY.md](docs/SECURITY.md)).
- A room password, for networks with strangers.
- Gamepad support, and bigger text for people who sit far from the screen.
- Other languages, starting with Tajik, Russian and Uzbek.
- A statistics page that remembers wins, jackpots and samsas over many evenings.
- A weekly seed that everybody plays, with a high score table.
- More places: a cinema, a roof with solar panels, a metro station.
- A small Unity version that reads the same data files.
