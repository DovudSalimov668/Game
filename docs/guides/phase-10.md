# Phase 10 guide: final docs

Plan, reasoning and manual tests for the last phase: a README that a stranger can host from, a guide for
adding content, and a comparison of the finished game with the spec.

---

## 1. The plan

### Files created or changed

| Path                                                | Why                                                                                      |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `README.md`                                         | Rewritten: hosting, LAN party checklist, troubleshooting, controls, architecture, ideas. |
| `docs/CONTENT.md`                                   | **New.** How to add parts, food, weapons, legendary items, stores and hairstyles.        |
| `docs/ARCHITECTURE.md`                              | A table "Where to find things"; outdated sentences corrected.                            |
| `docs/images/`                                      | **New.** Pictures for the README.                                                        |
| `shared/src/mallgen/furniture.ts`                   | **New.** The basement workbench and the info boards.                                     |
| `client/src/render/infoBoards.ts`                   | **New.** Paints the floor map onto the boards.                                           |
| `client/src/render/mallStyle.ts`                    | Roll-down shutters over every shop door.                                                 |
| `server/src/Game.ts`, `robots.json`                 | A running fusion makes noise that robots hear.                                           |
| `client/src/main.ts`, `combatHud.ts`                | The Wi-Fi Scanner marks loot too.                                                        |
| `server/src/index.ts`, `shared/src/logic/fusion.ts` | All data files are checked at the start, including weapons with missing stats.           |

No new libraries this phase.

---

## 2. Key concepts, explained

**Documentation can be tested.** A guide that nobody follows goes wrong without anyone noticing. So I
followed mine: a script takes the JSON examples out of `CONTENT.md`, adds them to a copy of the game,
and runs all tests there. For the README I cloned the repository from GitHub and typed its commands.

**Fail early, and say where.** A wrong entry in a data file used to be able to wait until someone fused
that item in the middle of a match. The server now checks every file before it opens the port. Stopping
at the start with a clear sentence is better than a strange bug one hour later.

**Adding to a seeded world.** The mall is made from a seed, and every random number depends on the ones
before it. One extra roll in the middle would move every store after it. The new objects therefore use
no random numbers and are placed at the very end. A test checks that they only add to the list.

**Why the protocol number went up.** No message changed, but both sides build the mall themselves. An
old browser tab would not know the new workbench, and its player would run into something invisible. The
version check turns that into "please refresh".

**Diagnosing a network from the outside in.** The troubleshooting section asks the same question in two
places: does port 3000 answer on the host, and does it answer on the friend's laptop? The two answers
tell you which half to look at, before you change any setting. That's the method to remember, also for
other servers.

---

## 3. Commands

Start the game for a party:

```powershell
npm run host
```

Check everything:

```powershell
npm run check
```

---

## 4. Manual tests

### Test 1: the README, with a stranger

Give a friend only the link to the repository. Watch, and don't help. Expect: they host a game in about
five minutes, plus the download of Node.js. Every place where they stop is a mistake in the README.

### Test 2: two laptops

The most important test, because I can't do it. Run `npm run host`, scan the QR code with a second laptop
or type the address, and play a full 10-minute match. Expect: walking feels immediate, the other player
moves smoothly, and the results appear at the end.

If the page doesn't open, follow "Friends can't open the page" in the README from the top.

### Test 3: the new places

Run `npm run dev` and start a match.

- On every floor there are two boards near the atrium. Expect: a map with store names and a red dot where
  you stand.
- `/tp warehouse`: the workbench is there, and on the map too.
- `/give wifi_scanner 4`, put it in a gadget slot and press **G**. Expect: diamonds in rarity colors
  through walls, for items from Overclocked up.
- `/spawn vacuum`, walk about 15 m away, and fuse something. Expect: it comes to you.

### Test 4: your own item

Follow "A part" in [CONTENT.md](../CONTENT.md) with your own idea. Then delete one comma. Expect: the
server stops and names the file and the line.

### Test 5: FPS

Press **F3** in the atrium and write down the FPS for Low, Medium and High in the table of
[devlog 9](../devlog/phase-9.md).

---

## 5. The acceptance checklist of the spec

✅ = checked, with the evidence. 🔍 = works here, but needs your laptops for the final answer.

| Item                                                        |     | Evidence                                                                                                                  |
| ----------------------------------------------------------- | --- | ------------------------------------------------------------------------------------------------------------------------- |
| 2 to 4 laptops join by URL or QR code, no install           | 🔍  | Two separate browsers and up to 8 players on one machine. Not tested with a second laptop.                                |
| Movement is responsive, others move smoothly                | 🔍  | Prediction and interpolation have tests, also with late answers and network jitter. How it feels over your Wi-Fi is open. |
| Huge mall, several floors, the same from a seed             | ✅  | 69 stores, 4 floors and a basement, 140 × 70 m each. Tests compare many seeds. Smaller than the spec's 200 × 120 m.       |
| 30+ parts, 12+ foods, 40+ bases, 25+ affixes, 12+ jackpots  | ✅  | 57, 13, 44, 33 and 12, all in JSON.                                                                                       |
| Any 2 to 4 parts fuse; stronger parts give stronger results | ✅  | 10,000 random fusions and a statistics test. Only the server rolls, with a random seed.                                   |
| Milk heals, bars buff, plov, samsa, kompot                  | ✅  | Tests for every food effect.                                                                                              |
| Customizable characters, names and health bars              | ✅  | Phase 7 and its tests. Walls hide the names.                                                                              |
| Mall Mayhem: robots, PvP, 10 or 15 minutes, loot bag        | ✅  | Rules have tests. Two simulated 10-minute matches with 8 players ran without an error. No match between people yet.       |
| The server checks all input; SECURITY.md exists             | ✅  | `tools/evil-client.mjs` attacks a real server. What still works is listed in [SECURITY.md](../SECURITY.md).               |
| 60 FPS on Medium with 4 players, playable with 8            | 🔍  | Not measured: my machine has no graphics card. The game's own code takes 5 to 8 ms of the 16.7 ms per frame.              |
| The README lets a new person host in 5 minutes              | ✅  | From a GitHub clone to a running server: 16 seconds, plus installing Node.js and Git.                                     |
| Devlog and screenshot list for every phase                  | ✅  | Phases 0 to 10 in [devlog/](../devlog).                                                                                   |

### Where the game differs from the spec on purpose

- The mall is 140 × 70 m per floor. The spec said "roughly 200 × 120 m, tune for performance". With 4
  floors and a basement it already takes minutes to cross.
- The player is a cylinder for collisions. The spec said capsule; [guide 1](phase-1.md) explains why.
- Crouch is C (Ctrl+W would close the tab), so the collection log moved to J.
- Two jackpots have other names, because the originals used real product names: Twin-Core Apocalypse and
  Robo-Vac Commander.
- Shots are checked without lag compensation, as the spec allows.

---

## 6. Commit

```text
docs: phase 10 guide, devlog and acceptance checklist
```
