# Phase 8 guide: the full mall and Mall Mayhem

Plan, reasoning, commands and manual tests for Phase 8. The mall now has four floors and a basement,
with a food court, elevators, sealed boxes, a secret room and a boss that guards its key. Matches have
a score, a scoreboard, PA announcements and a results screen with a podium.

---

## 1. The plan

### Files created or changed

| Path                                                                           | Why                                                                                        |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| `shared/src/mallgen/config.ts`, `builder.ts`                                   | **New.** The mall's measurements, and the helper every part of the generator builds with.  |
| `shared/src/mallgen/vertical.ts`                                               | **New.** Escalators, stairwells, elevator shafts and the direction signs.                  |
| `shared/src/mallgen/basement.ts`, `foodCourt.ts`                               | **New.** Parking, warehouse, Janitor's room, Server Room, and the Silk Road Food Court.    |
| `shared/src/mallgen/elevator.ts`                                               | **New.** Where an elevator is at any moment, and the collision world with moving parts.    |
| `shared/src/mallgen/places.ts`                                                 | **New.** "Which floor, store or area is this?" and "could someone here see someone there?" |
| `shared/src/logic/score.ts`, `interact.ts`                                     | **New.** Scoring, comeback and PA rules; the rules for holding E on a box or door.         |
| `shared/src/data/robots.json`, `lootTables.json`                               | The Janitor, more robots for a bigger mall, loot for the new places.                       |
| `shared/src/types/messages.ts`                                                 | Protocol 9: interact, scores, announcements, mall state, results.                          |
| `server/src/systems/score.ts`                                                  | **New.** Every player's points and statistics.                                             |
| `server/src/Game.ts`, `Room.ts`, `systems/robots.ts`                           | Boxes, the keycard door, PA, comeback help, spawns, the boss and its phases.               |
| `client/src/render/placesStyle.ts`, `movingParts.ts`                           | **New.** What the new places look like; elevator cabins, doors and box lids that move.     |
| `client/src/render/mallBuilder.ts`, `floorSlots.ts`                            | One group of meshes per floor, and rules for what can be skipped.                          |
| `client/src/render/podiumView.ts`, `canvasStage.ts`, `client/src/ui/mayhem.ts` | **New.** The podium, the scoreboard, the PA banner and the results screen.                 |
| `client/src/net/prediction.ts`                                                 | Every predicted step remembers the server time it stands for.                              |
| `client/src/teleportTargets.ts`                                                | **New.** The `/tp` test cheat knows all the new places.                                    |
| `tools/evil-client.mjs`                                                        | Protocol 9 and the Phase 8 attacks.                                                        |

No new libraries this phase.

### How a match runs

```text
start ─► PA: "You have 10 minutes" ─► play ─► PA: 5 minutes ─► 1 minute ─► 10 seconds ─► results ─► lobby

points:   knock out a player   +100   (+50 more if they had 3 or more in a row)
          robots               +10 vacuum, +40 drone, +60 mannequin, +120 Mech, +150 Janitor
          fuse an item         +5, plus 0 / 5 / 10 / 25 / 50 for tier 1 to 5, plus 200 for a jackpot
          rare part            +10 Prototype, +25 Quantum (once per part)
```

---

## 2. Key concepts, explained

**An elevator without network messages.** The obvious way is to send its height 20 times a second.
Ours is a function: give it the server time and it answers "4.2 m, doors closed, next stop floor 2".
Every browser already knows the server time from the ping messages, so everyone computes the same
cabin. It also fits prediction. Your browser simulates each step before the server confirms it, and
with a function it can ask where the floor will be at the moment that step counts.

**Replays need the old time.** When the server corrects you, the browser goes back to the confirmed
position and repeats the steps that aren't confirmed yet. Those steps happened in the past, when the
elevator was lower. So every remembered step carries its time, and the replay sets the clock back for
it. Without that, each correction would lift you a few centimetres and the ride would shake.

**One collision world for everything.** Walking, shooting, line of sight and robots all ask the same
question: which boxes are near here? `MallWorld` adds the elevator floors, the closed doors and the
secret door to that answer. No other code had to learn what an elevator is.

**Holding E is a server rule.** The browser says "I'm holding E on box 12" and later "I let go". The
server starts its own 2-second clock and checks on every tick that you're alive, close enough and not
doing something else. A modified client can lie about the button. It can't lie about the distance or
the time.

**The score comes from events the server already knows.** Knocking someone out, destroying a robot
and finishing a fusion all happen on the server. `ScoreSystem` listens to them. There's no message in
which a client mentions points.

**Don't send what can't be seen.** Snapshots used to include everyone within 90 m. In a mall with five
levels that includes people three floors below you, which only helps cheaters. Now the server also
asks whether two places could share a view: the same floor, one floor apart, or anywhere around the
atrium.

**Don't draw what can't be seen.** The shelves hold about 36,000 products. Three.js skips a mesh when
all of it is outside the camera's view, but one mesh with a whole floor's products is never completely
outside. Cut into pieces of 35 m, most of them are. Products on other floors are only drawn when you
stand at the atrium, where you can look into those shops. The busiest view went from 739,000 to
336,000 triangles.

**The comeback rule.** The player in last place, at least 100 points behind the leader, gets better
loot luck (a 35% chance to roll a rarity twice and keep the better one) and a chocolate milk after a
knock-out. It helps you find good parts. It never changes damage, because losing a fight to someone's
bonus feels unfair.

### Spec changes and open points (rule 7)

- **The mall stays 140 × 70 m.** The spec says "roughly 200 × 120 m". Five levels already give 2.5
  times the old floor space, and 2-4 players would hardly meet in a bigger one. The size is a constant
  in `config.ts` if you want to try it.
- **The Mech gives 120 points, the Janitor 150.** The spec's range ends at +150, so the harder boss
  gets the top.
- **Robots use escalators and stairs, but not elevators.** Waiting for a cabin and riding it needs its
  own planning code. In return, an elevator is a good way to escape.
- **The Janitor is an original robot**, a floor-cleaning machine with a mop arm. The keycard is an item
  you carry, so another player can wait for you to win the fight and then take it.
- **Scoreboard:** the spec wants Shift+Tab or `` ` ``. Both work, but Shift also sprints, so `` ` ``
  (the key above Tab) is more comfortable.
- **Item positions are still sent to everyone** when they join. A modified client could show loot
  through walls. It's listed in `SECURITY.md` as a known limit.

---

## 3. Commands

```powershell
git pull
npm install
npm run check
npm run dev
```

`npm install` adds nothing new. `npm run check` should end with **867 passed**.

Test cheats (dev mode, or `$env:OVERCLOCK_CHEATS = "1"` before `npm run host`):

| Command                                                      | Does                                                     |
| ------------------------------------------------------------ | -------------------------------------------------------- |
| `/tp foodcourt`, `parking`, `warehouse`, `janitor`, `server` | To the new places                                        |
| `/tp elevator`, `/tp stairs`, `/tp box`                      | To the nearest one                                       |
| `/time 65`                                                   | The mall closes in 65 seconds (5 to 3600)                |
| `/give server_keycard`                                       | The key to the Server Room                               |
| `/spawn janitor`                                             | The boss, right in front of you                          |
| `/luck`                                                      | Your next fusion is a jackpot (+200 points)              |
| `/robots off`, `/robots on`                                  | Look around in peace, then bring them back               |
| `/hurt 1000`                                                 | Knock yourself out, to test respawning and the free milk |

---

## 4. Manual tests

Start `npm run dev`. Open `http://localhost:5173/?name=Dovud` and, in a second tab,
`http://localhost:5173/?name=Friend`. Start a match with both.

### Test 1: a walk through the mall

`/robots off`, then walk. Take the escalators from the ground floor to floor 3 and back down to the
basement. Expect: signs show the way, the label under the timer names the floor and the store or area,
and the light gets darker on the way down to the basement.

### Test 2: elevators

`/tp elevator`. The display shows where the cabin is and where it goes next. Walk in when the doors
open and ride at least two floors. Expect: no shaking, and you stay on the floor of the cabin. Send the
second tab into the same elevator and watch it from outside: it moves with the cabin.

### Test 3: a sealed box

`/robots on`, `/tp box`. Hold **E** for 2 seconds. Expect: a progress bar, then the lid swings open and
2-3 items lie inside. Try again at another box and let go after 1 second: nothing happens. Robots
nearby come to look, because it's loud. The other tab sees the same box open.

### Test 4: the Janitor and the Server Room

`/give beam_rifle 5`, `/give plov 5`, then `/tp janitor`. Expect: a health bar with its name and phase.
Below 60% it gets faster, charges and calls vacuums. Below 30% it throws four puddles at once. The blue
rings on the floor show where soap will land, so step out of them. When it falls it drops a keycard.
Pick it up, `/tp server`, and hold **E** at the blinking red light. Expect: the wall slides away and the
PA tells everyone.

In a hurry? `/give server_keycard` and `/tp server`.

### Test 5: the score

Knock out the other tab (+100). Destroy a vacuum (+10). Fuse something with `/luck` first (+205 or
more). Hold **`** to see the scoreboard. Expect: the line under the timer shows your place and how far
behind or ahead you are.

### Test 6: the end of a match

`/time 65`. Expect: "1 minute until closing!", a red timer, "The mall closes in 10 seconds!", and then
the results: the podium with your characters, the winner jumping, a table with all statistics and the
best fused items by name. **Back to the lobby** closes it, and you can start the next match.

### Test 7: comeback help

With one player at least 100 points ahead, type `/hurt 1000` as the other one (only the host has
cheats, so let the friend's tab score first). Expect after the respawn: a chocolate milk in the
backpack and a message about better loot.

### Test 8: attack your own server

```powershell
node tools/evil-client.mjs
```

Run it from a second laptop with `http://YOUR-IP:3000` during a match, because connections from the
host laptop count as the host. Expect: opening boxes from far away, the door without a keycard, fake
ids and a made-up score are all refused. Two lines show the known limit: positions of items.

### Test 9: two laptops

```powershell
npm run host
```

Open the printed address on the second laptop. Play a full 10-minute match on Normal. Press **F3** in
the atrium, in the food court and in the basement, and write down FPS, draw calls and ping for the
devlog.

---

## 5. Troubleshooting

| Problem                                 | Reason and fix                                                                                              |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| "Version mismatch"                      | An old tab. Refresh with `Ctrl+F5`.                                                                         |
| "Robots are off. Type /robots on first" | `/spawn` needs the robots switched on.                                                                      |
| Holding E picks up an item instead      | An item under your crosshair comes first. Look at the box itself.                                           |
| Shift+Tab opens nothing                 | Click into the game first. In the lobby there's no scoreboard.                                              |
| The elevator is never here              | It stops at every floor for 4 s, and a full round takes 51 s. There are two, half a round apart.            |
| Low FPS in the atrium                   | It's the busiest view: you see four floors. Note the F3 numbers; Phase 9 adds graphics presets.             |
| The Janitor is gone                     | Someone beat it. It comes back after 4 minutes, and drops another keycard if the Server Room is still shut. |

---

## 6. Commit

Already committed and pushed to `phase-7-character-customization`. The message:

```text
feat: phase 8 full mall and Mall Mayhem mode
```

Next: **Phase 9, polish**. Minimap and full map, pings, settings with rebindable keys, sound and
music, particles, graphics presets and a performance pass.
