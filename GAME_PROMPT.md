# OVERCLOCK MALL: Full Build Spec for Claude Code

> **How to use this file:** Put it in an empty project folder, start Claude Code there, and say:
> *"Read GAME_PROMPT.md completely. Then do Phase 0 only and stop."*

---

## 0. Who I am and how I want you to work with me

I'm a 3rd-year computer science / cyber security student. I know C#, Java, JavaScript, HTML/CSS, and a bit of ASP.NET. I'm **not** experienced with Three.js, game netcode or TypeScript game architecture. **You write the code; I learn by reading your explanations and testing each phase.**

> ## ⚠️ RULE #1: YOU MUST WRITE ALL THE CODE
> - **You (Claude Code) write 100% of the code**: every file, every function, every JSON data file, every test, every config and every script. Create and edit the files yourself, directly in the project.
> - **Never** ask me to write, finish or fill in any code myself. **Never** say "implement this part yourself", "left as an exercise" or "add your logic here".
> - **No placeholders.** No `// TODO`, no `// ...rest of code`, no empty stub functions, no "similar to above", no fake/mock logic standing in for a real feature. Every feature in a phase must be fully implemented and working when you say the phase is done.
> - **Write complete data files.** If the spec says 30+ parts, 40+ item bases, 25+ affixes or 12+ jackpots, write ALL of them out in full, not 3 examples and "add more later".
> - **Run the commands yourself** when you can (`npm install`, `npm run build`, `npm test`, linting) and **fix every error and failing test yourself** before telling me a phase is finished. My only jobs are: start the game, test it in the browser (and on a second laptop), and tell you what I see.
> - If a file is too big for one step, split it across several steps, but finish all of it before ending the phase.
> - If you truly can't do something (e.g. it needs a click in Windows settings), tell me the exact steps, but code is never one of those things.

Rules for how you work:

1. **Work phase by phase** (Section 14). At the end of each phase, **stop** and wait for me to test and say "next".
2. **Before writing code in each phase**, give me a short plan:
   - which files you will create or change, and why
   - which libraries you will use, why you picked them, and what the alternatives were
3. **Explain the reasoning**, the way a senior dev teaches a junior. Example: "We use client-side prediction here because otherwise your own movement would feel laggy by one round trip."
4. **Give exact commands** for everything (install, run, build, test) and say which terminal/folder to run them from. I'm on **Windows** (PowerShell), so give Windows-compatible commands.
5. **Tell me how to test each phase manually**, step by step, including testing with 2+ browser tabs and with a second device on the same Wi-Fi.
6. At the end of each phase:
   - suggest a **git commit message**
   - write a short devlog entry in `docs/devlog/phase-N.md`: what was built, key concepts learned, problems hit, and **what to screenshot** for my portfolio (save screenshots to `docs/devlog/screenshots/phase-N-*.png`)
7. If something in this spec is unclear, contradictory or a bad idea technically, **say so and suggest a better option** instead of silently guessing.
8. Write clean, commented TypeScript. Comments should explain *why*, not restate the code.

---

## 0.5 Locked design decisions (I already chose these, so don't change them without asking)

| Topic | Decision |
|---|---|
| **Main mode** | **PvPvE free-for-all, "Mall Mayhem":** everyone scavenges, robots attack everyone, and players can also fight each other. This is the ONLY mode to build in the main phases. |
| **Camera** | First-person and third-person with a toggle (**V**). Third person is over-the-shoulder. |
| **Art style** | Low-poly "toy" style: colorful, clean, built from code. |
| **Session** | **10–15 minute rounds** (host picks the length). Fresh start every match, no persistent progress. |
| **Players / devices** | Usually **2–4 players**, **laptops only** (keyboard + mouse). The code should still work with up to 8. **No touch/phone controls.** |
| **Fusion** | **Fully random**: ANY combination of 2–4 parts makes *something*, and results are wild and unpredictable. No recipe book. See Section 8. |
| **Food** | Chocolate milk + protein bars + **Central Asian food** (samsa, non, plov, kompot, green tea, etc.). No Western snack food. See 7.3. |
| **Death** | **Respawn after 5 s** at a random safe spawn point. You **drop some of your loot** (about 30% of backpack parts) in a loot bag others can grab. Equipped items and hotbar are kept. |

---

## 1. Game concept (the pitch)

**OVERCLOCK MALL** is a **3D, first/third-person, browser-based multiplayer scavenger-crafting-combat game** for **2–4 players (up to 8 supported) on the same local Wi-Fi network (LAN)**, played on laptops.

All players spawn inside a **gigantic, multi-floor electronics megamall** after closing time. The mall is full of stores selling computer parts, phones, solar equipment, appliances and gadgets. Players:

1. **Explore** the mall and **scavenge electronic parts**: CPUs, GPUs, RAM, PSUs, motherboards, SSDs, cooling fans, capacitors, batteries, PV (solar) panels, inverters, copper wire, magnets, lasers, motors, antennas and more.
2. **Fuse** any 2–4 parts at **Fusion Workbenches** into a **random, unique weapon, armor piece, gadget or piece of equipment**. You never know exactly what you'll get. Better parts give stronger results, and every fused item is one of a kind.
3. **Find food and drinks** (chocolate milk, protein bars, samsa, plov, non, kompot, green tea, etc.) for **healing and buffs**.
4. **Fight** rogue mall robots (PvE) **and** each other (PvP) at the same time, in one free-for-all.
5. Look good doing it: **customizable characters** with their **name shown above their head**.

Tone: fun, colorful, slightly absurd and tech-humor heavy (item names like "Memory Leak Grenade", "Thermal Throttle Hammer", "Blue Screen Bomb").

---

## 2. Hard technical requirements

| Requirement | Detail |
|---|---|
| Platform | Runs in a modern desktop browser (Chrome, Edge, Firefox) on **laptops/PCs with keyboard + mouse**. No install for players. No phone support needed. |
| Networking | One player (the **host**) runs a Node.js server on their laptop. Everyone else on the same Wi-Fi opens `http://<host-LAN-IP>:3000` in a browser. **No internet or cloud services needed during play.** |
| Players | Usually 2–4 players; must still work with up to 8. |
| Performance | 60 FPS target with 4 players on a mid-range laptop with integrated graphics at 1080p. Must stay playable (30+ FPS) on weak laptops via a "Low" graphics preset. |
| Assets | **No paid or copyrighted assets.** Build the mall, characters, items and props **procedurally from code** (primitives, extrusions, canvas textures). CC0 assets are allowed later as an optional upgrade, but the game must work fully without them. |
| Branding | **No real brand names or logos** (no real GPU/CPU/phone brands). Invent fictional brands (e.g. *Voltrix, Corecraft, Siliqon, Heliox Solar, ByteForge, Nimbus Mobile*). |
| Language | TypeScript everywhere (client, server, shared). `strict: true`. No `any` without a comment justifying it. |
| Server authority | The **server is the source of truth** for positions, health, inventory, loot, fusion and damage. Clients send **inputs/requests**, never "I now have this item" or "I hit him for 50". |

---

## 3. Tech stack (use this unless you give me a strong reason not to)

Explain each choice to me briefly when you set it up.

- **Client rendering:** [Three.js](https://threejs.org/), the most popular WebGL library, with lots of documentation and examples.
- **Client build tool:** **Vite** (fast dev server, hot reload, simple TypeScript support).
- **Server:** **Node.js (LTS)** + **TypeScript** (run with `tsx` in dev).
- **Realtime networking:** **Socket.IO** (rooms, auto-reconnect, events). If you think raw `ws` + a binary protocol is clearly better, explain the tradeoff and ask me first.
- **Shared code:** a `shared/` package used by both client and server for types, constants, item data, fusion tables and **pure game logic** (fusion, damage formulas, inventory rules) so the logic is identical on both sides.
- **Monorepo:** npm workspaces (`client`, `server`, `shared`).
- **Physics/collision:** **custom, simple collision**: capsule (player) vs axis-aligned boxes (walls, shelves, floors) plus ramps for escalators. Shared between client (prediction) and server (authority). Do NOT pull in a heavy physics engine unless you justify it.
- **UI/HUD:** plain HTML/CSS overlay on top of the canvas (no React needed). If you think a tiny UI library helps, explain why.
- **Name tags:** `CSS2DRenderer` or a canvas-texture `Sprite`. Pick one, explain why, and keep tags readable at distance and hidden behind walls.
- **Audio:** Web Audio API with **procedurally generated sound effects** (beeps, zaps, hums, footsteps) so we don't need audio files.
- **Testing:** **Vitest** for unit tests of shared logic.
- **Lint/format:** ESLint + Prettier.

---

## 4. Project structure

Create something like this (adjust if you have a better idea, but explain):

```
overclock-mall/
├── package.json              # npm workspaces root + top-level scripts
├── tsconfig.base.json
├── README.md                 # how to install, run, host a LAN game, troubleshoot
├── GAME_PROMPT.md            # this file
├── docs/
│   ├── ARCHITECTURE.md       # diagrams/explanations of client/server/netcode
│   ├── NETCODE.md            # message protocol, tick rates, prediction explained
│   ├── FUSION.md             # how random fusion works + how to add item bases/affixes
│   └── devlog/
│       ├── phase-0.md ...
│       └── screenshots/
├── shared/
│   └── src/
│       ├── constants.ts      # tick rates, speeds, limits
│       ├── types/            # Player, Item, Entity, Messages...
│       ├── data/
│       │   ├── parts.json         # all scavengeable parts
│       │   ├── consumables.json   # food/drink
│       │   ├── fusionTables.json  # random fusion: item bases, category weights, name parts
│       │   ├── jackpots.json      # rare legendary results
│       │   ├── affixes.json       # prefixes/suffixes for unique items
│       │   └── enemies.json
│       ├── logic/
│       │   ├── fusion.ts      # PURE function: (parts, rng) → item out
│       │   ├── inventory.ts
│       │   ├── combat.ts
│       │   ├── buffs.ts
│       │   └── movement.ts    # shared movement + collision step
│       ├── rng.ts             # seeded RNG (e.g. mulberry32)
│       └── mallgen/           # seeded procedural mall layout (shared so client can rebuild visuals from seed)
├── server/
│   └── src/
│       ├── index.ts           # HTTP + Socket.IO, serves built client, prints LAN IPs
│       ├── Game.ts            # main loop, tick
│       ├── Room.ts            # lobby/match state
│       ├── systems/           # movement, loot, fusion, combat, ai, buffs, zone
│       ├── ai/                # enemy state machines + pathfinding
│       ├── admin.ts           # host-only debug commands
│       └── validation.ts      # input validation, rate limiting, sanitizing
└── client/
    ├── index.html
    └── src/
        ├── main.ts
        ├── net/               # socket client, prediction, interpolation
        ├── render/            # scene, mall builder, lighting, LOD, effects
        ├── player/            # controls, camera, character model builder
        ├── ui/                # HUD, inventory, fusion screen, lobby, customizer, chat, scoreboard, minimap
        ├── audio/
        └── debug/             # F3 overlay
```

---

## 5. Networking design (explain all of this to me as you build it)

### 5.1 Connection flow
1. Host runs `npm run host` → server builds/serves the client and **prints all LAN IP addresses** in the console, e.g. `Players join at: http://192.168.1.42:3000`, **plus a QR code in the terminal** (e.g. `qrcode-terminal`).
2. Players open the URL → **Lobby screen**: enter name, customize character, pick color → "Ready".
3. Host sees all players in the lobby, picks the **mall seed**, **match length (10 or 15 min)** and **robot difficulty**, then presses **Start**.
4. Late joiners can join a match in progress as long as it's below the max player count.

### 5.2 Tick model
- Server simulation tick: **30 Hz**.
- Server → client snapshots: **20 Hz**, containing only entities near that player (**interest management** by distance/floor).
- Client → server inputs: every client frame batched to ~30 Hz: `{ seq, dt, moveX, moveZ, yaw, pitch, buttons(bitmask) }`.

### 5.3 Smoothness techniques
- **Client-side prediction** for the local player using the **shared** movement code, plus **server reconciliation** (replay unacknowledged inputs after each snapshot).
- **Entity interpolation** for other players/enemies (render ~100 ms in the past, lerp between snapshots).
- Snap correction if the error is big; smooth correction if small.
- Lag compensation for hitscan is optional (LAN latency is low). Mention it in NETCODE.md as a future improvement.

### 5.4 Message protocol
Define all messages as TypeScript types in `shared/types/messages.ts`. Examples:
- C→S: `join`, `input`, `pickup`, `drop`, `equip`, `useItem`, `fuseRequest`, `chat`, `customizeUpdate`, `adminCommand`
- Note: the fusion RNG runs **only on the server**, so a client can't predict or reroll results.
- S→C: `welcome` (your id, mall seed, config), `snapshot`, `inventoryUpdate`, `fuseResult`, `damage`, `killfeed`, `chat`, `matchState`, `error`

### 5.5 Security and validation (important: I'm studying cyber security, so explain these)
- Validate **every** client message: types, ranges, lengths (use a schema lib like `zod`, or hand-written validators).
- **Never trust the client** about position jumps, pickup distance, cooldowns, inventory contents or damage.
- Rate-limit chat and actions per socket.
- Sanitize names and chat (max 16 chars for names, strip HTML, never use `innerHTML` with user text).
- Admin commands only work from the host socket (the first player, or whoever connects from `localhost`).
- Add a short `docs/SECURITY.md` listing the cheats this design prevents and the ones it doesn't.

---

## 6. The mall (world design)

### 6.1 Size and structure
- **Procedurally generated from a seed** (same seed → same mall on every client; the server sends only the seed + dynamic state).
- **4 floors** + **underground parking/warehouse level**. Roughly **200 m × 120 m** per floor (tune for performance).
- **Central atrium** with a giant **glass skylight** going through all floors (this matters for solar items, see 7.4).
- **Escalators** (walkable ramps), **stairwells**, and **elevators** (a platform that moves between floors on a timer, synced by the server).
- Wide corridors, store fronts with **glass windows**, **roll-down shutters**, kiosks in the corridors, benches, planters, fountains, info boards, neon signs.

### 6.2 Store zones (each has its own loot table and look)
| Zone | Look | Main loot |
|---|---|---|
| **PC Components Superstore** | Blue neon, long shelves, display PCs | CPU, GPU, RAM, motherboard, PSU, SSD, fans, thermal paste |
| **Mobile & Gadgets** | White, clean, glass tables | Batteries, screens, antennas, cameras, chips |
| **Solar & Energy Center** | Green/yellow, panels on walls | PV panels, PV cells, inverters, charge controllers, batteries |
| **Home Appliances** | Big boxes, fridges, washers | Motors, magnets, compressors, heating coils |
| **Electronics Repair Shop** | Cluttered workbenches | Capacitors, resistors, copper wire, soldering iron, circuit boards |
| **Gaming Arcade** | Dark, colorful lights | Controllers, laser diodes, speakers, LED strips |
| **Audio & Hi-Fi** | Speakers everywhere | Speakers, amplifiers, subwoofers |
| **Drone & Robotics Store** | Industrial | Servo motors, propellers, sensors, microcontrollers |
| **Food Court** (Central Asian) | Warm lights, a **tandoor** oven for samsa and non, a giant **kazan** of plov, chaikhana-style tea corner with low tables (tapchan) | Samsa, non, plov, lagman, shashlik, green tea |
| **Supermarket corner** | Fridges, aisles | Chocolate milk, protein bars, kompot, ayran, halva, navvot |
| **Warehouse / Loading Dock** (basement) | Dim, pallets, forklifts | Bulk/rare parts, high danger, guarded by enemies |
| **Server Room** (secret, hidden) | Dark, blinking racks | Legendary parts; needs a found keycard to open |

### 6.3 Visual style
- Stylized low-poly / clean "toy-like" look with strong colors and **emissive neon signs** (store names drawn on canvas textures with fictional names like "ByteForge PC", "Heliox Solar Center", "Nimbus Mobile").
- Lighting: hemisphere light + a few directional/point lights; emissive materials for neon; light **fog** so the far end of the mall fades out (hides draw distance).
- After-hours mood: some lights flicker, emergency lights in the basement.

### 6.4 Performance techniques (explain each)
- `InstancedMesh` for repeated props (shelves, boxes, lights, tiles, chairs).
- Merge static geometry per store/floor with `BufferGeometryUtils.mergeGeometries`.
- Frustum culling + **floor-based culling** (don't render floors far above/below the player).
- Simple LOD for props; limit real-time shadows (one shadow-casting light, or none on Low).
- Graphics presets: **Low / Medium / High** (shadows, resolution scale, draw distance, particle count).

### 6.5 Loot spawning
- Loot **spawn points on shelves, counters, bins and boxes** inside stores, chosen by the seed.
- Server controls spawning and **respawn timers** per spot. Rarer items respawn more slowly.
- Items appear as small glowing 3D models on the shelf with a **rarity-colored light beam/outline**, and a tooltip on hover/aim at short range.
- Some loot is inside **"Sealed Boxes"**: hold E for 2 seconds to open (noise alerts enemies).

---

## 7. Items

### 7.1 Rarity tiers (the theme matters)
| Tier | Name | Color | Drop weight |
|---|---|---|---|
| 1 | **Refurbished** | Gray | very common |
| 2 | **Stock** | Green | common |
| 3 | **Overclocked** | Blue | uncommon |
| 4 | **Prototype** | Purple | rare |
| 5 | **Quantum** | Orange/gold, animated glow | very rare |

### 7.2 Parts (scavengeable components)
Each part has: `id, name, category, tags[], tier, brand (fictional), quality (0–100, random per drop), stats{ power, heat, efficiency, capacity, conductivity… }, weight, icon/model descriptor, flavorText`.

Include **at least 30 part types**, for example:
- **Compute:** CPU, GPU, RAM stick, Motherboard, SSD, HDD, Microcontroller, Quantum Chip (Quantum tier only)
- **Power:** PSU, Battery cell, Power bank, Capacitor, Supercapacitor, Transformer
- **Solar (PV):** PV cell, PV panel, Inverter, Charge controller, MPPT module
- **Thermal:** Cooling fan, Heatsink, Thermal paste, Liquid cooler, Compressor
- **Electromagnetic:** Magnet, Copper wire coil, Electric motor, Servo motor, Solenoid
- **Optics/Signal:** Laser diode, LED strip, Lens, Antenna, Wi-Fi router board, Camera module
- **Structural:** PC case panel, Aluminum frame, Tempered glass, Carbon fiber sheet
- **Special/Story:** Server Room Keycard, Mysterious Golden Cable, Cursed USB Stick

Tags describe each part and give a small optional flavor bias in random fusion (e.g. `compute`, `power`, `solar`, `thermal`, `magnetic`, `optic`, `signal`, `structural`).

### 7.3 Consumables (healing and buffs)
Put these in `consumables.json` and tune the numbers. Give each a simple low-poly model (e.g. samsa = a golden triangle, non = a round flat bread with a stamped pattern in the center, plov = a bowl with a yellow-orange mound, kompot = a glass jar with fruit).

| Item | Where | Effect |
|---|---|---|
| **Chocolate Milk** | Supermarket | Heals 40 HP over 4 s. The iconic healing item. |
| **Protein Bar** | Supermarket | +20 HP instantly and +25 max HP for 90 s. |
| **Non** (round bread) | Food court tandoor, supermarket | Fast small heal: 15 HP in 0.5 s. Stacks up to 5 in one hotbar slot. |
| **Samsa** | Food court tandoor | Heals 45 HP, 1.5 s to eat. The most common food-court heal. |
| **Plov** | Food court (big kazan) | Big heal: 80 HP + 15% damage resistance for 30 s, but a **3 s channel** where you're slowed. Rare. |
| **Lagman** | Food court | Heals 35 HP + 20% stamina regen for 30 s. |
| **Shashlik** | Food court grill | +15% damage for 30 s + 20 HP. |
| **Kompot** | Supermarket fridge | +30% move speed for 20 s (no crash). |
| **Green Tea** | Chaikhana corner | Removes negative effects (slow, burn, EMP) + 40% faster fusion and weapon cooldowns for 45 s. |
| **Ayran** | Supermarket fridge | Instantly clears all weapon **heat** + 10 HP. |
| **Halva** | Supermarket | Refills 50% of your energy bar. |
| **Navvot** (crystal sugar) | Supermarket, rare | +energy regen for 30 s. |
| **Golden Chocolate Milk** (Quantum) | Very rare, anywhere | Full heal + 10 s regeneration + one self-revive charge. |

Eating/drinking has short animations, sounds and a progress bar; taking damage interrupts channeled items. Food spawns respawn faster than parts so fights don't stall.

### 7.4 Fused items (results)
Equipment **slots:** Head, Chest, Legs, Back, Weapon 1, Weapon 2, Gadget 1, Gadget 2.

Categories:
- **Ranged weapons:** beam rifles, railguns, laser pistols, taser whips, drone launchers, EMP launchers.
- **Melee weapons:** hammers, maces, energy blades, shock batons.
- **Armor:** helmets, chestplates, leg armor, shields.
- **Back equipment:** jetpacks/hover packs (short glide), solar wings, battery backpacks.
- **Gadgets:** grenades, turrets, scanners, decoys, teleporters, revive kits.

Shared mechanics that make the parts matter:
- **Heat:** weapons build heat when used; overheating locks them for a few seconds. *Thermal* parts reduce heat.
- **Energy:** gadgets/energy weapons use an energy bar. *Power* parts increase capacity.
- **Solar charging:** items made with *solar* parts **recharge faster under the atrium skylight** and near store lighting, and slower in the dark basement. This is the PV parts' special identity.

---

## 8. Fusion system: FULLY RANDOM (the core feature, so design it carefully)

The idea: **any 2–4 parts can be fused, and you always get something, but you never know exactly what.** It's like opening a loot box you built yourself. There are **no recipes to learn**. The fun comes from surprise, gambling with your best parts, and showing off a crazy result.

Important design rule so collecting still matters: **WHAT you get is random, but HOW STRONG it is depends on the parts you put in.** Feeding in Quantum parts should feel very different from feeding in Refurbished junk.

### 8.1 Where and how
- **Fusion Workbenches** are placed around the mall (in repair shops, the atrium and the basement). Walk up and press **F** to open the **Fusion UI**.
- Drag **2–4 parts** (any parts, any mix) into the slots. The UI shows only:
  - the **power estimate** (e.g. "Power: ★★★☆☆", based on input tiers/quality)
  - fun "risk" text (e.g. "Unstable mix! Results unpredictable…")
  - **not** the result.
- Press **FUSE** → a 3–6 s channel with a **slot-machine style reveal**: sparks, the workbench spins through random item silhouettes, then stops on the result with a rarity-colored flash and sound. Taking damage cancels it and the parts are kept.
- Fusing is noisy: nearby robots and players hear it (shown on the minimap as a pulse for 3 s). This adds risk.

### 8.2 How the server generates a result (shared pure function `fuse(parts, rng)`)
The RNG is **created on the server** for every fusion (crypto-random seed), then passed into the pure function. Explain why: it keeps `fuse()` testable (tests pass in a fixed-seed RNG) while players can't predict or reroll results.

Steps:
1. **Power score** = combines input tiers, quality and number of parts (4 parts > 2 parts). This drives everything below.
2. **Output tier** = random roll weighted by power score. Low power can still rarely roll high (jackpot feeling), and high power can rarely roll low (pain).
3. **Category roll** (completely random, equal-ish weights): ranged weapon, melee weapon, armor (head/chest/legs), back equipment, gadget, consumable-maker, or **junk**.
   - Optional light "flavor" bias: each part's tags add a *small* weight (e.g. +10%) toward related categories (thermal → armor, optic → ranged), so results feel loosely connected to the parts. Keep it small; results must still feel random. Make the bias strength a single constant I can set to 0.
4. **Item base roll**: pick a random base from the category in `fusionTables.json`. Need **at least 40 item bases** in total, for example:
   - Ranged: Beam Rifle, Laser Pistol, Railgun, Taser Whip, Drone Launcher, EMP Launcher, Capacitor Shotgun, Disk Thrower (throws spinning CDs), Spark Minigun, Antenna Bow
   - Melee: Heatsink Hammer, Keyboard Mace, Cable Whip, Energy Blade, Shock Baton, Motherboard Axe
   - Armor: Motherboard Plate, PC-Case Helmet, Solar Shield, Fan-Cooled Vest, Copper Coil Greaves, Tempered Glass Visor
   - Back: Fan-Jet Hover Pack, Solar Wings, Battery Backpack, Spare Arm (auto-swing)
   - Gadgets: Memory Leak Grenade, EMP Grenade, Wi-Fi Scanner (shows loot through walls), Hologram Decoy, Mini Turret, Router Teleporter (2 portals), Robo-Vacuum Buddy, Smoke Bomb (burnt capacitor smoke), Revive Power Bank
   - Consumable-makers: a "Samovar" or "Tandoor Module" that produces a food item every 60 s
   - Junk (~8% chance): **E-Waste Blob** (throwable, tiny damage), Tangled Cable Ball, Dead Pixel. Funny, but never a total loss: junk can be **re-fused** as a "booster" part that adds power.
5. **Stats** = the base's stat ranges, scaled by tier + power score, with random spread (±15%).
6. **Random affixes**: 0–3 based on tier, from `affixes.json`, e.g. *"Overvolted" (+15% damage, +10% heat)*, *"Liquid-Cooled" (−30% heat)*, *"of Infinite Bandwidth" (+fire rate)*, *"of the Blue Screen" (hits can briefly freeze enemy HUD)*, *"Solar-Kissed" (recharges in light)*, *"Buggy" (random funny side effect, e.g. shoots confetti sometimes)*. Include **at least 25 affixes**, some positive, some mixed, a few cursed.
7. **Generated name**: `[Prefix affix] [Random fictional brand] [Base Name] [Suffix affix]`, e.g. *"Overvolted Voltrix Beam Rifle of Thermal Throttling"*.
8. **Serial number + unique id**, shown in the tooltip along with the list of parts that were fused (flavor + debugging).

### 8.3 Jackpots: legendary unique items (random, very rare)
Instead of secret recipes, **legendary uniques are rare random jackpots**. The chance goes up with power score (e.g. 0.5% with junk parts, ~5% with four Quantum parts). Each has a hand-designed special mechanic. Put them in `jackpots.json`, at least 12, for example:
- **SLI Apocalypse**: twin-beam cannon
- **The Memory Leak**: grenade that leaves a growing slowing puddle
- **Blue Screen Bomb**: EMP that disables enemy gadgets and HUD for 3 s
- **Helios Aegis**: shield that gets stronger in light
- **Gauss-Mart Railgun**: long-range piercing shot with charge-up
- **Thermal Throttle Hammer**: hits apply overheat (slow)
- **Router of Teleportation**: place 2 portals
- **Roomba Commander**: deploys friendly robot vacuums
- **Laser Pointer of Doom**: precise sniper laser
- **Golden Kazan**: a back item that drops a free plov every 45 s
- **Quantum Tandoor**: gadget that launches hot samsa projectiles (damage + heals allies it hits, which is funny in FFA)
- **The Ctrl+Z**: once per life, rewind your position and HP by 5 seconds

A jackpot triggers a **global announcement** with a special sound: *"Dovud fused SLI APOCALYPSE!"* plus a short golden beam over the workbench that everyone in the mall can see (risky, because now everyone knows where you are).

### 8.4 Collection log (replaces a recipe codex)
- Press **C** to see every item base and jackpot you've ever gotten (gray silhouettes for undiscovered ones), saved in `localStorage`. This gives long-term "gotta collect them all" motivation without changing the random fusion.

### 8.5 Other item actions
- **Disassemble** a fused item at a workbench → get back 1–2 random parts (lower quality).
- **Re-roll affixes**: put a fused item + 1 part into the workbench to reroll its affixes only (costs the part).
- **Drop** items (Q) → they appear in the world for anyone to grab.
- **Inspect** (hover) → full tooltip: stats, affixes, serial number, the parts used.

### 8.6 Tests for fusion (required)
Vitest tests for `fuse()` with a fixed-seed RNG:
- same seed + same parts → identical result (determinism)
- every valid 2–4 part combo returns a valid item (fuzz test with 10,000 random combos: no crashes, stats within bounds, name not empty)
- higher power score → higher average tier (statistical test over many rolls)
- jackpot rate roughly matches the configured percentages
- invalid input (1 part, 5 parts, duplicate ids, unknown part) is rejected

Also make a small dev script, `npm run fusion-sim`, that simulates 10,000 fusions and prints the distribution of tiers, categories and jackpots so I can balance the numbers.

## 9. Inventory and controls

### 9.1 Inventory
- **Weight-based backpack** (e.g. 30 kg; parts have weights) + equipment slots + a **hotbar of 5** for consumables/gadgets.
- Inventory screen (**Tab**): grid, drag & drop, sort by type/tier, rarity-colored borders, tooltips, compare with equipped.
- Backpack expansion equipment can be fused from case panels/frames.

### 9.2 Controls (desktop)
| Key | Action |
|---|---|
| W A S D | Move |
| Mouse | Look (Pointer Lock) |
| Space | Jump |
| Shift | Sprint (stamina) |
| Ctrl / C-hold option | Crouch (quieter, smaller hitbox) |
| E | Pick up / interact / hold to open boxes |
| F | Open Fusion Workbench (when near) |
| Tab | Inventory |
| C | Collection log |
| 1–5 | Hotbar |
| Q | Drop |
| Left / Right Mouse | Use weapon / alt fire or aim |
| R | Vent heat (manual cooldown) |
| V | Toggle first-person / third-person (over-the-shoulder) |
| M | Full map |
| Enter | Chat |
| Hold Shift+Tab or ` | Scoreboard |
| F3 | Debug overlay |
| Esc | Menu / settings |

- **Key rebinding** in settings, plus mouse sensitivity, FOV, volume and graphics preset.

---

## 10. Characters and customization

### 10.1 Character model
- Built **procedurally from primitives** (capsules/boxes/spheres), stylized like toy figures.
- Customizable parts:
  - body type (slim / normal / bulky), height slider
  - skin tone palette
  - hairstyle (several options built from shapes) + hair color
  - face: eyes, mouth styles (canvas texture on the head)
  - outfit: shirt, pants, shoes, with color pickers
  - accessories: caps, headphones, VR goggles, backpack, glasses, scarf
- **Equipped armor and weapons are visible** on the character (helmet replaces hat, weapon held in hand, jetpack on back).
- Simple procedural animations: idle bob, walk/run cycle (swinging limbs), jump, eat/drink, fuse (hands working), hit reaction, knocked down.

### 10.2 Name tag above the head
- Shows **player name**, a small **health bar**, and an icon for team/status (e.g. "fusing…", "eating…").
- Faces the camera (billboard), scales so it's readable at distance, fades with distance, **hidden when behind walls** (occlusion check or raycast at low frequency), and not shown for your own character in first person.
- Name color = player's chosen accent color.

### 10.3 Customizer screen
- In the lobby: a rotating 3D preview of your character, live updates, a "Randomize" button, saved to `localStorage`, and sent to the server (validated) so everyone sees it.

---

## 11. Enemies (PvE): rogue mall robots

Server-side AI with a simple **state machine** (Idle → Patrol → Alert → Chase → Attack → Return) and **pathfinding** on a per-floor grid/navmesh with escalator/stair links (A*). Explain the pathfinding approach.

| Enemy | Behavior |
|---|---|
| **Robo-Vacuum Swarm** | Small, fast, in groups, nibble damage; attracted by noise. |
| **Security Drone** | Flies along patrol routes, shines a spotlight cone; if you're seen, it alerts nearby enemies and shoots tasers. |
| **Display Mannequin Bot** | Frozen when you look at it, moves when you don't (creepy fun). |
| **Mall Cop Mech** (mini-boss) | Slow, tanky, charges; guards the warehouse; drops Prototype/Quantum parts. |
| **The Janitor Unit** (boss, basement) | Big boss guarding the Server Room keycard, with phases. |

Enemies drop parts. Their density scales with player count. Make the AI cheap (update far enemies less often).

---

## 12. Game mode: "Mall Mayhem" (PvPvE free-for-all)

This is the **only** mode to build in the main phases.

- **Round length:** 10 or 15 minutes (host picks in the lobby). A big countdown timer at the top; the mall PA announces "5 minutes until closing!", "1 minute!".
- **Everyone vs everyone + robots:** players scavenge, fuse and fight both robots and each other.
- **Scoring** (show live on the scoreboard):
  - player kill: +100 (+50 bonus for ending someone's 3+ kill streak)
  - robot kill: +10 to +150 depending on type (bosses are worth a lot)
  - fusion: +5 per fusion, +tier bonus, **+200 for a jackpot**
  - picking up Prototype/Quantum parts: small bonus
  - death: −0 points (no penalty), but you lose loot (below)
- **Death and respawn:**
  - Respawn after **5 s** at a random spawn point far from your killer and away from enemies.
  - You **drop ~30% of your backpack parts** (random selection, rounded up) in a glowing **loot bag** at your death spot. Anyone can grab it. **Equipped items and hotbar items are kept.**
  - **3 s spawn protection** (no damage dealt or taken; ends early if you attack).
  - Short death screen: who/what killed you, with their weapon's full generated name (fun to read).
- **Comeback mechanics** (because it's 2–4 friends, nobody should get bored): players in last place get slightly better loot luck and a free chocolate milk on respawn.
- **End of round → results screen:** winner podium with the characters doing a pose, stats (kills, robot kills, parts collected, items fused, best item fused with its full name, jackpots, chocolate milks and samsas eaten), then back to the lobby.
- **Optional later (only after Phase 10, and only if I ask):** a team mode, a co-op wave survival mode, or a battle royale where store shutters close one by one.

## 13. UI/HUD checklist
- Health bar, energy bar, heat meter (per weapon), stamina
- Active buffs with timers (icons for chocolate milk, plov, kompot, etc.)
- Hotbar
- Crosshair that changes on targetable items/interactables
- Interaction prompts ("[E] Pick up Overclocked GPU")
- **Minimap** (top-right) showing the current floor, store names, workbenches, teammates, and pinged items; **full map** (M) with a floor selector
- Ping system (middle mouse) to mark items/enemies for teammates
- Killfeed and announcements (top-center)
- Chat (bottom-left)
- Match timer and score (top)
- Pickup notifications with rarity colors ("+ Prototype Supercapacitor")
- Damage numbers and hit markers
- Settings menu
- Clean, readable style: dark translucent panels, neon accents per rarity, monospace "tech" font for numbers. Must work at 1366×768 and 1920×1080.

---

## 14. Build phases (do them IN ORDER and stop after each one)

For **each phase**: plan → explain → implement → tests → manual test steps → devlog + screenshot list → suggested commit message → **STOP**.

### Phase 0: Setup and architecture
- Check my tools: Node LTS version, npm, git. Tell me exact install commands if anything is missing.
- Create the monorepo, workspaces, TypeScript configs, ESLint/Prettier, Vitest, and scripts:
  - `npm run dev` (Vite client + server with auto-reload, both reachable on LAN)
  - `npm run build`
  - `npm run host` (production build + server that serves the client on port 3000 and prints LAN IPs + QR code)
  - `npm test`
- Write `docs/ARCHITECTURE.md` with a diagram (ASCII or Mermaid) of client/server/shared.
- A spinning cube in the browser + a server "hello" over Socket.IO to prove the pipeline works on **two devices**.
- Include the **Windows Firewall** step: the exact PowerShell command to allow inbound TCP on port 3000 for **Private** networks only, and how to set my Wi-Fi network profile to Private.

### Phase 1: Single-player movement in a basic mall
- First-person controller with Pointer Lock, shared movement + collision code.
- A first version of the **seeded mall generator**: 2 floors, atrium, corridors, a few store boxes with neon signs, escalators.
- Lighting, fog, F3 debug overlay (FPS, position, floor, draw calls).

### Phase 2: Multiplayer core
- Lobby (name entry, ready, host start), join with the same seed.
- Server-authoritative movement at 30 Hz, client prediction + reconciliation, interpolation of others.
- Simple placeholder character models + **name tags**.
- Chat.
- A **bot client script** (`npm run bots -- 4`) that connects fake players who walk randomly, for load testing (also test with 8).

### Phase 3: Loot and inventory
- `parts.json` and `consumables.json` with the full lists, loot tables per store zone, spawn points, respawn timers.
- Item 3D models (procedural), rarity glow, pickup/drop, inventory UI, hotbar, weight limit.
- Consumables with buffs/heals working (chocolate milk first!).

### Phase 4: Fusion (fully random)
- Workbenches, fusion UI with the slot-machine reveal, `fusionTables.json` (≥ 40 item bases), `affixes.json` (≥ 25), `jackpots.json` (≥ 12), random names, serial numbers, collection log, disassembly, affix reroll, junk items.
- All tests from Section 8.6 + the `npm run fusion-sim` balance script.
- Write `docs/FUSION.md`: how the randomness works, how to tune the odds, and how to add a new item base/affix/jackpot just by editing JSON.

### Phase 5: Combat and equipment
- Equip slots, visible equipment on characters, weapons (hitscan, projectile, melee, AoE), heat/energy/solar-charging mechanics, armor/damage formulas, PvP damage between players, death → 5 s respawn → loot bag drop (Section 12), spawn protection, killfeed, hit feedback.

### Phase 6: Enemies and AI
- Robo-vacuums, security drones, mannequin bots, Mall Cop Mech; pathfinding across floors; drops; difficulty scaling.

### Phase 7: Character customization
- Full customizer, lobby preview, localStorage persistence, server sync and validation, procedural animations.

### Phase 8: Full mall and the Mall Mayhem mode
- Expand to 4 floors + basement, all store zones (including the Central Asian food court), elevators, sealed boxes, the secret Server Room + keycard, the Janitor boss.
- Full Mall Mayhem rules from Section 12: timer, scoring, scoreboard, comeback mechanics, results screen.

### Phase 9: Polish
- Procedural audio (footsteps per floor material, zaps, pickups, fusion sparks, mall PA announcements, ambient hum/music)
- Particles (sparks, beams, smoke, solar shimmer)
- Graphics presets, settings menu, key rebinding, minimap/full map, pings
- Performance pass: profile with 4 and with 8 bot clients and report the numbers (FPS, server tick time, bandwidth per client)

### Phase 10: Final docs
- A polished `README.md`: features, screenshots section, how to host a LAN party step by step, troubleshooting (see Section 15), controls, how to add content, and the architecture overview.
- A list of possible future features.

---

## 15. LAN troubleshooting (put in README)
Explain how to diagnose each of these:
- Friends can't connect → wrong IP (use the Wi-Fi adapter IP, not a virtual/VPN adapter), firewall blocking port 3000, network set to "Public" on Windows, **router "AP/client isolation"** (common on guest networks and some public/university Wi-Fi), or VPN running on the host.
- How to find the host IP (`ipconfig`), and how to test connectivity (`ping`, `Test-NetConnection <ip> -Port 3000`).
- High ping or rubber-banding → too many entities in snapshots, weak Wi-Fi, host laptop on power saving.
- Low FPS → graphics preset, browser hardware acceleration off, integrated vs dedicated GPU selection on laptops.

---

## 16. Definition of done (acceptance checklist)
- [ ] 2–4 laptops on the same Wi-Fi can join from a browser by URL/QR code with no install.
- [ ] Movement feels responsive (prediction) and other players move smoothly (interpolation).
- [ ] The mall is huge, multi-floor, varied, and generated from a seed identically on all clients.
- [ ] 30+ part types, 12+ consumables (Central Asian food + chocolate milk + protein bars), 40+ fusion item bases, 25+ affixes, 12+ jackpots, all data-driven in JSON.
- [ ] Any 2–4 parts fuse into a random, unique item (name, stats, affixes, serial); stronger parts → stronger results on average; fusion is server-side, seeded and unit-tested.
- [ ] Chocolate milk heals. Protein bars buff. Plov is a big slow heal, samsa a quick one, kompot makes you fast.
- [ ] Characters are customizable; names and health bars show above heads and hide behind walls.
- [ ] Mall Mayhem PvPvE: robots with pathfinding across floors + players fighting each other, 10–15 min rounds, 5 s respawn with a loot-bag drop, results screen.
- [ ] The server validates all inputs; SECURITY.md exists.
- [ ] 60 FPS on a mid-range laptop (Medium preset) with 4 players; still playable with 8; playable on Low on weak hardware.
- [ ] README lets a new person host a LAN game in under 5 minutes.
- [ ] A devlog entry + screenshot list for every phase.

---

**Start now with Phase 0 only. First tell me your plan and the tools I need installed, then write ALL the code for it yourself (no placeholders, no TODOs), run and fix it until it works, then stop and give me the testing steps.**
