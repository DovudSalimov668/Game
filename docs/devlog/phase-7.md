# Devlog: Phase 7, character customization

Date: December 2026.

## What was built

- A **customizer** in the lobby: build, height, 8 skin tones, 8 hairstyles, 6 eye and 6 mouth
  styles, 4 shirts, 3 pants, 3 shoes, 5 hats, eyewear, neckwear and bags, with free color pickers.
  A 3D preview turns slowly, reacts to every click and can play six moves (walk, run, jump, eat...).
- **Randomize**, and a random character on your first visit, so four new players don't look alike.
- **Saved in the browser** (localStorage). A damaged or outdated save is repaired field by field.
- **Server sync** (protocol 8): your character is part of the lobby state. The server checks every
  field and refuses changes while you're in a match.
- A **new character model**: hips, neck, shoulders, elbows and knees, faces that blink, and X eyes
  when you're knocked out. No model or animation files, everything is computed.
- **Procedural animation**: idle, walk, run, jump, crouch, eat, fuse, aim, swing, flinch, knocked
  out. The poses blend, so you can run, aim and get hit at the same time.
- **Gear that fits**: helmets take off the hat, a hover pack takes off the bag, greaves go around
  the shins of every body type, and weapons point where you look.
- Name tags show **"eating…"** and **"fusing…"**. Your first-person hands have your skin and sleeves.

## Key concepts learned

- **One description, many uses.** An appearance is a flat object of ids and colors. The same object
  goes into localStorage, over the network, through validation and into the 3D model.
- **Strict at the server, forgiving at home.** The server refuses a bad message as a whole, because
  an honest client never sends one. The loader repairs your own old save, because you'd be annoyed
  to lose your character over one renamed hairstyle.
- **Allowlists for free input.** A color picker can produce 16 million values, too many for a list.
  A strict pattern (`#` and six hex digits, nothing else) does the same job.
- **Skeletons (forward kinematics).** The forearm is a child of the upper arm, so moving the
  shoulder moves the elbow and the hand along with it.
- **Blending poses.** Every action has an amount from 0 to 1 that fades in and out. Nothing snaps.
- **Merging geometry.** All shapes between two joints become one mesh with colors per vertex. A
  character is 11 draw calls, however many accessories it wears.
- **Coordinate systems.** Two parts of the code disagreed about which end of a weapon is the front.
  Writing the rule down in one place, with a test, fixed it for all weapons.
- **Debounce.** Dragging a slider fires dozens of events per second. The preview follows each one;
  the server gets one message after you pause for 0.4 s.

## Problems hit and how they were solved

| Problem                                                                                      | Fix                                                                                                                                     |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Other players held every weapon backwards: hammers by the head, rifles aimed at the shoulder | Item models lie along +X, but the character turned +X toward the shoulder. `gearFit.ts` now holds that rule, and 19 weapons are tested. |
| Visors and solar shields were on back to front                                               | Items show their details on +Z, characters face -Z: armor is now turned around.                                                         |
| Greaves put four tubes on two legs                                                           | One model holds both legs. It's split down the middle and each shin gets its own half.                                                  |
| The PC-case helmet was smaller than the head, so the face poked through the metal            | It's sized to the head now and sits on top like a hard hat, so you still see the face.                                                  |
| Straps and jacket fronts stuck out like planks                                               | One long box can't follow a round chest. Straps are now short pieces that each lie on the surface.                                      |
| A tall character's head left the picture during the jump preview                             | The camera leaves room for the tallest hat, and the preview hop is lower.                                                               |
| The geometry test ran for minutes                                                            | It called `expect` for every vertex of 320 characters. One check per array takes 2 s.                                                   |
| Screenshots missed the eating animation                                                      | Bread takes 0.5 s and the test machine has no GPU. The test player now eats bowl after bowl.                                            |
| The evil client still said "protocol 7", so the server refused it at the door                | Updated to protocol 8, with new character attacks.                                                                                      |

## Measurements

| What                                 | Number                                                      |
| ------------------------------------ | ----------------------------------------------------------- |
| Tests                                | 750 passed (Phase 6: 647)                                   |
| Draw calls per character             | 11, plus one per piece of gear (two for greaves)            |
| Triangles per character              | about 7,800 (median of 300 random ones), at most 11,300     |
| Building a character                 | about 5 ms, only when the look or the gear changes          |
| Size of an appearance on the network | 334 bytes, sent with the lobby state and never in snapshots |
| Browser test (swiftshader, no GPU)   | 0 page errors                                               |

FPS on a real GPU isn't measured yet. Eight characters are up to 90,000 triangles, so please note
the F3 numbers with several players in view.

## Screenshots to take

Save them in `docs/devlog/screenshots/`. My reference images are in `docs/devlog/reference/`.

| File                       | What it shows                                                |
| -------------------------- | ------------------------------------------------------------ |
| `phase-7-lobby.png`        | The lobby with your character turning                        |
| `phase-7-customizer.png`   | The customizer with a character you like                     |
| `phase-7-styles.png`       | Three or four very different characters                      |
| `phase-7-moves.png`        | The Run or Jump move in the preview                          |
| `phase-7-gear.png`         | Yourself in third person (V) with a helmet, armor and weapon |
| `phase-7-other-player.png` | Your friend's character on your laptop                       |
| `phase-7-eating.png`       | Someone eating, with "eating…" above the name                |
| `phase-7-fusing.png`       | Someone at a workbench, with "fusing…" above the name        |
| `phase-7-tests.png`        | The terminal with 750 passed tests                           |
