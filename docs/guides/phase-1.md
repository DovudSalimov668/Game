# Phase 1 guide: single-player movement in a basic mall

Plan, reasoning, commands and manual tests for Phase 1. Phase 0's guide still applies for
installing and the firewall.

---

## 1. The plan

### Files created or changed

| Path                                              | Why                                                                                                                                             |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared/src/physics/geometry.ts`                  | Boxes, rectangles, circle-vs-rectangle test, `subtractRects` (cuts the atrium hole out of a floor).                                             |
| `shared/src/physics/collisionWorld.ts`            | All solids + ramps in a broadphase grid for fast "what's near me?" queries.                                                                     |
| `shared/src/logic/movement.ts`                    | **The** movement code: walk, sprint + stamina, jump, gravity, crouch, collision, stepping, ramps. Shared so the server can run it in Phase 2.   |
| `shared/src/mallgen/*`                            | Seeded mall generator: 2 floors, atrium, 36 stores with fictional names, escalators, railings, fountain, benches/planters/kiosks, spawn points. |
| `shared/src/data/storeZones.json`                 | Store zones from spec 6.2 with neon colors and fictional brand names (data, not code).                                                          |
| `server/src/*`                                    | The welcome now includes the mall seed (`MALL_SEED` env var). Protocol version is now 2.                                                        |
| `client/src/render/*`                             | Turns the layout into meshes: merged geometry, sign atlas, escalators, materials, lights, fog.                                                  |
| `client/src/player/input.ts`                      | Keyboard (by physical key) and pointer-lock mouse look.                                                                                         |
| `client/src/player/localPlayer.ts`                | Runs the shared movement at a fixed 60 Hz and interpolates the camera.                                                                          |
| `client/src/debug/overlay.ts`                     | F3 debug overlay.                                                                                                                               |
| `client/src/ui/hud.ts`, `index.html`, `style.css` | Crosshair, stamina bar, floor label, connection pill, "Click to play" screen.                                                                   |
| `*.test.ts`                                       | 227 tests in total. The mall tests run 30 different seeds.                                                                                      |

### Libraries

Nothing new to install. `mergeGeometries` comes with Three.js (`three/addons/...`). We still don't
use a physics engine (Rapier, cannon-es): the spec asks for simple box collision, and our own
version runs identically on client and server and is easy to read. A physics engine would add
~1 MB and rigid-body behaviour we don't need for walking players.

---

## 2. Key concepts, explained

**Shared, deterministic movement.** `stepMovement(state, input, dt, world)` changes the state the
same way on every machine. Today only your browser runs it. In Phase 2 the server runs it too and is
the referee; your browser keeps running it to **predict** your movement so it feels instant.

**Fixed timestep.** Physics always advances in exact 1/60 s steps, whatever your FPS. If we used the
frame time directly, a 144 Hz laptop would jump slightly differently from a 30 FPS one. The camera
is drawn _between_ the last two steps (interpolation), so it still looks smooth.

**Cylinder collision, two passes.** First move sideways and push the player's circle out of every
wall it overlaps (pushing along the shortest direction is what makes you slide along walls). Then
move vertically and land on the highest floor/ramp under you. Boxes lower than 0.4 m above your feet
are stepped onto instead of blocking you. The spec said capsule: a cylinder feels the same in a
world of boxes and the math is simpler. I'll switch if you'd rather have a true capsule.

**Broadphase.** Checking the player against all ~700 boxes would work for one player, but the server
will do it for 8 players and robots. So the floor plan is divided into 8 m cells and we only check
the boxes in nearby cells. Same idea as a database index.

**Seeded generation without trig.** The mall generator avoids `Math.sin/tan/atan2` because the
JavaScript standard lets browsers differ in their last digits; `+ - * /` are exact everywhere.

**Draw calls.** Every separate mesh costs the CPU a command to the GPU. Merging all boxes of one
material into one geometry turns ~1,400 boxes into ~25 draw calls. All 36 neon signs share one
texture (an atlas) and one draw call. Press F3 to see the live count (about 30).

**Self-lit "lights".** Ceiling panels and neon are `MeshBasicMaterial`, which ignores lighting and
looks glowing. Only 4 real lights exist. Shadows are off for now: they're the most expensive feature
we could add and come back as a graphics option in Phase 9.

**Pointer Lock and `event.code`.** Mouse look needs the cursor captured (Pointer Lock); browsers
allow that only after a click, and Esc always releases it. Keys are read by physical position
(`KeyW`), so WASD works on Russian/Tajik keyboard layouts too.

**Player clip.** Above the atrium's glass railing there's an invisible wall up to 2.6 m. Without it,
you could jump from a bench over the railing and fall into the atrium by accident. (A test found
that bug.)

**Spec changes I made** (rule 7):

- Crouch is **C** (hold), not Ctrl, because Ctrl+W closes the browser tab and pages can't block it.
- **T** teleports to the next spawn point while exploring. **R** stays free for "vent heat" (Phase 5).
- Floor plan is 140 m × 70 m (spec: about 200 × 120) to keep Phase 1 light on 8 GB laptops; Phase 8
  grows it to 4 floors + basement once we can measure performance with real players.

---

## 3. Commands

From the project folder in PowerShell:

```powershell
npm install
npm run check
npm run host
```

`npm install` adds nothing new this time, but run it anyway after unzipping. `npm run check` should
end with **227 passed**. Then open `http://localhost:3000`.

Try other malls:

```powershell
$env:MALL_SEED="dushanbe"; npm start
```

Go back to the default seed with `Remove-Item Env:MALL_SEED`. Or, for a quick solo look, open
`http://localhost:3000/?seed=samarkand`.

> Have an old Phase 0 tab open? It will say "Version mismatch": the protocol version changed. Press
> Ctrl+F5.

---

## 4. Manual tests

### Test 1: first steps

Open the page and click **Click to play**. The mouse disappears.

- Look around with the mouse, walk with **W A S D**. Movement starts and stops quickly but not
  instantly (a short acceleration).
- Hold **Shift** while walking forward: faster, and a stamina bar appears at the bottom. Keep
  sprinting until it's empty: you drop back to walking speed. Stop, and after about a second the bar
  refills and then hides.
- **Space** jumps about 0.9 m. Jump onto a wooden bench (it's too high to just walk onto).
- Hold **C** to crouch: the camera lowers smoothly and you move slowly.

### Test 2: walls and glass

- Walk into a shop window and along it: you slide along the glass.
- Walk into a store through its door. There's an aisle straight back from the door between the shelf
  rows.
- Walk diagonally into a corner: you shouldn't jitter or get stuck.

### Test 3: escalators and the upper floor

- Find an escalator in the atrium (the big open hall in the middle, with the fountain). Walk onto the
  low end and up: the floor label (top left) changes to **Floor 1** at the top.
- Upstairs, run and jump at the glass railing around the atrium: you can't fall over it.
- Walk back down an escalator: you stay on the steps without "hopping".
- Try walking under an escalator from behind or the side: the metal side panels and back panel stop
  you.

### Test 4: F3 debug overlay

Press **F3**. Check:

- **FPS** on your laptop (write it down, and the draw calls, for the devlog).
- **draw calls** around 30, **triangles** around 16,000.
- **position** changes as you move; **floor** is 0 or 1; **state** says grounded/airborne/crouching/sprinting.
- **mall seed** is `overclock`, **ping** a few ms.

### Test 5: same seed, same mall, on two laptops

1. Host with `npm run host` (default seed) and open the game on both laptops (Phase 0, Test 5 has
   the Wi-Fi steps).
2. On both, click to play, press **F3**, and look at the store sign right in front of you at the first
   spawn point. Press **T** a few times on both, the same number of times: you should see the same
   stores in the same places.
3. Stop the server, start it with `$env:MALL_SEED="dushanbe"; npm start`, and refresh both laptops:
   both show a different (but again identical) mall. A message at the top says
   `Server mall seed: dushanbe`.

(You can't see each other yet: that's Phase 2.)

### Test 6: Esc, Alt+Tab, falling out

- Press **Esc**: the "Click to play" screen returns. If you click again immediately, Chrome may
  refuse (it blocks re-locking for about a second after Esc); the screen then says "The browser
  needs a second after Esc. Click again."
- Hold **W** and Alt+Tab away: when you come back you are not still walking.

### Test 7: try different keyboard layouts

Switch Windows to the Russian or Tajik layout (Win+Space) and move with the same physical keys.
WASD still works because we read physical key positions.

---

## 5. If something looks wrong

- **Low FPS (below 30):** make the browser window smaller to check if it's the GPU. Make sure the
  browser uses hardware acceleration (Chrome: Settings → System → "Use graphics acceleration when
  available"). Graphics presets come in Phase 9; tell me your FPS and draw calls from F3.
- **Mouse look feels too fast/slow:** the sensitivity is fixed for now (settings menu in Phase 9).
  Tell me and I'll change the default.
- **Stuck somewhere:** press **T**, then tell me the position from F3 and the seed, so I can
  reproduce it in a test.

---

## 6. Commit

```powershell
git add .
git commit
```

Suggested message:

```text
feat: phase 1 single-player movement in a seeded two-floor mall

- Shared deterministic movement: walk, sprint/stamina, jump, crouch,
  cylinder-vs-box collision with wall sliding, step-up, ramps
- Broadphase grid collision world
- Seeded mall generator: atrium, 36 stores with neon signs, escalators,
  railings, fountain, benches/planters/kiosks, spawn points
- Client: merged geometry (~30 draw calls), sign atlas, lights, fog,
  pointer-lock controls, fixed 60 Hz step with interpolation, F3 overlay
- Server sends the mall seed (MALL_SEED), protocol v2
- 227 tests incl. escalator climbs and railing checks over 30 seeds
```
