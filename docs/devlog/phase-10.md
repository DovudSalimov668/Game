# Devlog: Phase 10, final docs

Date: December 2026.

## What was built

- **A new README**: host a game in 5 minutes, a checklist for the party, how to play, controls,
  troubleshooting for LAN, lag and low FPS, the architecture on one page, and ideas for later.
- **`docs/CONTENT.md`**: how to add your own parts, food, weapons, legendary items, affixes, stores,
  robots and hairstyles.
- **The last gaps in the spec.** I compared the whole spec with the game and found five things that were
  missing or half done:
  - a workbench in the basement
  - info boards, which now show the real map of their floor with a "you are here" dot
  - roll-down shutters over the shop doors
  - robots that hear a fusion and come to look
  - a Wi-Fi Scanner that shows loot through walls, not only enemies
- **The acceptance checklist**, with evidence for every item, in the [guide](../guides/phase-10.md).

## Key concepts learned

- **Test the documentation.** The examples in `CONTENT.md` are taken out of the page by a script, added
  to a copy of the game, and tested there.
- **Read the spec again at the end.** After ten phases I was sure everything was in. Five things weren't.
- **Fail early.** Check all data before the server opens its port, and name the broken entry.
- **Adding to a seeded world.** No new random numbers, and new objects go last. Then old seeds keep their
  mall.

## Problems hit and how they were solved

| Problem                                                                 | Solution                                                                                                    |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| A new store name never appeared                                         | The names are used in order, and mine was last. The guide now says to put it first.                         |
| A melee weapon with `range` had the default length, without any message | The stat is called `reach`. The check at the start now reports missing weapon stats.                        |
| Making robots weaker broke a test                                       | The test had Normal's numbers written into it. It reads the difficulty from the data now.                   |
| The README said npm refuses an old Node.js                              | It only warns, and the build fails later. Corrected.                                                        |
| The fusion result didn't fit on a laptop screen                         | More compact below 800 pixels of height.                                                                    |
| "Quantum Quantum Chip"                                                  | A name that already starts with its rarity doesn't get it twice.                                            |
| "No parts in your backpack" was one word wide                           | It sat in a grid cell made for icons. It uses the full width now.                                           |
| A ping on a player seemed to get lost between two browsers              | My test was wrong: the player you ping gets the message "Dovud pinged you!", everyone else gets the marker. |
| The timing test of the robots failed once                               | I was running three jobs at the same time. Alone it passes. Time measurements need a quiet machine.         |

## Measurements

From a fresh GitHub clone, with a fast connection and npm's cache already filled:

| Step                  | Time |
| --------------------- | ---- |
| `git clone`           | 2 s  |
| `npm install`         | 4 s  |
| `npm run host`, ready | 10 s |

At home the downloads take longer: about 20 MB for the repository, plus the libraries (220 MB on disk).

What the boards and shutters cost, at the same places before and after:

| Place        | Draw calls | Triangles         |
| ------------ | ---------- | ----------------- |
| Atrium       | 181 → 189  | 249,000 → 255,000 |
| Ground floor | 168 → 177  | 211,000 → 218,000 |
| Store        | 136 → 137  | 154,000 → 155,000 |
| Basement     | 51 → 58    | 50,000 → 53,000   |

With 8 players the server tick is 1.7 ms of 33 ms, and each browser receives 28 to 32 KB/s.

Tests: 939 passed (Phase 9: 921).

**Still open**, because my machine has no graphics card, no speakers and no second laptop: FPS on a real
laptop, how it sounds, and a whole match between people on Wi-Fi.

## The game in numbers

| What                                  | How many                    |
| ------------------------------------- | --------------------------- |
| Stores in the standard mall           | 69, on 4 floors             |
| Parts, foods, robots                  | 57, 13, 5                   |
| Things fusion can make                | 44, plus 12 legendary items |
| Affixes                               | 33                          |
| Code without tests                    | about 33,000 lines          |
| Downloaded pictures, models or sounds | 0                           |

## Screenshots to take

Save them in `docs/devlog/screenshots/`. My reference images are in `docs/devlog/reference/`.

| File                          | What it shows                            |
| ----------------------------- | ---------------------------------------- |
| `phase-10-info-board.png`     | A board with the map and "you are here"  |
| `phase-10-shutter.png`        | The rolled-up shutter over a shop door   |
| `phase-10-basement-bench.png` | The workbench in the warehouse           |
| `phase-10-scanner.png`        | Loot marked through walls                |
| `phase-10-readme.png`         | The README on GitHub                     |
| `phase-10-two-laptops.jpg`    | A photo of two laptops in the same match |
| `phase-10-party.jpg`          | A photo of the first real LAN party      |
| `phase-10-tests.png`          | The terminal with 939 passed tests       |
