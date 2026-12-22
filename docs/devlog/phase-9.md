# Devlog: Phase 9, polish

Date: December 2026.

## What was built

- **Settings** for graphics, field of view, mouse, volume and every key. They're saved in the browser
  and apply at once.
- **Three graphics presets.** Low draws half the pixels and a shorter view. Medium adds soft spots under
  everyone's feet. High has real shadows from one light.
- **Sound**: footsteps for five kinds of floor, positions, hums from drones, vacuums, escalators and
  ovens, mall music that composes itself, and a PA that speaks.
- **A minimap and a full map** with all store names, drawn from the layout.
- **Pings** on items, robots, players and places, checked by the server.
- **Particles**: sparks, smoke, steam over the plov, soap bubbles, embers, and glitter around solar gear.
- **A performance pass**: far fewer triangles, and snapshots at half the size.

## Key concepts learned

- **Measure first.** I expected the shelves to be the problem. The list showed that 174,000 of 435,000
  triangles were loot items, most of them on floors nobody could see.
- **One table, many readers.** Keys, prompts, the help screen and the settings come from one list of
  actions.
- **Shadows cost a second drawing.** The scene is drawn again from the light's point of view. That's why
  only High has them, only near you, and only from your own floor.
- **A shadow map moves in whole pixels.** Otherwise the edges crawl while you walk.
- **Object pools.** Particles live in arrays with a fixed size, and a new one replaces the oldest. A big
  fight can't make the game slower and slower.
- **Audio has its own clock.** The picture runs at an uneven rate, the sound card doesn't. Notes are
  planned ahead on the audio clock.
- **Privacy hides in small features.** "Read this text aloud" can mean "send this text to a server".
- **A message without a text field can't carry a lie.** Pings contain only ids and a position.
- **Delta compression needs reliable delivery.** Leaving out what didn't change works because every
  message arrives, in order.

## Problems hit and how they were solved

| Problem                                                             | Fix                                                                                                          |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| 435,000 triangles in the atrium                                     | Items, shelves and stock are skipped on floors you can't see, behind you, and far away: 195,000.             |
| All items were one group that is "always visible"                   | The visible ones are packed at the front of the instanced mesh, and only those are drawn.                    |
| Snapshots with 8 players took 59 KB/s each                          | Arrays with a bit field, and unchanged parts left out: 27 KB/s.                                              |
| A button that has the focus reacted to Enter while the game did too | A focused button keeps its Enter and Space. "Click to play" gives the focus back.                            |
| When someone pinged me, the marker was in my own face               | You get a message now: "Akbar pinged you!"                                                                   |
| Names on the minimap covered each other                             | Only places with enough room get a name, and the name sits in the middle of the visible part.                |
| Two attacks in the evil client could never fail                     | One was already out of allowed pings, the other pointed at a hidden spot. Both now reach the code they test. |
| "0 of 50 pings got through" looked like a bug                       | The attacker had been knocked out by a robot. The tool says so now.                                          |

## Measurements

| What                                        | Before                | After                 |
| ------------------------------------------- | --------------------- | --------------------- |
| Triangles in the atrium                     | 435,000               | 195,000               |
| Triangles in a store                        | 395,000               | 149,000               |
| Triangles in the basement                   | 255,000               | 59,000                |
| Draw calls in the atrium / store / basement | 185 / 182 / 116       | 160 / 141 / 63        |
| One snapshot, 4 players                     | 1,997 bytes (39 KB/s) | 1,032 bytes (20 KB/s) |
| One snapshot, 8 players on Hard             | 3,005 bytes (59 KB/s) | 1,372 bytes (27 KB/s) |

Load test with a real server, fighting bots and one real browser, all on one machine:

| Players | Server tick | Per client | Script time in the browser | Draw calls | Triangles |
| ------- | ----------- | ---------- | -------------------------- | ---------- | --------- |
| 4       | 1.7 ms      | 17-21 KB/s | 5.2 ms per frame           | 207        | 181,000   |
| 8       | 2.2 ms      | 23-32 KB/s | 7.8 ms per frame           | 291        | 271,000   |

The server has 33 ms per tick, and 60 FPS leaves 16.7 ms per frame. The test machine has no graphics
card and shared its processor with the software renderer, so a normal laptop should be faster.

Tests: 921 passed (Phase 8: 867), in about 20 s.

**Not measured: FPS on a real graphics card, how the sound really sounds, and the PA voice.** The test
machine has no GPU, no speakers and no installed voices. The code around them is tested (which sound
starts, how loud, on which side), but your ears have to judge the rest. Please fill in:

| Preset | FPS in the atrium | FPS with 8 players | Script time |
| ------ | ----------------- | ------------------ | ----------- |
| Low    |                   |                    |             |
| Medium |                   |                    |             |
| High   |                   |                    |             |

## Polish round

After Phase 9 I went through every screen at 1366×768 and 1920×1080 and fixed what looked wrong.

| Problem                                                                        | Fix                                                                                                 |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| In the lobby the chat covered the name colors                                  | The chat box moves into the free space under the player list, and back to the corner for the match. |
| "F Fusion Workbench" covered the respawn countdown                             | No prompts while you're knocked out.                                                                |
| The customizer was cut off at 768 pixels, with half a box empty                | The boxes stack in two columns now.                                                                 |
| An empty workbench showed one power star, and confetti fell when nobody scored | Zero parts give zero stars. No points, no confetti.                                                 |
| Undiscovered items in the collection log were black on black                   | Pale silhouettes: you can guess the shape.                                                          |
| New players didn't know what to do                                             | Five tips in the first match: parts, workbench, fuse, wear, score. They switch themselves off.      |
| First-person hands were two planks, and weapons floated                        | Hands with fingers in your skin color, a sleeve if your shirt has one, and a hand on every weapon.  |
| You could miss that you were almost knocked out                                | The edge of the screen glows red at 25 health or less.                                              |
| Touchpads have no middle button for pings                                      | **Z** pings too.                                                                                    |
| On Low, the character in the lobby was as coarse as the mall                   | The small stages stay sharp. They're only one character.                                            |

I also simulated two complete 10-minute matches with 8 players on Hard: nobody left the building, memory
stayed at 15 MB, and the slowest tick took 17 of its 33 ms. And I let 672 players stand in elevator
doorways while the doors closed: nobody got stuck.

## Screenshots to take

Save them in `docs/devlog/screenshots/`. My reference images are in `docs/devlog/reference/`.

| File                       | What it shows                                  |
| -------------------------- | ---------------------------------------------- |
| `phase-9-settings.png`     | The settings screen                            |
| `phase-9-lobby.png`        | The lobby with the chat inside                 |
| `phase-9-tips.png`         | The first tip, and your hands                  |
| `phase-9-controls.png`     | The pause screen with your own keys            |
| `phase-9-map.png`          | The full map                                   |
| `phase-9-map-basement.png` | The basement, with a marker and no Server Room |
| `phase-9-ping.png`         | A ping in the world and on the minimap         |
| `phase-9-presets.png`      | The same place on Low, Medium and High         |
| `phase-9-steam.png`        | Steam over the plov                            |
| `phase-9-f3.png`           | F3 with 8 players on your laptop               |
| `phase-9-tests.png`        | The terminal with 921 passed tests             |
