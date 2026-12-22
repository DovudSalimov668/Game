# Phase 7 guide: character customization

Plan, reasoning, commands and manual tests for Phase 7: design your character in the lobby, see it
turn in 3D, keep it between visits, and show it to everyone in the match. Characters walk, run,
jump, eat, fuse and fall over with animations computed from code.

---

## 1. The plan

### Files created or changed

| Path                                                                                   | Why                                                                                           |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `shared/src/logic/appearance.ts`                                                       | **New.** All styles, the color rule, the default and random character, repairing an old save. |
| `shared/src/types/messages.ts`                                                         | Protocol 8: `appearance` in hello and the lobby state, `customizeUpdate`, `fus` in snapshots. |
| `server/src/validation.ts`                                                             | `appearanceSchema`: every field required, styles from the lists, colors as `#rrggbb`.         |
| `server/src/Room.ts`                                                                   | Stores each player's character, broadcasts changes, refuses them during your own match.       |
| `client/src/profile.ts`                                                                | Saves the character with your name in localStorage and repairs it when loading.               |
| `client/src/ui/customizer.ts`                                                          | **New.** The customizer screen, built from a small table of rows.                             |
| `client/src/render/characterGeometry.ts`                                               | **New.** Turns an appearance into 10 body parts with colors in the vertices.                  |
| `client/src/render/characterFace.ts`                                                   | **New.** Faces drawn on a canvas texture: open, blinking, knocked out.                        |
| `client/src/render/characterPose.ts`                                                   | **New.** All joint angles as pure math.                                                       |
| `client/src/render/characterModel.ts`                                                  | Rewritten: the skeleton, the gear on it and what the character is doing right now.            |
| `client/src/render/gearFit.ts`                                                         | **New.** Which way weapons and armor face, and how they fit the body.                         |
| `client/src/render/characterPreview.ts`                                                | **New.** The turning character in the lobby.                                                  |
| `client/src/render/nameTag.ts`, `viewModel.ts`                                         | "eating…" and "fusing…" on the name tag; first-person hands in your colors.                   |
| `client/src/main.ts`, `index.html`, `style.css`                                        | Wiring and layout.                                                                            |
| `tools/evil-client.mjs`                                                                | Protocol 8 and five character attacks.                                                        |
| `appearance`, `profile`, `characterPose`, `characterGeometry` and `gearFit` `.test.ts` | **New** tests, plus new cases in the server's validation, room and fusion tests.              |

No new libraries this phase.

### From a click to everyone's screen

```text
click "Mohawk"
  → CustomizerScreen changes one field and updates the 3D preview right away
  → 0.4 s without another change: save to localStorage, send customizeUpdate
      → server: in a match? ignore. Rate limit. zod checks all 19 fields.
      → server stores it and sends lobbyState to everyone
          → every client rebuilds that one character
```

---

## 2. Key concepts, explained

**Why not send a picture or a 3D model?** The client sends 19 small values such as
`"hair":"mohawk"`, and every client builds the same model from them. That's 334 bytes. It's also
the safest option: a server that accepts files from players has to worry about what's inside them,
while a server that accepts ids from a fixed list doesn't.

**Colors are the interesting part for security.** Styles come from lists, so the server compares
them with the list. Colors come from a free color picker. If the server accepted any string, a
player could send `red;background:url(//evil)` and hope that some client puts it into a style
attribute. The rule `^#[0-9a-f]{6}$` lets exactly the 16 million real colors through. Our client
wouldn't be fooled by such a string anyway, but the check belongs on the server: the next feature
that uses the color shouldn't have to remember the problem.

**Two ways to handle bad data.** The server refuses a bad character completely. localStorage gets
the opposite treatment: `repairAppearance()` keeps every good field and replaces only the bad ones.
The difference is who sent it. A broken network message comes from a modified client. A broken save
usually comes from an older version of our own game.

**Looks never change the hit box.** A slim, short character would otherwise be harder to hit, and
everyone would play slim and short. The server doesn't use the appearance for anything in the game
rules. For the same reason you can't change clothes during a match.

**The skeleton.** The model is a tree: hips → torso → upper arm → forearm. Every part's joint is at
its own origin, so rotating the upper arm swings everything below it. Each frame, `computePose()`
turns a few amounts ("how fast", "how crouched", "how hurt") into 15 numbers for those joints.

**Feet on the floor for free.** The code never says "bob up and down while walking". It computes how
far down the longer leg reaches and puts the hips exactly that high. The bob, the low hips of a
crouch and feet that don't float all follow from that one line. A test checks it for hundreds of
poses.

**Draw calls.** A naive character with 40 shapes would be 40 draw calls, times 8 players. All shapes
between two joints are merged into one mesh with a color per vertex, which leaves 11.

**The preview without a second WebGL context.** Browsers limit WebGL contexts, and each one would
need its own copy of every texture. The game's renderer draws the character into a corner of the
main canvas, the picture is copied to the lobby canvas, and then the mall is drawn over the corner.
The browser only shows the finished frame, so you never see it happen.

### Spec changes and open points (rule 7)

- **One extra color** covers eyewear, neckwear and bag together. Three separate pickers would make
  the screen longer for little gain.
- **The backpack in the customizer is cosmetic.** Your real backpack holds 30 kg with or without it.
- **Helmets show the face.** The spec says a helmet replaces the hat. It also covers the hair, but
  the face stays visible, so you recognize your friends.
- **No changes during a match.** The spec doesn't say it, but switching looks in a fight would be an
  easy way to confuse people.

---

## 3. Commands

```powershell
git pull
npm install
npm run check
npm run dev
```

`npm install` adds nothing new. `npm run check` should end with **750 passed**.

Test cheats (dev mode, or `$env:OVERCLOCK_CHEATS = "1"` before `npm run host`):

| Command                       | Does                                       |
| ----------------------------- | ------------------------------------------ |
| `/give plov`                  | The slowest meal (3 s): good for "eating…" |
| `/give heatsink_hammer 4`     | A weapon you can see from far away         |
| `/give pc_case_helmet 4`      | A helmet, to see it replace your hat       |
| `/give copper_coil_greaves 4` | Leg armor                                  |
| `/tp bench`                   | To the nearest Fusion Workbench            |
| `/robots off`                 | No robots, so you can look around in peace |

---

## 4. Manual tests

Start `npm run dev`. Open `http://localhost:5173/?name=Dovud` and, in a second tab,
`http://localhost:5173/?name=Friend`. Each `?name=` has its own saved character.

### Test 1: the customizer

Click **Customize character**. Change the build, the height, the hair and a few colors. Expect: the
preview follows every click, the moves under it play, and you can turn the character by dragging.
Press **Randomize** a few times. Close with **Done** or **Esc**.

### Test 2: it's saved

Reload the page (F5). Expect: the same character. The other tab keeps its own.

### Test 3: a damaged save

In DevTools (F12) → Application → Local Storage, find `overclock-mall.profile.Dovud`. Change
`"hair":"..."` to `"hair":"banana"` and reload. Expect: everything else about your character is
still there, only the hair got a valid style again.

### Test 4: others see it

Start a match with both tabs and find each other. Expect: your friend looks the way they designed
themselves. Press **V** to see yourself in third person. In first person your hands have your skin
tone, and long sleeves show your shirt color.

### Test 5: animations

While the other tab watches: walk, sprint, jump, crouch (hold C), eat (`/give plov`, then 1-5) and
fuse at a workbench. Expect: matching movements, and "eating…" or "fusing…" above the name. Hit your
friend once: they flinch.

### Test 6: gear

Equip a helmet, greaves and a hammer (Tab, double-click) and press **V**. Expect: the hat is gone,
the greaves go around your shins, and you hold the hammer by its handle. Put a second weapon in the
other slot: it hangs on your back.

### Test 7: second laptop

Same Wi-Fi, `npm run host`, open the "Players join at" address on the other laptop. Expect: the
character you design on laptop A appears on laptop B, both in the match and after a restart of the
server.

### Test 8: try to cheat

```powershell
node tools/evil-client.mjs http://192.168.x.x:3000
```

New lines: a color with hidden CSS, a 50 m tall character and a made-up hairstyle are refused, extra
fields are removed, and a change during the match is ignored.

### Test 9: performance

`npm run bots -- 7` (bots get random characters), start the match and look at a group of them. Please
send me the FPS and draw calls from F3.

---

## 5. If something looks wrong

| You see                               | Likely cause and fix                                                                 |
| ------------------------------------- | ------------------------------------------------------------------------------------ |
| "Version mismatch (server 8, page 7)" | An old tab: press Ctrl+F5.                                                           |
| Your character changed in another tab | Two tabs without `?name=` share one save. Give each its own name.                    |
| Your character is new after a restart | Private windows forget localStorage when they close, and each browser has its own.   |
| "That character is not valid."        | The page and the server are different versions: run `npm run host` again and reload. |
| The preview is empty                  | Hardware acceleration may be off: check `chrome://gpu`.                              |

---

## 6. Commit

```text
feat: finish phase 7 character customization

- Tests for appearances, saved profiles, the server checks, poses,
  body shapes and gear (750 in total)
- Weapons point forward, armor faces the front, greaves and helmets
  fit the body
- Straps follow the chest; the preview fits tall characters and jumps
- Evil client speaks protocol 8 and attacks characters
- Guide, devlog, security, netcode and architecture docs
```

---

## 7. Next

Phase 8 is the full mall (4 floors and a basement, elevators, the food court, sealed boxes, the
Server Room and the Janitor boss) and the Mall Mayhem rules with timer, scores and results. It waits
for your "next".
