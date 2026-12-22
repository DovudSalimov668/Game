# Netcode

How Overclock Mall keeps 2–8 browsers in sync over a LAN. Phase 2
built the pipeline; combat, loot and robots use the same one. The current version is protocol 11: Phase
10 changed no message, but it added solid objects to the mall, and both sides must build the same mall.

## The one rule

**The server is the source of truth.** Clients send _what they want to do_ (inputs). The server
decides _what happened_ (positions, and later health, loot, damage) and tells everyone.

A client never sends "I am at x = 12" or "I hit him for 50". It sends "W and Shift are held, I'm
looking 90° left". The server runs the movement itself, so a modified client can't teleport or
speed-hack.

## Rates (spec 5.2)

| What                      | Rate                        | Where                                   |
| ------------------------- | --------------------------- | --------------------------------------- |
| Movement simulation step  | 60 Hz (fixed 1/60 s)        | `MOVEMENT.STEP_HZ`, client and server   |
| Client → server inputs    | 30 messages/s, 2 steps each | `client/src/main.ts` (`STEPS_PER_SEND`) |
| Server tick               | 30 Hz                       | `SERVER_TICK_HZ`, `server/src/Room.ts`  |
| Server → client snapshots | 20 Hz                       | `SNAPSHOT_HZ`                           |
| Ping / clock sync         | every 2 s                   | `PING_INTERVAL_MS`                      |

Why is the step 60 Hz but the tick 30 Hz? The _step_ is the size of one movement calculation and must
be identical on both sides. The _tick_ is how often the server wakes up; each tick it simply runs
however many steps' worth of input arrived (usually 2).

## Messages

All declared in `shared/src/types/messages.ts`; validated on the server with zod
(`server/src/validation.ts`).

```text
Client → Server                       Server → Client
───────────────────────────────       ───────────────────────────────
hello {protocolVersion,name,color}    (ack) welcome {yourId, serverTime, lobby}
setProfile {name,color}               lobbyState {phase, hostId, players[], settings}
setReady true|false                   matchStart {seed, endsAt, spawn}
updateSettings {seed,minutes,diff}*   snapshot {t, you{ack,state}, players[], tickMs}
startMatch*                           matchEnd {reason}
joinMatch                             chat {fromId,name,color,text,system}
input {inputs:[{seq,moveX,moveZ,      serverNotice {level,message}
        yaw,pitch,buttons}]}
chat {text}
adminCommand {command,...}*
ping (ack: serverTime)
pickup {worldId}                      worldItems {items[]}            (on entering a match)
drop {uid, count}                     worldItemsChanged {added[], removed[]}  (batched per tick)
useItem {uid}                         inventory {items[], weight, maxWeight}  (after each change)
cancelUse                             itemEvent {kind, item}          (pickup toast)
                                       * host only
```

Phase 3 (protocol 4) also adds `status` to your own snapshot (HP, energy, buffs with their end
times, what you're eating) and `using` to other players. Item messages are rate limited to a burst
of 8, then 6 per second.

Phase 4 (protocol 5) adds fusion:

```text
Client → Server                            Server → Client
───────────────────────────────            ───────────────────────────────────────────
fuse {benchId, uids[2-4]}                  fusion {state: started, endsAt, durationMs}
cancelFusion                               fusion {state: done, item, onFloor}
disassemble {benchId, uid}                 fusion {state: cancelled, reason}
rerollAffixes {benchId, uid, partUid}      fusion {state: disassembled | rerolled, ...}
                                           jackpot {playerName, itemName, x, y, z, until}  (everyone)
```

`snapshot` gets `benches: number[]` (workbenches someone is fusing at, for the sparks). Fusion
messages have their own bucket: a burst of 4, then 2 per second.

The important detail: **`fusion started` carries no result.** The server rolls the item only when
the channel is over, with a brand-new RNG seeded from `crypto.randomInt`. Until then the result
doesn't exist anywhere, so no packet sniffer or modified browser can peek at it.

Phase 5 (protocol 6) adds combat:

```text
Client → Server                            Server → Client
───────────────────────────────            ───────────────────────────────────────────
input … buttons: FIRE (8), AIM (16)        snapshot.you.combat {weapon, heat, gadget timers,
equip {uid, slot}                                 dead, protectedUntil, light, scan, armor}
unequip {slot}                             snapshot.players[] + dead, prot, w, hov, emp
selectWeapon {slot: 0|1}                   snapshot.projectiles[], zones[], deployables[]  (within 90 m)
useGadget {slot: 0|1}                      gear {id, gear}          (everyone; when it changes)
vent                                       fx {events[]}            (everyone; once per tick)
                                           feedback {hits[], hurts[]}  (only to who it concerns)
                                           killfeed {killer, weapon, victim}  (everyone)
                                           death {killer, weapon, respawnAt, dropped}  (the victim)
                                           inventory … + equipment
```

Why the attack button is a **bit in the input**, not its own "shoot" message: the input already
says where you stood and where you looked for that exact 1/60 s step. The server fires from that
step, so a shot leaves from exactly where your screen showed you, and the fire rate counts in the
same simulated time as movement (more inputs per second can't mean more shots).

Why `gear` is its own message and not part of every snapshot: what you wear changes a few times a
match, while snapshots go out 20 times a second. Sending gear only when it changes saves about
1 KB/s per player.

The spec listed `dt` inside each input. We **don't send dt**: every input is exactly one 1/60 s step.
If the client chose dt, a cheater could send `dt: 10` and move 10 seconds' worth per input.

## The pipeline for one key press

```text
 You press W                                        Server
 ───────────                                        ──────
 frame: input sampled
 step seq=41: stepMovement() locally  ─────┐
 (you move NOW: prediction)                │  input {seq 41, 42}
 step seq=42                               └────────────────────►  queue [41, 42]
                                                                  tick: stepMovement(41), (42)
                                                                  lastProcessedSeq = 42
                                           snapshot {ack 42, state}
 reconcile: drop inputs ≤ 42  ◄──────────────────────────────────
 state = server state
 replay inputs 43, 44, … on top
```

### Client-side prediction

`client/src/net/prediction.ts`. Every 1/60 s the client runs the **shared** `stepMovement` with your
input immediately, so movement responds with zero delay, and remembers the input as "pending".

### Server reconciliation

When a snapshot arrives with `ack = N` and your authoritative state:

1. drop pending inputs with `seq <= N` (the server has them),
2. set your state to the server's,
3. replay the remaining pending inputs.

Because client and server run identical code, the result is normally exactly where you already
were (F3 shows "last fix 0.0 cm"). When they disagree, you end up where the server says.

### Hiding corrections

A correction moves the predicted position instantly, which would look like a jump. Instead
`main.ts` keeps a _visual offset_ equal to the jump, draws you at `predicted + offset`, and shrinks
the offset to zero over a few frames (exponential decay, about 0.1 s). Corrections larger than 2 m
(respawn, being pushed far) snap immediately; smoothing a teleport would look like sliding.

### Entity interpolation (other players)

`client/src/net/interpolation.ts`. Snapshots arrive every 50 ms, frames every 4–16 ms. Other players
are drawn **100 ms in the past** (`INTERPOLATION_DELAY_MS`), where there's almost always a snapshot
before and after that moment, and positions are blended between the two. Angles blend the short
way round (350° → 10° passes through 0°).

Trade-off: others appear 100 ms behind where they really are. On a LAN that's invisible for
movement. For shooting (Phase 5) it matters, see "Lag compensation" below.

### Clock sync

`client/src/net/clock.ts`. Interpolation and the match timer need the _server's_ clock. Each ping
returns the server time `T`; with round-trip time `RTT`, the server clock is about `T + RTT/2` when
the reply arrives. The client keeps the lowest-RTT sample of the last 10 (least queueing delay) and
moves its estimate gently. Both sides use `performance.now()`, a monotonic clock that doesn't jump
when Windows adjusts the time.

## Server side

`server/src/Room.ts` (sockets, lobby, timers) and `server/src/Game.ts` (pure simulation, unit-tested
without sockets).

- **Input queue per player.** Inputs with an old or duplicate `seq` are dropped (no replays). At most
  60 inputs (1 s) are queued; extra ones fall off the front.
- **Time budget.** Each tick a player earns the real elapsed time as budget (max 0.25 s) and spends
  1/60 s per processed input. Sending inputs faster than real time therefore never makes you
  faster; the `evil-client` script proves it (600 inputs in one burst → 4.3 m in 1 s, normal walking
  distance).
- **No input, no movement.** If a player's inputs stop arriving (frozen tab), the server doesn't move
  them. The browser keeps sending idle inputs even while the mouse is released, so gravity still
  applies to someone standing in a menu.
- **Snapshots** go out when 50 ms of game time have accumulated (20 Hz from a 30 Hz tick).

Phase 6 (protocol 7) adds robots:

```text
Client → Server                            Server → Client
───────────────────────────────            ───────────────────────────────────────────
(nothing new: you hurt robots by           snapshot.robots[]  (within 70 m)
 shooting, the same FIRE bit)                [id, kind, x, y, z, yaw, hp, maxHp, state, pose]
adminCommand spawnRobot {kind}             fx: alarm, zap (taser), rhit (robot attack),
adminCommand robots {on|off|clear}             windup (Mech), rdie (robot destroyed)
  (host test cheats, cheats on only)       killfeed / death can name a robot
```

Robots are interpolated like other players (drawn 100 ms in the past, blended between snapshots).
Each robot is a plain array of 10 numbers instead of an object with field names: with 15 robots in
view that's about 600 bytes per snapshot instead of ~1,500. Measured with 4 fighting bots and a host
(5 players, 13-16 robots in view): 36-42 KB/s per client, of which robots are about 25%.

Phase 7 (protocol 8) adds characters:

```text
Client → Server                            Server → Client
───────────────────────────────            ───────────────────────────────────────────
hello {..., appearance?}                   lobbyState.players[].appearance
customizeUpdate {19 fields}                snapshot.players[].fus  (at a workbench)
  (not during your own match)
```

An appearance is 334 bytes of JSON. It's sent when someone joins or changes something, never 20 times
a second. The client waits for a 0.4 s pause before sending, because the lobby messages share a rate
limit of 3 per second. Being hurt needs no message: a client that sees another player's HP drop plays
the flinch.

Phase 8 (protocol 9) adds the full mall and Mall Mayhem:

```text
Client → Server                            Server → Client
───────────────────────────────            ───────────────────────────────────────────
interact {kind: box|door, id}              mallState {openedBoxes[], serverRoomOpen}
stopInteract                               scores {rows[]}            (at most 2 per second)
adminCommand {command: time, seconds}*     announce {text, tone}      (the PA)
                                           matchEnd {reason, results[]}
                                           * host only, test cheat
```

`snapshot.you.hold` tells you which box or door the server is timing for you, with start and end time.
The progress bar is drawn from it, so it can't run without the server's agreement. `fx` has three new
effects: `soap` (where a puddle will land and when), `phase` (the Janitor gets angrier) and `unbox`.
`interact` has its own bucket: a burst of 6, then 4 per second.

Phase 9 (protocol 10) adds pings and packs the snapshots:

```text
Client → Server                            Server → Client
───────────────────────────────            ───────────────────────────────────────────
mark {kind: item|robot|player, id}         mark {id, by, kind, x, y, z, what?, tier?, until}
mark {kind: spot, x, y, z}                   (everyone in the match)
```

The server looks up the position and the name of a pinged thing itself. `mark` has its own bucket: 3 at
once, then one every 2 seconds.

### Packed snapshots

`shared/src/logic/wire.ts` changes what travels, not what the game works with:

- other players are arrays, `[id, x, y, z, yaw, pitch, speed, hp, maxHp, flags]`, with eight yes/no facts
  and the weapon slot in `flags`,
- `you.status`, `you.combat` and `you.hold` are left out when they're the same as last time,
- empty lists are left out.

The server keeps one `SnapshotPacker` per player and match, the client one `SnapshotUnpacker`. Both start
fresh at `matchStart`, so the first snapshot is always complete. This only works because Socket.IO
delivers every message in order. Over UDP you'd have to confirm what arrived first.

| Snapshot             | Before      | After       |
| -------------------- | ----------- | ----------- |
| 4 players, 16 robots | 1,997 bytes | 1,032 bytes |
| 8 players, 21 robots | 3,005 bytes | 1,372 bytes |

Your own movement state stays at full precision (237 bytes). Rounding it would cause tiny corrections in
every snapshot.

### Elevators: synchronized by the clock

There is no elevator message. `elevatorState(elevator, serverTime)` returns the height, the open doors
and the next stop, and both sides call it. What has to be right is the time:

| Who                      | Uses the elevator at                                                          |
| ------------------------ | ----------------------------------------------------------------------------- |
| Server                   | the time of the tick                                                          |
| Client, predicting       | the server time at which this input will arrive (now + half the ping)         |
| Client, replaying inputs | the time stored with each input                                               |
| Client, drawing          | one step behind the prediction, like your own position                        |
| Client, drawing others   | they are 100 ms in the past, so passengers are moved to the cabin floor shown |

The server handles two inputs per tick with one clock value, so its elevator can be up to 33 ms away
from the predicted one. After a correction the client puts you back on the platform. The unit test
allows 2 cm of correction with 150 ms of delay.

### Interest management

`Game.snapshotFor()` only includes other players within `INTEREST_RADIUS` (90 m) of you. It saves
bandwidth and also limits wallhacks: a cheater can't see positions that are never sent. Since Phase 8
the server also checks the floors with `canShareView()`: the same floor, one floor apart, or both near
the atrium. Robots get the same filter. Items don't: they're sent once, for the whole mall.

## Bandwidth (measured)

With 8 players (1 host + 7 bots, `npm run bots -- 7`): 20 snapshots/s, about **20 KB/s per client**
(~160 KB/s total upload from the host), server tick **0.3–0.7 ms** out of the 33 ms budget. Most of
each snapshot is your own full-precision state (needed for exact reconciliation); others' positions
are rounded to millimetres.

Phase 3 adds your own status to each snapshot: about **25 KB/s per client** with 7 players, server
tick still 0.4–0.6 ms. World items aren't in snapshots at all: they're sent once on entering a match
(~250 items, about 40 KB) and then only as changes.

With 8 players the host now uploads about 190 KB/s in total (Phase 9). Future improvements if numbers
grow:

- binary encoding (e.g. `ArrayBuffer` with quantized 16-bit positions) instead of JSON: ~5× smaller,
- raw `ws` instead of Socket.IO (saves Socket.IO's small framing overhead).

## Lag compensation (future improvement)

When you shoot at someone, you aim at where _you see_ them, which is 100 ms + half your ping in the
past. A server checking the hit against their _current_ position could miss a perfect shot. **Lag
compensation** fixes that: the server keeps ~1 s of position history and, for a hitscan shot, rewinds
the target to the time the shooter saw before checking the hit.

On a LAN (1–5 ms ping) the error is small, so per the spec it's optional. Phase 5 checks hits
against the targets' current server positions; projectiles are slow enough that it doesn't matter
for them. If hitscan ever feels unfair on a slower network, this is the fix to add: keep a ring
buffer of every player's position per tick, and for a shot fired at server time `t`, test it
against positions from `t - (ping / 2) - 100 ms`.

## Determinism notes

- The mall generator uses only exactly-specified math, so every browser builds the identical mall.
- Movement uses `Math.sin/cos` of your look direction. Chrome/Edge and Node share the V8 engine
  (identical results); Firefox may differ in the last digit. Such a tiny difference just causes an
  invisible sub-millimetre correction.
