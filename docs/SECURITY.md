# Security notes

The game runs on a home or dorm Wi-Fi between friends, but the design still assumes **any client
may be malicious**: anyone can open DevTools and send hand-crafted Socket.IO messages. This file
lists what the design prevents and what it doesn't. The
sections follow the phases in which the code was written.

## In place since Phase 0

| Threat                                                                | Defense                                                                                                                                                               | Where                                               |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Malformed or hostile payloads crash the server                        | Every payload is treated as `unknown` and validated at runtime; missing ack callbacks are checked before calling                                                      | `server/src/validation.ts`, `server/src/hello.ts`   |
| Huge messages to burn CPU/RAM                                         | `maxHttpBufferSize` = 16 KB (Socket.IO default is 1 MB)                                                                                                               | `MAX_MESSAGE_BYTES` in `shared/src/constants.ts`    |
| Spamming actions (DoS, annoying other players)                        | Per-socket token-bucket rate limits on `pulse` and `ping`                                                                                                             | `server/src/rateLimit.ts`                           |
| XSS through player names                                              | Names sanitized server-side (control/zero-width/bidi chars and `<>&"'\`` removed, 16 chars max); UI only ever uses `textContent`, never `innerHTML`                   | `shared/src/logic/names.ts`, `client/src/ui/hud.ts` |
| Impersonation by look-alike names                                     | NFKC normalization and removal of zero-width/bidi-override characters                                                                                                 | same                                                |
| Log injection (fake lines or ANSI escape codes in the host's console) | Names have control chars removed and are logged through `JSON.stringify`                                                                                              | `server/src/hello.ts`                               |
| Acting before identifying                                             | A socket that hasn't completed `hello` can't trigger anything                                                                                                         | `server/src/hello.ts`                               |
| Client choosing its own id or color                                   | Ids (`p1`, `p2`…) and colors are assigned by the server                                                                                                               | `server/src/hello.ts`                               |
| Old/modified clients with a different protocol                        | `protocolVersion` check on hello                                                                                                                                      | `server/src/validation.ts`                          |
| Random websites making your browser join the server                   | No CORS configured: Socket.IO v4 refuses cross-origin browser connections                                                                                             | `server/src/hello.ts`                               |
| Script injection into the served page                                 | `Content-Security-Policy` (scripts and styles only from the server itself, no plugins, no framing), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` | `server/src/index.ts`                               |
| Server fingerprinting                                                 | `X-Powered-By` header disabled                                                                                                                                        | `server/src/index.ts`                               |
| Exposure on untrusted networks                                        | Firewall rule allows port 3000 on **Private** networks only                                                                                                           | README, Section 5                                   |

## Added in Phase 2

| Threat                                                           | Defense                                                                                                                    | Where                                  |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Malformed messages of any kind                                   | Every client message is checked against a zod schema; anything else is dropped                                             | `server/src/validation.ts`             |
| Teleport / position cheats                                       | Clients only send inputs; the server runs the movement code itself                                                         | `server/src/Game.ts`                   |
| Speed hacks (moveZ: 50, or sending inputs faster than real time) | Inputs limited to -1..1; each player gets only real elapsed time as simulation budget; queue capped at 1 s                 | `validation.ts`, `Game.tick()`         |
| Replaying old inputs                                             | Inputs with an already-seen `seq` are dropped                                                                              | `Game.queueInputs()`                   |
| Choosing your own `dt` (time step)                               | Not part of the protocol: every input is exactly 1/60 s                                                                    | `shared/src/types/messages.ts`         |
| Non-host starting matches, changing settings, kicking            | Host check on the server for every host action                                                                             | `server/src/Room.ts`                   |
| Bots or remote players taking over hosting                       | Host = a localhost connection first, else the first human; bots never host                                                 | `Room.hostId`                          |
| CSS injection via color                                          | Colors must be one of the 8 palette values                                                                                 | `validation.ts`                        |
| Chat XSS / spam / huge messages                                  | Chat sanitized, max 200 chars, shown with textContent, 4 burst + 1/s rate limit, 16 KB message limit closes the connection | `shared/src/logic/names.ts`, `Room.ts` |
| Wallhack via snapshots                                           | Interest management: only players within 90 m are sent                                                                     | `Game.snapshotFor()`                   |
| Impersonation by identical names                                 | Duplicate names get a number ("Dovud 2")                                                                                   | `Room.uniqueName()`                    |

## Added in Phase 3

| Threat                                                       | Defense                                                                                                     | Where                                  |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Creating or "upgrading" items                                | Items are rolled only on the server; no message carries item data from the client, only server-issued ids   | `shared/src/logic/items.ts`, `Game.ts` |
| Picking up items from across the mall                        | Server checks distance from the eyes (3 m + 0.35 m latency slack)                                           | `canReachItem()`, `Game.pickup()`      |
| Grabbing loot through walls or shop windows                  | Server ray-casts from the eyes to the item against every solid box                                          | `shared/src/logic/pickup.ts`           |
| Two players taking the same item (duplication)               | The item is removed in the same step that gives it; the second message finds nothing ("Someone was faster") | `Game.pickup()`, `LootSystem.take()`   |
| Carrying unlimited loot                                      | 30 kg limit checked on the server before adding                                                             | `shared/src/logic/inventory.ts`        |
| Dropping/eating items you don't own, negative or huge counts | uid format and count range checked by zod; ownership and stack size checked by the inventory code           | `validation.ts`, `removeItem()`        |
| Instant healing                                              | The server times the eating; effects apply only when it's done, and damage cancels it                       | `Game.finishEating()`                  |
| Pickup/drop spam, flooding the mall with items               | Item rate limit (8 burst, 6/s); at most 120 dropped items, which expire after 3 minutes                     | `Room.ts`, `LootSystem.drop()`         |
| Giving yourself items with the test cheats                   | `/give`, `/hurt`, `/tp` are host-only AND only work in dev mode or with `OVERCLOCK_CHEATS=1`                | `Room.ts`                              |
| Broken or malicious data files                               | `validateItemData()` stops the server at start if a JSON file references unknown items or has bad numbers   | `server/src/index.ts`                  |
| Tampered hotbar in localStorage                              | Only ids of real food are loaded; the hotbar is UI only, the server re-checks every use                     | `client/src/ui/hotbar.ts`              |

## Added in Phase 4

| Threat                                                                            | Defense                                                                                                      | Where                                |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| Predicting a fusion result, or "save-scumming" (rerolling)                        | Each fusion gets a fresh RNG seeded with `crypto.randomInt` on the server, rolled only when the channel ends | `Game.stepFusion()`                  |
| Choosing your own result or stats                                                 | The client sends only a bench id and item uids; `fuse()` runs on the server                                  | `shared/src/logic/fusion.ts`         |
| Fusing from anywhere in the mall                                                  | Server checks you stand within 1.8 m (+0.4 m slack) of a real bench, on its floor                            | `Game.benchInReach()`                |
| Fusing parts you don't own, the same part twice, 1 or 5+ parts, food, the keycard | `validateFusionInput()` plus ownership checks; zod caps the list at 6 uids                                   | `fusion.ts`, `validation.ts`         |
| Duplicating parts (drop them while they're on the bench)                          | Parts on the bench are locked: drop and eat refuse them until the fusion ends or is cancelled                | `Game.drop()`, `Game.use()`          |
| Instant fusion                                                                    | The server times the channel; getting hit or walking away cancels it and you keep the parts                  | `Game.stepFusion()`, `Game.damage()` |
| Two players on one bench                                                          | One fusion per bench at a time ("Someone else is using this workbench")                                      | `Game.benchBusy()`                   |
| Fusion spam                                                                       | Fusion rate limit (4 burst, 2/s)                                                                             | `Room.ts`                            |
| `/luck` (forced jackpot)                                                          | Host-only test cheat, only in dev mode or with `OVERCLOCK_CHEATS=1`                                          | `Room.ts`                            |
| Edited collection log in localStorage                                             | It's only a personal display; only known ids and sane counts are loaded                                      | `client/src/ui/collectionLog.ts`     |

## Added in Phase 5

| Threat                                                                             | Defense                                                                                                                                                                 | Where                                  |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| "I hit Dovud for 500 damage"                                                       | No message carries damage, a target or a hit. The client only sends a FIRE bit inside its input; the server casts the ray, moves the projectile and computes the damage | `server/src/systems/combat.ts`         |
| Rapid fire (more shots than the weapon allows)                                     | Attack cooldowns count in simulated input time; extra inputs never earn extra steps (Phase 2 budget)                                                                    | `Combat.onStep()`                      |
| Shooting while overheated, without energy, under EMP, while eating or fusing       | Checked per attack on the server                                                                                                                                        | `Combat.attack()`                      |
| Resetting heat or a gadget cooldown by unequipping and re-equipping                | Heat and cooldowns are stored per item uid, not per slot                                                                                                                | `PlayerCombat.heat`, `gadgetReadyAt`   |
| Shooting through walls                                                             | Every ray and projectile is tested against the mall's boxes; explosions need a clear line to you                                                                        | `Combat.hitscan()`, `explode()`        |
| Equipping items you don't own, parts or junk as weapons, a fake slot (`__proto__`) | zod allows only the 8 slot names; the server checks ownership and `equipError()`                                                                                        | `validation.ts`, `Combat.equip()`      |
| Being immortal: ignoring damage in your browser                                    | HP lives on the server; at 0 you're knocked out whatever your page shows                                                                                                | `Combat.lethal()`                      |
| Acting while dead (pick up your own loot bag, fire, use gadgets)                   | Every action checks `combat.dead`; inputs are thrown away until the respawn                                                                                             | `Game.ts`, `Combat`                    |
| Keeping all your parts on death                                                    | The server picks the 30% for the bag at random                                                                                                                          | `chooseLootDrop()`                     |
| Spawn camping                                                                      | 3 s spawn protection; respawn as far as possible from your killer and everyone else                                                                                     | `Combat.respawn()`, `Game.pickSpawn()` |
| Gadget / equip spam                                                                | Rate limits: gear 10 burst, 5/s; gadgets 4 burst, 2/s; plus each gadget's own cooldown                                                                                  | `Room.ts`                              |
| Moving a gadget to an impossible place (teleport into a wall)                      | Teleports and portals are placed by the server, stopping before walls                                                                                                   | `Combat.blink()`, `placeInFront()`     |
| `/give beam_rifle 5`, `/hurt`                                                      | Host-only test cheats, only in dev mode or with `OVERCLOCK_CHEATS=1`                                                                                                    | `Room.ts`                              |

Try the attacks yourself: `node tools/evil-client.mjs` (see the Phase 2 guide, Test 8, and the
Phase 3, 4 and 5 guides, Test 8).

## Added in Phase 6

| Threat                                                      | Defense                                                                                                                               | Where                          |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| "I destroyed the Mech" / "this robot is at 1 HP"            | Robots exist only on the server. No message names, moves or hurts a robot; only your shots (the FIRE bit) can reach one               | `server/src/systems/robots.ts` |
| Spawning robots next to someone, or turning them off        | `/spawn` and `/robots` are host-only test cheats, refused unless cheats are on; the robot kind must be one of the known kinds         | `Room.ts`, `validation.ts`     |
| Pulling every robot in the mall onto another player         | Robots have a leash (they give up and go home), a sight range, and only hear noise within a radius                                    | `RobotSystem`                  |
| Freezing mannequins forever with a fake look direction      | The look direction is part of every input already; you can only "look" from where you really are, with a clear line of sight          | `RobotSystem.updateWatched()`  |
| Hiding from robots behind a modified client                 | Robots see and hear from server positions; what your browser draws doesn't matter                                                     | `RobotSystem.sense()`          |
| Robots as a denial of service (huge numbers, long searches) | At most 60 robots; A\* searches are capped (4,000 cells per tick since Phase 8) and unreachable goals end instantly (connected areas) | `NavGrid`, `RobotSystem`       |

Robot positions within 70 m are in your snapshot, so a modified client could draw them through
walls: the same ESP limit as for players (below).

## Added in Phase 7

| Threat                                                          | Defense                                                                                                           | Where                              |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| CSS or HTML hidden in a color (`red;background:url(...)`)       | Colors must match `^#[0-9a-f]{6}$` exactly; styles must be on the shared lists                                    | `appearanceSchema`                 |
| Giant, tiny or invisible characters                             | Height is limited to 90-110%, and all 19 fields are required                                                      | `appearanceSchema`                 |
| Extra data smuggled to other players inside a character         | zod drops unknown fields before the character is stored and broadcast                                             | `appearanceSchema`                 |
| A small character that's harder to hit                          | Looks are never used in the game rules: collision and hit boxes are the same for everyone                         | `movement.ts`, `combat.ts`         |
| Changing looks in a fight to confuse people                     | `customizeUpdate` is ignored during your own match                                                                | `Room.ts`                          |
| Flooding everyone with lobby updates                            | `customizeUpdate` shares the lobby rate limit (10 at once, then 3 per second)                                     | `Room.ts`                          |
| A tampered or damaged localStorage save (including `__proto__`) | Only known fields are read, each one is checked, bad ones are replaced. The server checks everything again anyway | `repairAppearance()`, `profile.ts` |

## Added in Phase 8

| Threat                                                          | Defense                                                                                       | Where                              |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------- |
| Opening sealed boxes from anywhere, or instantly                | The server runs the 2 seconds and checks distance, floor and health on every tick of the hold | `Game.stepHold()`, `interact.ts`   |
| Opening the Server Room without the keycard                     | The card must be in your backpack on the server, at the start and at the end; it's used up    | `Game.startHold()`                 |
| Walking through a closed elevator door or the secret door       | They're boxes in the server's collision world. A client that removes them is moved back       | `MallWorld`                        |
| Changing your score                                             | No message contains points. They come from server events                                      | `server/src/systems/score.ts`      |
| Farming points by passing one rare part back and forth          | Every part gives its bonus once per match                                                     | `ScoreSystem.counted`              |
| Fake box ids, unknown kinds, junk data                          | zod allows `box` and `door` only, ids are checked against the layout                          | `validation.ts`, `parseInteract()` |
| Interact spam                                                   | Rate limit: 6 at once, then 4 per second                                                      | `Room.ts`                          |
| Ending the match early with `/time`                             | Host-only test cheat, only in dev mode or with `OVERCLOCK_CHEATS=1`                           | `Room.ts`                          |
| Names in announcements, scoreboard and results (HTML injection) | Everything is written with `textContent`                                                      | `client/src/ui/mayhem.ts`          |
| Seeing players and robots through floors                        | Positions two or more floors away are only sent when both places are near the atrium          | `canShareView()`                   |

## Added in Phase 9

| Threat                                                               | Defense                                                                                               | Where                           |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------- |
| Pings with false names, own text or HTML                             | The message has only a kind and an id; the server fills in the item, its rarity and the real position | `Game.mark()`, `markSchema`     |
| Pinging in someone else's name                                       | `by` is the id of the socket that sent it                                                             | `Game.mark()`                   |
| Pointing out things nobody could see (a wallhack for the whole room) | 70 m, a shared floor and a clear line from your eyes, checked on the server                           | `Game.mark()`                   |
| Ping spam                                                            | 3 at once, then one every 2 seconds, and at most 2 visible per player                                 | `Room.ts`, `addMark()`          |
| Player names leaving the LAN through text-to-speech                  | Only voices installed on the computer (`localService`), never online ones                             | `client/src/audio/announcer.ts` |
| A damaged or edited settings save                                    | Every field is checked and clamped; two actions can never end up on one key                           | `repairSettings()`              |
| Trapping the player's keyboard                                       | Esc, Ctrl, Alt, the Windows key and F5/F11/F12 can't be bound, so the page never fights the browser   | `bindings.ts`                   |

The map shows no other players on purpose, and the Server Room only after it was opened. Both are in
the client's data anyway (the layout comes from the seed), so this is a game rule and not a secret from
someone who modifies the client.

## Not prevented (yet, or by design)

- **No encryption (HTTP, not HTTPS).** Anyone on the same Wi-Fi could sniff game traffic. Acceptable
  for a LAN game between friends; nothing secret is sent. Self-signed HTTPS on a LAN causes browser
  warnings that are worse for usability.
- **No authentication.** Anyone who can reach the host's IP can join and pick any name, including a
  friend's name. Possible future fix: a room password typed by the host.
- **Host spoofing on the same computer:** any program on the host laptop connects from localhost and counts as host. That's by design (spec 5.5); it's your own laptop.
- **Aim/position precision:** a cheater can still read every position that IS sent to them (within 90 m).
- **Loot ESP:** every item in the mall (and its rarity) is sent to every player, so a modified
  client could highlight Quantum items through walls, including the ones in the Server Room. The evil
  client counts them. Sending only nearby items is possible later if it matters; for a LAN game
  between friends the simpler design wins.
- **Wallhacks / ESP**: from Phase 2 on, interest management will avoid sending far-away entities,
  but anything inside your snapshot radius is in your browser's memory and can be read.
- **Aimbots / macros**: the server can check that inputs are physically possible (rates, ranges),
  but can't tell a perfect human from a script. The look direction is part of every input, so an
  aimbot that snaps to heads is indistinguishable from very fast hands.
- **Wi-Fi Scanner marks** (enemies and loot) are drawn by the client from positions it already receives (within 90 m).
  A cheater could draw them all the time; that's the same ESP limit as above.
