# Phase 3.1 guide: the night-mall look

A visual update between Phase 3 and Phase 4. It brings the look of your other build of this game
(the `Game` repository on GitHub) into Overclock Mall. **Only drawing changed.** Movement,
collision, loot, the server and the network protocol are exactly as in Phase 3, so a Phase 3
server and a Phase 3.1 browser still play together.

---

## 1. The plan

### What I took from your other build

I read its rendering and UI code (`client/src/render/lighting.ts`, `mall/materials.ts`,
`mall/textures.ts`, `buildFixtures.ts`, `buildStructure.ts`, `MallView.ts`, `style.css`) and
rebuilt the same ideas on top of our mall generator. I did not run or install that project.

| Idea from your build                                                            | Where it lives now                                 |
| ------------------------------------------------------------------------------- | -------------------------------------------------- |
| Darker night: blue-purple light, moon, thicker fog                              | `client/src/render/sceneSetup.ts`                  |
| Terrazzo floor tiles, acoustic ceiling tiles                                    | `client/src/render/textures.ts`                    |
| Soft pools of light on the floor under every lamp                               | `mallStyle.ts` + `mallBuilder.ts`                  |
| Neon signs spilling their color onto the floor                                  | `mallStyle.ts` (`addSignGlows`)                    |
| Neon strips on the atrium pillars and gallery edges                             | `mallStyle.ts` (`addPillarsAndGallery`)            |
| Colored floors inside stores, painted back-wall band                            | `mallStyle.ts` (`addStores`)                       |
| Gondola shelves stocked with products                                           | `mallStyle.ts` (`gondola`)                         |
| Checkout counter with a till and a glowing screen                               | `mallStyle.ts` (`counter`)                         |
| Framed shop windows (kick plate, top rail, mullions)                            | `mallStyle.ts` (`windowFrame`)                     |
| Food stalls with posts, canopy and a name board                                 | `mallStyle.ts` (`foodStall`)                       |
| Starry skylight in a dark shaft with purple neon                                | `textures.ts` + `mallBuilder.ts`                   |
| Failing fluorescent lights that flicker                                         | `mallStyle.ts` (`flickerLevel`) + `mallBuilder.ts` |
| Glassy panels, neon title, gradient buttons, cross crosshair, thin stamina line | `client/src/style.css`                             |
| Location pill with the store you're standing in                                 | `index.html`, `ui/hud.ts`, `main.ts`               |

### Files created or changed

| Path                                  | Why                                                                                  |
| ------------------------------------- | ------------------------------------------------------------------------------------ |
| `client/src/render/mallStyle.ts`      | **New.** All the decoration, computed from the layout. No collision.                 |
| `client/src/render/mallStyle.test.ts` | **New.** 6 tests: same for everyone, never hides loot, doesn't touch the layout.     |
| `client/src/render/mallBuilder.ts`    | Draws the decoration: light pools, store floors, instanced stock, flicker, skylight. |
| `client/src/render/materials.ts`      | Glow material with the fog fix, store-floor material, new glass and ceiling.         |
| `client/src/render/textures.ts`       | Seeded floor, ceiling, glow and night-sky textures.                                  |
| `client/src/render/sceneSetup.ts`     | Two lights only (no point lights), fog 20 to 105 m.                                  |
| `client/src/style.css`, `index.html`  | The new UI style; timer and location pill at the top center.                         |
| `client/src/ui/hud.ts`, `main.ts`     | `setLocation(floor, store)` and calling the mall's flicker every frame.              |

No new libraries. No server or shared code changed.

---

## 2. Key concepts, explained

**Fake lights are almost free; real lights are not.** A real `PointLight` makes the GPU do extra
math for every pixel of every lit surface, for every light. The mall has ~600 lamps. So, like your
other build, we keep only two real lights (a hemisphere light and the moon) and **fake** the rest:
the lamp panels are self-lit (`MeshBasicMaterial` ignores lights), and the light they "throw" on the
floor is a flat quad with a soft round texture. That is why Phase 3.1 even removed the two point
lights Phase 1 had.

**Additive blending.** The light pools use `AdditiveBlending`: their color is **added** to the
floor behind them. Adding can only brighten, never hide, so pools can overlap and never look like
stickers.

**The fog fix for additive glows.** Normal fog mixes every pixel toward the fog color. For an
additive glow that means "add fog color", so far-away pools would become bright patches.
`fadeAdditiveWithFog()` patches the shader (the GPU program Three.js writes for the material): it
replaces the fog step with `color *= 1 - fogAmount`, so a glow fades to nothing in the fog.

**Z-fighting and polygonOffset.** A decal lying exactly on the floor has the same depth as the
floor, so the GPU flips between the two every frame (flickering stripes). `polygonOffset` nudges
the decal toward the camera in the depth test only.

**Decoration never touches collision.** The shared generator still decides every solid box, and
the server never loads `mallStyle.ts`. Shelves are now drawn as gondolas (plinth, spine, end
panels, planks, stock), but **inside the same box** the server collides with. A test checks that
every product box stays inside a shelf box, so stock can never hide loot, which stands just in
front of the shelf faces.

**Its own random stream again.** Decoration (which shelf gaps are empty, which stall is called
what, which lights fail) uses `createRng("decor:<seed>")`. Using the mall's stream would change
the layout; using `Math.random()` would give every player different shelves. The textures are
seeded too now, so every laptop draws the same speckles.

**Instancing for the stock.** About 18,000 product boxes per mall are one `InstancedMesh` per
floor: 2-3 draw calls in total. Each copy has its own matrix (position and size) and color.

**Flicker without waste.** About 6% of the ceiling lights are failing. They're kept out of the
merged mall mesh and drawn as two small instanced meshes (panels and pools). Every frame
`flickerLevel(time, phase)` gives 1 (on) or 0.08 (nearly off) from sine waves, and we upload new
colors only when a light actually changed.

**CSS sibling selector.** `.timer:not([hidden]) ~ .floor-label` means "a floor label that comes
after a visible timer". When the match timer shows, the location pill moves under it, with no
JavaScript. That's why the timer moved above the label in `index.html`.

### Spec notes (rule 7)

- **Performance:** the stocked shelves add about 200,000 triangles. Modern integrated graphics
  handle that easily, but on your 8 GB laptop please send me the FPS from F3 (in a store and in the
  concourse). If it drops a lot, Phase 9's graphics presets get a "fewer products" switch earlier.
- **Kiosk names** are new fictional stall names (Samsa House, Tandoor Non, Chaikhana, Plov Center,
  Lagman Bar, Shashlik Grill, Kompot & Co, Silk Road Snacks). No real brands.
- I kept our own store names, layout and item colors; only the style moved over.

---

## 3. Commands

Unzip over a **fresh copy** (keep your Phase 3 folder as a backup), then from the project folder:

```powershell
npm install
npm run check
npm run dev
```

`npm install` adds nothing new. `npm run check` should end with **428 passed** (6 new tests in
`mallStyle.test.ts`). Open `http://localhost:5173`.

For the LAN test, as before:

```powershell
npm run host
```

---

## 4. Manual tests

### Test 1: the lobby

Open the game. The mall behind the lobby panel should be darker and bluer. The panel is glassy
(the mall shows through blurred), the title glows cyan with a pink haze, and **Start match** has a
cyan-to-pink gradient. Screenshot: `phase-3.1-lobby.png`.

### Test 2: the concourse

Start a match and look around:

- pools of warm light on the floor under the ceiling strips,
- each store sign spills its color onto the floor in front of the shop,
- shop windows have metal frames, the walls are lilac, the floor is light terrazzo,
- the cross crosshair (two thin lines) turns amber and opens up when you aim at an item.

Screenshot: `phase-3.1-concourse.png`.

### Test 3: inside stores

Walk into three different stores (or `/tp pc`, `/tp arcade`, `/tp supermarket` with cheats on):

- each store type has its own floor color (navy for PC, purple for Arcade, green for the market),
- shelves are stocked with boxes in that store's colors, with some gaps,
- a neon strip runs along the front of the lowest shelf board,
- the back wall has a dark colored band and a neon line near the ceiling,
- the counter has a dark top and a till with a green screen,
- the top pill says `GROUND FLOOR · <store name>`, and only `GROUND FLOOR` again in the concourse.

**Important:** loot must still be easy to see and pick up with **E** on every shelf level.
Screenshots: `phase-3.1-store-pc.png`, `phase-3.1-store-arcade.png`.

### Test 4: food stalls

Find a kiosk in the concourse: it now has posts, a colored canopy and a name board on both sides
(e.g. PLOV CENTER), plus a neon band. Food still lies on its counter. Screenshot:
`phase-3.1-food-stall.png`.

### Test 5: upper floor and sky

Go up an escalator. Cyan and pink neon lines run along the edge of the atrium opening, and the
pillars have vertical cyan strips. Look up through the atrium: stars and a moon haze in a dark
shaft with a purple neon rim. Screenshot: `phase-3.1-gallery.png`.

### Test 6: flickering lights

Walk along a concourse for a minute. A few ceiling lights stutter on and off now and then, and the
pool on the floor under them flickers with them.

### Test 7: two players (second laptop)

Host on laptop 1 (`npm run host`), join from laptop 2. Both must see the **same** empty shelf gaps,
the same stall names and the same failing lights in the same mall (same seed). Laptop 1 with a
Phase 3 build and laptop 2 with Phase 3.1 must also play together, because the protocol didn't
change.

### Test 8: speed

Press **F3** in a store and in the concourse. Draw calls should be around 100-110 with items, and
send me the FPS number from both places.

---

## 5. If something looks wrong

| You see                            | Likely cause and fix                                                            |
| ---------------------------------- | ------------------------------------------------------------------------------- |
| Bright fog-colored blobs far away  | The fog fix didn't compile: check the browser console (F12) for shader errors.  |
| Flickering stripes on store floors | Z-fighting: an old driver ignoring polygonOffset. Tell me your GPU.             |
| Everything very dark               | Monitor brightness or night-light mode; the mall is meant to be dim, not black. |
| Big FPS drop compared with Phase 3 | Send me the F3 numbers; the product count is one constant in `mallStyle.ts`.    |

---

## 6. Commit

```powershell
git add .
git commit
```

```text
feat: phase 3.1 night-mall look

- Two real lights only (hemisphere + moon), darker fog; all lamps
  are self-lit panels with additive light pools that fade in fog
- Seeded terrazzo floor, acoustic ceiling and night-sky textures
- Store floors in zone colors, back-wall bands, framed shop windows,
  sign spill on the concourse, neon on pillars and gallery edges
- Gondola shelves with instanced stock (inside the collision boxes),
  counters with tills, food stalls with canopies and name boards
- Starry skylight shaft; about 6% of ceiling lights flicker
- UI: glassy panels, neon title, gradient buttons, cross crosshair,
  thin stamina line, location pill with the current store
- Render-only: no server, shared or protocol change; 428 tests
- Style adapted from the author's other build of the game
```

---

## 7. Next

Phase 4 (fusion) waits for your "next". Crouch stays on **C** and the collection log goes on **J**,
as you chose.
