# Phase 9 guide: polish

Plan, reasoning, commands and manual tests for Phase 9: settings with rebindable keys and graphics
presets, a sound system, a minimap and full map, pings, particles, and a performance pass.

---

## 1. The plan

### Files created or changed

| Path                                                | Why                                                                                          |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `client/src/settings.ts`                            | **New.** All settings, what each preset means, saving and repairing them.                    |
| `client/src/player/bindings.ts`                     | **New.** One table of actions and keys; swapping, forbidden keys, readable names.            |
| `client/src/player/input.ts`                        | Asks "is the action _sprint_ down?" and no longer "is Shift down?".                          |
| `client/src/ui/settingsScreen.ts`, `keyLabels.ts`   | **New.** The settings screen, and prompts that always name your own key.                     |
| `client/src/render/sceneSetup.ts`, `blobShadows.ts` | Presets, draw distance, real shadows (High) and soft spots (Medium).                         |
| `client/src/audio/`                                 | **New folder.** Mixer, positions, footsteps, music, loops, the PA voice, `Soundscape`.       |
| `client/src/map/`                                   | **New folder.** Floor plans from the layout, minimap, full map, ping targets, `Maps`.        |
| `client/src/render/particles.ts`, `ambientFx.ts`    | **New.** All particles in two draw calls; steam, embers and dust.                            |
| `shared/src/logic/mark.ts`                          | **New.** The rules for pings, used by both sides.                                            |
| `shared/src/logic/wire.ts`                          | **New.** Snapshots at half the size.                                                         |
| `server/src/Game.ts`, `Room.ts`, `validation.ts`    | `mark()` with its checks, protocol 10, packed snapshots.                                     |
| `client/src/render/worldItems.ts`, `mallBuilder.ts` | Draw only the items and shelves you could see.                                               |
| `client/src/debug/`                                 | Script time in F3, a triangle count per part of the scene, a hint when the game runs slowly. |
| `tools/evil-client.mjs`                             | Protocol 10 and the ping attacks.                                                            |

No new libraries this phase.

---

## 2. Key concepts, explained

**Bind actions, not keys.** Before, the code checked `KeyE` in a dozen places. Now one table says which
key belongs to which action, and everything else asks for the action. The controls list, the settings
screen and the prompts all read the same table, so they can't disagree. If you choose a key that's
taken, the two actions swap. That way nothing ever loses its key.

**Some keys can't be offered.** Ctrl+W closes the tab, Alt opens a menu, and Esc always frees the
mouse. A web page isn't allowed to change that, which protects you from pages that try to trap you.

**The mixing desk.** Every sound goes through a channel (effects, music, announcements), then a master
volume, then a limiter. Three explosions at once would add up to more than the speakers can play and
crackle. The limiter turns the sum down for a moment.

**Where a sound comes from.** Distance decides the volume, your view direction decides left or right,
and a floor in between removes the high tones. That's enough to hear "a drone, behind me on the left"
or "someone is walking above me". Sneaking can be heard up to 4 m away, walking 13 m, sprinting 24 m.

**Music without a file.** A small composer writes one bar at a time: a chord progression, a bass, and a
few notes of a scale that fits every chord. Notes are handed to the browser 0.7 s early with an exact
start time, because the picture runs at an uneven rate and you'd hear every late note.

**The PA voice and privacy.** Browsers can read text aloud, but many of their voices run on the
internet: the text is sent to a server. Announcements contain player names, and the game promises to
work offline. So only voices with `localService: true` are used. Without one, the PA mumbles.

**A ping can't lie.** The browser sends "item 512". The server checks that you could see it (70 m, a
shared floor, nothing solid in between) and tells the others the item's real name, rarity and place.
There's no field for text, so nobody can send "free Quantum chip here" or HTML.

**Why the map shows no players.** The spec says "teammates". Mall Mayhem has none, and showing
everybody would be a wallhack for everybody. You see yourself, pings, someone fusing nearby (three
seconds, because fusing is noisy) and jackpot beams. The secret Server Room looks like solid wall until
someone opens it.

**The cheapest triangle is the one you don't draw.** I first counted what the scene consists of. All
550 items on all five floors were drawn all the time, even in the basement. Now an item has to be on a
floor you can look into, in front of the camera, and near enough.

**Smaller snapshots.** Most bytes were field names and facts that hadn't changed. Other players are now
arrays with eight yes/no facts in one number, and your own health and weapons are sent only when they
change. That's only safe because Socket.IO delivers every message in order.

### Spec changes and open points (rule 7)

- **Pings go to everybody in the match**, because there are no teams. They help when you team up
  against the Janitor for a moment. Click on the full map for a marker that only you see.
- **Prototype and Quantum items are drawn at any distance on your floor**, also on Low. A graphics
  setting shouldn't decide who finds the best loot.
- **Smooth edges (antialiasing) change after a reload.** They belong to the WebGL context, which can't
  be changed while it runs. The settings screen tells you when that matters.
- **Real shadows come from one light and reach 20 m.** That's what the spec asks for ("one
  shadow-casting light").

---

## 3. Commands

```powershell
git pull
npm install
npm run check
npm run dev
```

`npm install` adds nothing new. `npm run check` should end with **921 passed**.

---

## 4. Manual tests

Start `npm run dev`. Open `http://localhost:5173/?name=Dovud` and, in a second tab,
`http://localhost:5173/?name=Friend`. Use headphones for test 3.

### Test 1: settings

In the lobby click **Settings**. Switch between Low, Medium and High and move the field of view. Expect:
the mall behind the window changes at once. Reload the page: everything is still set.

### Test 2: your own keys

Give **Pick up** the key **F**. Expect: a message that it swapped with the Fusion Workbench, and in the
game the prompts say "F Pick up" and "E Fusion Workbench". Try **Ctrl**: it's refused with a reason.
**Reset keys** brings everything back.

### Test 3: sound

Start a match and walk. Expect: different steps on tiles, on carpet (arcade and audio stores), on the
wooden floor of the food court (`/tp foodcourt`), on concrete (`/tp basement`) and in an elevator. Let
the other tab walk past you: you hear on which side it is. `/time 65`: the PA speaks, and in the last
minute the music hurries.

If you hear nothing, click into the page once. Browsers allow sound only after a click.

### Test 4: the maps

The minimap is at the top right. Press **M** for the full map, change floors with the buttons or the
mouse wheel, and click to set a marker. Expect: the marker is also in the 3D world with its distance.
Look at the basement: there's no Server Room. `/give server_keycard`, `/tp server`, open it, and look
again.

### Test 5: pings

Look at an item, a robot or a wall and press the **middle mouse button**. Expect: a colored pin with the
name and your name, in both tabs, for 10 seconds. Press it many times: only a few get through. On a
touchpad press **Z** instead.

### Test 6: a new player

Settings → **Show tips for new players**, then start a match and do what the tips say. Expect: five steps,
from the first part to the score. After the last one they stay away. `/hurt 80`: the edge of the screen
glows red.

### Test 7: presets and speed

`/tp 6 0 -9` in the atrium, press **F3**, and note FPS, script time, draw calls and triangles for Low,
Medium and High. If "script" is small and "frame" is large, the graphics card is the slow part.

### Test 8: eight players

```powershell
npm run host
```

```powershell
npm run bots -- 7 --fight
```

Start the match in the browser and play for a few minutes. Watch FPS and "server tick" in F3.

### Test 9: attack your own server

```powershell
node tools/evil-client.mjs
```

New lines: pinging an item two floors away is refused, a ping with text arrives without the text and in
the attacker's own name, and of 50 pings only 2 or 3 get through. If it says "a robot knocked us out",
type `/robots off` as the host and run it again.

---

## 5. Troubleshooting

| Problem                                      | Reason and fix                                                                                                   |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| No sound at all                              | Click into the page once. Then check the volumes, and that the tab isn't muted (right-click on the tab).         |
| The PA mumbles instead of speaking           | No English voice is installed. Windows: Settings → Time & language → Speech → Add voices.                        |
| Middle mouse scrolls the page                | It only pings while the mouse is captured. Click into the game first.                                            |
| Low FPS although the laptop has a good GPU   | Windows may use the weak one. Settings → System → Display → Graphics → your browser → High performance.          |
| Low FPS everywhere                           | Pick **Low**. Also check `chrome://gpu`: "WebGL" must say "Hardware accelerated".                                |
| Edges look jagged after switching the preset | Reload the page once.                                                                                            |
| A key does nothing                           | Two keyboards or a gaming tool may remap it. Click its button in the settings and press the key to see its name. |

---

## 6. Commit

Already committed and pushed to `phase-7-character-customization`. The message:

```text
feat: phase 9 polish: settings, sound, maps, pings and performance
```

Next: **Phase 10, final docs**. A polished README with screenshots, the LAN party guide, full
troubleshooting, how to add content, and a list of future ideas.
