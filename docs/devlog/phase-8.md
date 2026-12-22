# Devlog: Phase 8, the full mall and Mall Mayhem

Date: December 2026.

## What was built

- **Four floors and a basement**: 69 stores, 957 loot spots, 16 escalators, 2 stairwells and 2
  elevators. Everything still comes from the seed, and old seeds keep their stores on floors 0 and 1.
- **The Silk Road Food Court** on floor 2: tandoors, a kazan full of plov, a shashlik grill, a lagman
  bar and a chaikhana with tapchans. Each stand has its own food.
- **The basement**: a parking garage, a warehouse with pallet racks (the Mall Cop Mech moved here), the
  Janitor's room and the hidden Server Room.
- **Sealed boxes**: 40 of them. Hold E for 2 seconds, but robots hear it. They refill after 150 s.
- **The Janitor Unit**, a boss with three phases. It sweeps with a mop, throws soap puddles, charges and
  calls vacuums. It guards the keycard to the Server Room, where only Prototype and Quantum parts lie.
- **Mall Mayhem rules**: points for knock-outs, robots, fusions and rare parts, a live scoreboard, PA
  announcements, help for the player in last place, and fair respawns.
- **A results screen** with a podium. Your own characters stand on it and the winner jumps for joy.
- **Client work**: per-floor drawing, moving elevators and lids, a darker basement, a place label for
  every area, and `/tp` and `/time` cheats for testing.

## Key concepts learned

- **State or function?** An elevator that depends only on the clock needs no synchronization. If I can
  compute something from data both sides already have, I don't have to send it.
- **Prediction is about time as well as input.** A replayed step has to see the world as it was at that
  moment. Walls never moved, so this didn't matter before Phase 8.
- **Extend the lowest shared layer.** Adding doors and platforms to the collision world made them work
  for walking, shooting, line of sight and robots at once.
- **Seeds per feature.** Each part of the generator has its own random stream (`mall:`, `loot-spots:`,
  `sealed-boxes:`...). Adding boxes doesn't shift the stores.
- **Frustum culling works per mesh.** Merging everything saves draw calls but makes each mesh too big to
  skip. The useful size is somewhere in between.
- **A boss is a state machine with parameters.** The three phases are rows in `robots.json` (speed,
  number of throws, may it charge), so tuning needs no code.
- **Test tools must be honest.** The evil client printed a claim I had never measured, and it was wrong.
  Now it counts.

## Problems hit and how they were solved

| Problem                                                                         | Fix                                                                                                                      |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 739,000 triangles in the food court view                                        | Shelf stock is cut into 35 m pieces, and other floors' stock is only drawn at the atrium: 336,000.                       |
| Sounds that were too far away to hear crashed the effects of that tick          | A volume ramp to exactly 0 is an error in Web Audio. Such sounds are skipped now. The bug was in the game since Phase 6. |
| Robots chased someone beyond their leash, gave up, saw them again, and so on    | They ignore targets they couldn't follow anyway. Before, that cost a path search every 0.8 s.                            |
| One path search across all floors took 46 ms                                    | Smaller search budgets, spread over ticks, and a wait after a failed search. The worst tick is now about 6 ms.           |
| The sign texture would have been about 14,000 pixels tall                       | Signs with the same text share one cell, in four columns. Most graphics cards stop at 16,384.                            |
| A new store name, "Rackspace", is a real company                                | Renamed to "Rack & Sons".                                                                                                |
| The message about a dropped keycard also appeared when no card dropped          | The second time, with the Server Room already open, it says so.                                                          |
| Tied players stood on different steps of the podium                             | The height comes from the place, so two winners stand equally high.                                                      |
| On a small window the last player was missing from the results                  | The table was squeezed. Now the whole card scrolls.                                                                      |
| The evil client said "items two floors away are never sent", but they are       | It now measures what it can see. `SECURITY.md` already listed this limit.                                                |
| My test server was still the Phase 7 build, so the lobby refused the new client | Each check script starts its own fresh server on its own port.                                                           |

## Measurements

| What                                        | Number                                                     |
| ------------------------------------------- | ---------------------------------------------------------- |
| Tests                                       | 867 passed (Phase 7: 750), in about 15 s                   |
| Server tick, 1 player and 25 robots         | 0.21 ms of the 33 ms budget                                |
| Server tick, 4 players and 33 robots        | 0.32 ms                                                    |
| Server tick, 8 players on Hard, 53 robots   | 0.48 ms                                                    |
| Traffic per client (5 fighting bots + host) | about 40 KB/s, robots are 30% of it                        |
| Draw calls                                  | 105 to 163 in eight places                                 |
| Triangles                                   | 230,000 in the basement, 336,000 in the food court         |
| Corrections while riding an elevator        | under 2 cm, with 150 ms delay and 25 ms jitter (unit test) |
| Browser test (software rendering, no GPU)   | 0 page errors after the sound fix                          |

Not measured: FPS on a real graphics card, a full 10-minute match between people, and two laptops. The
test machine has no GPU and draws 1 to 5 frames per second, so please fill these in:

| Place      | FPS | Draw calls | Ping |
| ---------- | --- | ---------- | ---- |
| Atrium     |     |            |      |
| Food court |     |            |      |
| Basement   |     |            |      |

## Screenshots to take

Save them in `docs/devlog/screenshots/`. My reference images are in `docs/devlog/reference/`.

| File                      | What it shows                               |
| ------------------------- | ------------------------------------------- |
| `phase-8-food-court.png`  | The Silk Road Food Court                    |
| `phase-8-tapchan.png`     | The chaikhana with its tapchans             |
| `phase-8-parking.png`     | The parking garage                          |
| `phase-8-warehouse.png`   | The warehouse                               |
| `phase-8-elevator.png`    | An elevator with its display                |
| `phase-8-sealed-box.png`  | An open box with loot in it                 |
| `phase-8-server-room.png` | The Server Room behind the open secret door |
| `phase-8-janitor.png`     | The Janitor with its health bar             |
| `phase-8-scoreboard.png`  | The live scoreboard (hold `` ` ``)          |
| `phase-8-results.png`     | The results screen of a real match          |
| `phase-8-two-laptops.png` | A photo of both laptops in the same match   |
| `phase-8-tests.png`       | The terminal with 867 passed tests          |
