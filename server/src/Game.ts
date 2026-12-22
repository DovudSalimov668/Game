import { randomInt } from 'node:crypto';
import {
  addItem,
  applyDamage,
  applyEffects,
  buildCollisionWorld,
  buildNavGrid,
  ROBOT_AI,
  type NavGrid,
  type RobotKind,
  canShareView,
  COMEBACK,
  INTERACT,
  interactBox,
  interactDistance,
  PA_CALLS,
  rollLoot,
  SEALED_BOX,
  type AnnouncePayload,
  type InteractTarget,
  type MallStatePayload,
  type MallWorld,
  type ResultRow,
  type ScoreRow,
  forgeFused,
  isEmpd,
  isTier,
  maxCarryKg,
  COMBAT_RULES,
  type EquipSlot,
  type GearPayload,
  canReachItem,
  circleOverlapsRect,
  createInventory,
  createMoveState,
  createRng,
  createStatus,
  describeBuff,
  disassemble,
  distanceToWorkbench,
  fuse,
  fusionChannelSeconds,
  JACKPOT_BEAM_MS,
  makeConsumable,
  onWorkbenchFloor,
  rerollAffixes,
  validateFusionInput,
  WORKBENCH_LEAVE_RANGE,
  WORKBENCH_RANGE,
  WORKBENCH_SERVER_SLACK,
  eyeHeight,
  findItem,
  generateMall,
  getItemDef,
  INPUT_TIME_BUDGET_S,
  INTEREST_RADIUS,
  inventoryWeight,
  itemDisplayName,
  makeItem,
  maxHpOf,
  maxEnergyOf,
  MAX_QUEUED_INPUTS,
  MOVEMENT,
  PICKUP_SERVER_SLACK,
  raycastBoxes,
  removeItem,
  staminaRegenMultiplier,
  startUse,
  stepMovement,
  stepStatus,
  type ConsumableDef,
  type FusionEventPayload,
  type ItemInstance,
  type JackpotPayload,
  MARK,
  robotCenterY,
  type Box,
  type MarkPayload,
  type MarkTarget,
  type Solid,
  type Workbench,
  type InputCommand,
  type Inventory,
  type InventoryPayload,
  type ItemEventPayload,
  type MallLayout,
  type MatchSettings,
  type MoveState,
  type PlayerSnapshot,
  type PlayerStatus,
  type Rng,
  type SnapshotPayload,
  type SpawnPoint,
  type StatusView,
  type WorldItemsChangedPayload,
} from '@overclock/shared';
import {
  Combat,
  createPlayerCombat,
  type CombatEvents,
  type CombatHost,
  type PlayerCombat,
} from './systems/combat';
import { LootSystem } from './systems/loot';
import { RobotSystem, type RobotHost } from './systems/robots';
import { ScoreSystem, type PlayerProfile } from './systems/score';

const STEP = 1 / MOVEMENT.STEP_HZ;
const KILL_Y = -30;
/** Spawn at least this far from other players, and from robots (metres). */
const SPAWN_PLAYER_DISTANCE = 28;
const SPAWN_ROBOT_DISTANCE = 14;

export interface GamePlayer {
  readonly id: string;
  state: MoveState;
  /** Inputs received but not simulated yet, oldest first. */
  readonly queue: InputCommand[];
  /** Highest seq accepted into the queue (older/duplicate seqs are dropped). */
  lastQueuedSeq: number;
  /** Highest seq actually simulated: sent back as `ack` for reconciliation. */
  lastProcessedSeq: number;
  /** Seconds of simulation this player is allowed to use right now. */
  budget: number;
  /** Health, energy, buffs, eating (Phase 3). */
  readonly status: PlayerStatus;
  readonly inventory: Inventory;
  /** Phase 4: the fusion in progress (parts are locked until it ends). */
  fusion: { benchId: number; uids: string[]; endsAt: number } | null;
  /** Makers in the backpack: uid → server time (ms) of their next food. */
  readonly makers: Map<string, number>;
  /** Phase 5: equipment, weapon heat, gadget cooldowns, death and respawn. */
  readonly combat: PlayerCombat;
  /** Phase 8: the sealed box or door this player is opening right now. */
  hold: { target: InteractTarget; startedAt: number; endsAt: number; hp: number } | null;
}

/** Result of an item action. `reason` is shown to the player when it fails. */
export type ItemResult = { ok: true } | { ok: false; reason: string; quiet?: boolean };

/** Things the Room has to send out after a tick or an action. */
/** You can see (and ping) through shop windows. */
function isGlass(box: Box): boolean {
  return (box as Partial<Solid>).material === 'glass';
}

export interface GameEvents {
  /** Players whose backpack changed (they get a fresh `inventory` message). */
  inventories: string[];
  itemEvents: { playerId: string; payload: ItemEventPayload }[];
  world: WorldItemsChangedPayload | null;
  fusionEvents: { playerId: string; payload: FusionEventPayload }[];
  jackpots: JackpotPayload[];
  /** Phase 5: shots, hits, deaths, the killfeed and gear changes. */
  combat: CombatEvents;
  /** Phase 8: the PA, opened boxes and doors (null = no change), the scoreboard. */
  announcements: AnnouncePayload[];
  mallState: MallStatePayload | null;
  notices: { playerId: string; message: string }[];
  /** Phase 9: pings, for everyone in the match. */
  marks: MarkPayload[];
}

/** Server-side lookups the Game needs from the Room (names for announcements). */
export interface GameOptions {
  /** Random source for spawns and loot (tests pass a seeded one). */
  random?: () => number;
  /**
   * Seed for each fusion's RNG. Default: crypto-random, so nobody (not even
   * someone who knows the match seed) can predict a fusion result.
   */
  fusionSeed?: () => number;
  nameOf?: (id: string) => string;
  /** Accent color of a player (killfeed). */
  colorOf?: (id: string) => string;
  /** Phase 6: robots on (default). Unit tests about other things turn them off. */
  robots?: boolean;
}

/**
 * Robots' maps, one per mall seed. Building one takes ~60 ms, and every match
 * on the same seed has the same mall, so we keep the last few.
 */
const navCache = new Map<string, NavGrid>();
function navFor(layout: MallLayout, world: MallWorld): NavGrid {
  let nav = navCache.get(layout.seed);
  if (!nav) {
    nav = buildNavGrid(layout, world);
    if (navCache.size >= 4) navCache.delete(navCache.keys().next().value!);
    navCache.set(layout.seed, nav);
  }
  return nav;
}

/**
 * One running match: the mall, the players in it, and the authoritative
 * simulation. Has no idea about sockets or timers, which makes it easy to
 * unit-test: tests call `tick()` themselves with whatever time step they want.
 */
export class Game implements CombatHost, RobotHost {
  readonly settings: MatchSettings;
  readonly layout: MallLayout;
  readonly world: MallWorld;
  readonly loot: LootSystem;
  /** Server time (ms) when the match ends. */
  endsAt: number;
  /** Phase 8: points and statistics. */
  readonly scores = new ScoreSystem();
  /** Phase 8: box id → server time when it's sealed again. */
  private readonly openedBoxes = new Map<number, number>();
  private mallStateChanged = false;
  private announcements: AnnouncePayload[] = [];
  private notices: { playerId: string; message: string }[] = [];
  /** Next line of PA_CALLS to read out. */
  private nextCall = 0;
  private readonly players = new Map<string, GamePlayer>();
  /** Phase 9: pings since the last drain. */
  private marks: MarkPayload[] = [];
  private nextMarkId = 1;
  /** Random source for spawns, loot and combat spread (tests pass a seeded one). */
  readonly random: () => number;
  /** Item rolls. Seeded from `random`, so tests can make them repeatable. */
  private readonly itemRng: Rng;
  private nextUid = 1;
  /** Server clock (ms) of the current tick. */
  now: number;
  private readonly dirtyInventories = new Set<string>();
  private itemEvents: GameEvents['itemEvents'] = [];
  private fusionEvents: GameEvents['fusionEvents'] = [];
  private jackpots: JackpotPayload[] = [];
  private readonly fusionSeed: () => number;
  /** Players whose next fusion is a jackpot (the /luck test cheat). */
  private readonly lucky = new Set<string>();
  readonly nameOf: (id: string) => string;
  readonly colorOf: (id: string) => string;
  readonly combat: Combat;
  /** Phase 6: the robots' map of this mall (walkable cells + escalator links). */
  readonly nav: NavGrid;
  readonly robots: RobotSystem;
  /** Sprinting is noisy: when each player may next "make noise". */
  private readonly nextFootstepNoise = new Map<string, number>();

  constructor(
    settings: MatchSettings,
    nowMs: number,
    random: () => number = Math.random,
    options: Omit<GameOptions, 'random'> = {},
  ) {
    this.settings = settings;
    this.fusionSeed = options.fusionSeed ?? (() => randomInt(0, 0xffffffff));
    this.nameOf = options.nameOf ?? ((id) => id);
    this.colorOf = options.colorOf ?? (() => '#ffffff');
    this.layout = generateMall(settings.seed);
    this.world = buildCollisionWorld(this.layout);
    this.world.time = nowMs;
    this.endsAt = nowMs + settings.matchMinutes * 60_000;
    this.random = random;
    this.now = nowMs;
    this.itemRng = createRng(Math.floor(random() * 0xffffffff));
    this.loot = new LootSystem(
      this.layout.lootSpots,
      this.itemRng,
      () => this.newUid(),
      (spot) => this.luckAt(spot.x, spot.y, spot.z),
    );
    while (this.nextCall < PA_CALLS.length && this.endsAt - nowMs <= PA_CALLS[this.nextCall]!.at)
      this.nextCall++;
    this.combat = new Combat(this);
    this.nav = navFor(this.layout, this.world);
    this.robots = new RobotSystem(this, this.combat);
    if (options.robots === false) this.robots.enabled = false;
  }

  /** Something loud happened: robots nearby come to look (Phase 6). */
  noise(x: number, y: number, z: number, radius: number): void {
    this.robots.noise(x, y, z, radius);
  }

  allPlayers(): Iterable<GamePlayer> {
    return this.players.values();
  }

  markInventory(id: string): void {
    this.dirtyInventories.add(id);
  }

  dropAtFeet(player: GamePlayer, item: ItemInstance): void {
    const [x, y, z] = this.dropPosition(player);
    this.loot.drop(item, x, y, z, this.now);
  }

  get playerCount(): number {
    return this.players.size;
  }

  has(id: string): boolean {
    return this.players.has(id);
  }

  getPlayer(id: string): GamePlayer | undefined {
    return this.players.get(id);
  }

  /** Adds a player at the spawn point farthest from everyone else. */
  addPlayer(id: string): SpawnPoint {
    const spawn = this.pickSpawn(id);
    this.players.set(id, {
      id,
      state: createMoveState(spawn.x, spawn.y, spawn.z, spawn.yaw),
      queue: [],
      lastQueuedSeq: -1,
      lastProcessedSeq: -1,
      budget: 0,
      status: createStatus(),
      inventory: createInventory(),
      fusion: null,
      makers: new Map(),
      combat: createPlayerCombat(this.now),
      hold: null,
    });
    this.scores.add(id);
    return spawn;
  }

  removePlayer(id: string): void {
    this.scores.leave(id);
    this.players.delete(id);
    this.nextFootstepNoise.delete(id);
    this.combat.removePlayer(id);
    this.dirtyInventories.delete(id);
  }

  /**
   * Accepts already-validated inputs. Inputs with a seq we've already seen are
   * dropped (stops replaying old inputs). The queue is capped, so a client
   * flooding inputs only loses its oldest ones.
   */
  queueInputs(id: string, inputs: readonly InputCommand[]): void {
    const player = this.players.get(id);
    if (!player) return;
    for (const input of inputs) {
      if (input.seq <= player.lastQueuedSeq) continue;
      player.queue.push(input);
      player.lastQueuedSeq = input.seq;
    }
    if (player.queue.length > MAX_QUEUED_INPUTS) {
      player.queue.splice(0, player.queue.length - MAX_QUEUED_INPUTS);
    }
  }

  /**
   * Advances the world by `dtSeconds` of real time. `nowMs` is the server
   * clock after this tick (buff timers are stored as server times).
   *
   * Each player earns `dtSeconds` of simulation budget and spends 1/60 s per
   * input step. A speed hacker who sends 120 inputs per second still only gets
   * 60 steps per second simulated; the extra ones wait in the queue and fall
   * off its end. Budget is capped, so after a long Wi-Fi stall a player can
   * catch up a little but can't "fast-forward".
   */
  tick(dtSeconds: number, nowMs: number = this.now + dtSeconds * 1000): void {
    this.now = nowMs;
    // Elevators move with the clock (they're part of the world, see elevator.ts).
    this.world.time = nowMs;
    for (const player of this.players.values()) {
      const at = player.state;
      const platform = this.world.carry(at.x, at.y, at.z);
      if (platform !== null && at.vy <= 0) at.y = platform;
      this.stepHold(player);
      if (player.combat.dead) {
        // Knocked out: inputs are thrown away (but acknowledged, so the
        // browser's prediction doesn't pile them up while you wait).
        player.lastProcessedSeq = Math.max(player.lastProcessedSeq, player.lastQueuedSeq);
        player.queue.length = 0;
        player.budget = 0;
        this.combat.afterInputs(player, dtSeconds);
        continue;
      }
      this.finishEating(player);
      this.stepFusion(player);
      this.stepMakers(player);
      stepStatus(player.status, dtSeconds, nowMs);
      // Buffs and gear change how you move. The values travel inside the
      // movement state, so your browser predicts with exactly the same speed.
      const eating = player.status.using ? getItemDef(player.status.using.defId) : undefined;
      this.combat.beforeInputs(player, eating?.kind === 'consumable' ? eating.useSlow : 1);
      player.state.staminaRegenMul = staminaRegenMultiplier(player.status);

      player.budget = Math.min(player.budget + dtSeconds, INPUT_TIME_BUDGET_S);
      while (player.queue.length > 0 && player.budget >= STEP - 1e-9) {
        const input = player.queue.shift()!;
        stepMovement(player.state, input, STEP, this.world);
        player.lastProcessedSeq = input.seq;
        player.budget -= STEP;
        this.combat.onStep(player, input);
        if (player.state.y < KILL_Y) this.combat.fell(player);
        if (player.combat.dead) break;
      }
      this.combat.afterInputs(player, dtSeconds);
      // Sprinting footsteps carry a few metres (robots hear them).
      const s = player.state;
      if (s.sprinting && s.grounded && nowMs >= (this.nextFootstepNoise.get(player.id) ?? 0)) {
        this.nextFootstepNoise.set(player.id, nowMs + 500);
        this.noise(s.x, s.y, s.z, ROBOT_AI.noise.sprint);
      }
    }
    this.combat.tick(dtSeconds);
    this.robots.tick(dtSeconds);
    this.loot.tick(nowMs);
    this.stepBoxes();
    this.stepAnnouncements();
  }

  // ------------------------------------------------------ mall mayhem ---

  get serverRoomOpen(): boolean {
    return this.world.serverRoomOpen;
  }

  announce(text: string, tone: AnnouncePayload['tone'] = 'info'): void {
    this.announcements.push({ text, tone });
  }

  /** CombatHost: points for the killer, and the end of a streak is news. */
  playerDied(victimId: string, killerId: string | null): void {
    this.scores.death(victimId, killerId);
  }

  /** CombatHost: last place gets a free chocolate milk (spec 12). */
  playerRespawned(player: GamePlayer): void {
    if (!this.scores.isTrailing(player.id)) return;
    const def = getItemDef(COMEBACK.gift);
    if (def?.kind !== 'consumable') return;
    const milk = makeConsumable(def, this.newUid());
    if (!addItem(player.inventory, milk)) return;
    this.dirtyInventories.add(player.id);
    this.itemEvents.push({ playerId: player.id, payload: { kind: 'made', item: milk } });
    this.notices.push({
      playerId: player.id,
      message: 'Comeback help: a free Chocolate Milk, and better loot around you.',
    });
  }

  /** RobotHost */
  robotKilled(killerId: string, kind: RobotKind): void {
    this.scores.robot(killerId, kind);
  }

  /** RobotHost: loot luck of one player. */
  luckOf(id: string): number {
    return this.scores.isTrailing(id) ? COMEBACK.luck : 0;
  }

  /** Shelves restock with better luck while someone in last place is near. */
  private luckAt(x: number, y: number, z: number): number {
    for (const p of this.players.values()) {
      const s = p.state;
      if (Math.abs(s.y - y) > 3 || Math.hypot(s.x - x, s.z - z) > COMEBACK.luckRadius) continue;
      if (this.scores.isTrailing(p.id)) return COMEBACK.luck;
    }
    return 0;
  }

  /**
   * Starts opening a sealed box or the Server Room door. Checked here and
   * again on every tick until it's done: distance, line of sight, busy hands.
   */
  startHold(id: string, target: InteractTarget): ItemResult {
    const player = this.players.get(id);
    if (!player) return { ok: false, reason: 'Not in the match.', quiet: true };
    if (player.combat.dead) return { ok: false, reason: 'You are knocked out.', quiet: true };
    if (player.fusion || player.status.using)
      return { ok: false, reason: 'Your hands are busy.', quiet: true };
    if (target.kind === 'box' && this.openedBoxes.has(target.id))
      return { ok: false, reason: 'Someone was faster.', quiet: true };
    if (target.kind === 'door') {
      if (this.serverRoomOpen) return { ok: false, reason: 'It is open.', quiet: true };
      if (!this.keycardOf(player))
        return { ok: false, reason: 'Locked. A small light blinks red: it wants a keycard.' };
    }
    if (!this.canReachTarget(player, target))
      return { ok: false, reason: 'Too far away.', quiet: true };
    const seconds = target.kind === 'box' ? INTERACT.BOX_SECONDS : INTERACT.DOOR_SECONDS;
    player.hold = {
      target,
      startedAt: this.now,
      endsAt: this.now + seconds * 1000,
      hp: player.status.hp,
    };
    return { ok: true };
  }

  stopHold(id: string): void {
    const player = this.players.get(id);
    if (player) player.hold = null;
  }

  private keycardOf(player: GamePlayer): ItemInstance | undefined {
    return player.inventory.items.find((i) => i.defId === INTERACT.KEYCARD);
  }

  private canReachTarget(player: GamePlayer, target: InteractTarget): boolean {
    const box = interactBox(this.layout, target);
    if (!box) return false;
    const s = player.state;
    if (interactDistance(box, s.x, s.y, s.z) > INTERACT.RANGE + INTERACT.SERVER_SLACK) return false;
    // No opening boxes through a shop window: a clear line from your eyes to its lid.
    const eye = s.y + eyeHeight(s);
    const dx = (box.minX + box.maxX) / 2 - s.x;
    const dy = Math.min(box.maxY, s.y + 1.2) - eye;
    const dz = (box.minZ + box.maxZ) / 2 - s.z;
    const distance = Math.hypot(dx, dy, dz);
    const same = (b: { minX: number; minY: number; minZ: number }) =>
      b.minX === box.minX && b.minY === box.minY && b.minZ === box.minZ;
    return raycastBoxes(this.world, s.x, eye, s.z, dx, dy, dz, distance, same) >= distance - 1e-6;
  }

  private stepHold(player: GamePlayer): void {
    const hold = player.hold;
    if (!hold) return;
    // Getting hurt, walking away or being knocked out interrupts it.
    const hurt = player.status.hp < hold.hp - 0.01;
    hold.hp = player.status.hp;
    if (hurt || player.combat.dead || !this.canReachTarget(player, hold.target)) {
      player.hold = null;
      return;
    }
    if (hold.endsAt > this.now) return;
    player.hold = null;
    if (hold.target.kind === 'box') this.openBox(player, hold.target.id);
    else this.openServerRoom(player);
  }

  private openBox(player: GamePlayer, boxId: number): void {
    const box = this.layout.sealedBoxes[boxId];
    if (!box || this.openedBoxes.has(boxId)) return;
    this.openedBoxes.set(boxId, this.now + INTERACT.BOX_REFILL_SECONDS * 1000);
    this.mallStateChanged = true;
    this.scores.openedBox(player.id);
    const x = (box.minX + box.maxX) / 2;
    const z = (box.minZ + box.maxZ) / 2;
    const [min, max] = INTERACT.BOX_ITEMS;
    const count = this.itemRng.int(min, max);
    const luck = INTERACT.BOX_LUCK + this.luckOf(player.id);
    for (let i = 0; i < count; i++) {
      const item = rollLoot(box.zone, this.itemRng, this.newUid(), luck);
      // Side by side on top of the box.
      const offset = (i - (count - 1) / 2) * (SEALED_BOX.WIDTH / 3);
      this.loot.drop(item, x + offset, box.maxY, z, this.now);
    }
    this.combat.pushFx({ k: 'unbox', p: [x, box.maxY, z] });
    this.noise(x, box.minY, z, INTERACT.BOX_NOISE);
  }

  private openServerRoom(player: GamePlayer): void {
    const card = this.keycardOf(player);
    if (!card || this.serverRoomOpen) return;
    removeItem(player.inventory, card.uid, 1, () => this.newUid());
    this.dirtyInventories.add(player.id);
    this.world.serverRoomOpen = true;
    this.mallStateChanged = true;
    const door = this.layout.secretDoor;
    this.noise(door.minX, door.minY, (door.minZ + door.maxZ) / 2, INTERACT.DOOR_NOISE);
    this.announce(`${this.nameOf(player.id)} opened the secret Server Room!`, 'warning');
  }

  /** Opened boxes are refilled after a while, when nobody stands next to them. */
  private stepBoxes(): void {
    for (const [id, at] of this.openedBoxes) {
      if (at > this.now) continue;
      const box = this.layout.sealedBoxes[id]!;
      const near = [...this.players.values()].some(
        (p) => interactDistance(box, p.state.x, p.state.y, p.state.z) < 8,
      );
      if (near) continue;
      this.openedBoxes.delete(id);
      this.mallStateChanged = true;
    }
  }

  private stepAnnouncements(): void {
    const left = this.endsAt - this.now;
    while (this.nextCall < PA_CALLS.length && left <= PA_CALLS[this.nextCall]!.at) {
      const call = PA_CALLS[this.nextCall++]!;
      // Skipped far past it (the /time cheat)? Then stay quiet.
      if (left > call.at - 3000) this.announce(call.text, call.at > 60_000 ? 'info' : 'warning');
    }
  }

  /**
   * Phase 9: a ping (middle mouse). The client says what it points at; WE look
   * up where that is and what it's called, and only if this player could see
   * it: near enough, a shared floor, and nothing solid in between.
   */
  mark(id: string, target: MarkTarget): ItemResult {
    const player = this.players.get(id);
    if (!player || player.combat.dead)
      return { ok: false, reason: 'You are knocked out.', quiet: true };
    const found = this.markedThing(id, target);
    if (!found) return { ok: false, reason: 'Nothing there.', quiet: true };
    const s = player.state;
    const eye = s.y + eyeHeight(s);
    const dx = found.x - s.x;
    const dy = found.y - eye;
    const dz = found.z - s.z;
    const distance = Math.hypot(dx, dy, dz);
    if (distance > MARK.RANGE) return { ok: false, reason: 'Too far away.', quiet: true };
    const free = raycastBoxes(this.world, s.x, eye, s.z, dx, dy, dz, distance, isGlass);
    if (free < distance - MARK.SIGHT_SLACK || !canShareView(this.layout, s, found))
      return { ok: false, reason: 'You can not see that.', quiet: true };
    this.marks.push({
      id: this.nextMarkId++,
      by: id,
      kind: target.kind,
      ...found,
      until: this.now + MARK.SECONDS * 1000,
    });
    return { ok: true };
  }

  /** Where a pinged thing really is, or null if it doesn't exist (any more). */
  private markedThing(
    by: string,
    target: MarkTarget,
  ): Pick<MarkPayload, 'x' | 'y' | 'z' | 'what' | 'tier'> | null {
    const r2 = (value: number) => Math.round(value * 100) / 100;
    switch (target.kind) {
      case 'item': {
        const w = this.loot.get(target.id);
        if (!w) return null;
        const { defId, tier } = w.item;
        return { x: w.x, y: w.y + 0.15, z: w.z, what: defId, tier };
      }
      case 'robot': {
        const robot = this.robots.find(target.id);
        if (!robot || robot.hp <= 0) return null;
        const { x, y, z } = robot.move;
        return { x: r2(x), y: r2(robotCenterY(robot.kind, y)), z: r2(z), what: robot.kind };
      }
      case 'player': {
        const other = this.players.get(target.id);
        if (!other || target.id === by || other.combat.dead) return null;
        const { x, y, z } = other.state;
        return { x: r2(x), y: r2(y + 1), z: r2(z), what: target.id };
      }
      case 'spot':
        return { x: r2(target.x), y: r2(target.y), z: r2(target.z) };
    }
  }

  mallState(): MallStatePayload {
    return { openedBoxes: [...this.openedBoxes.keys()], serverRoomOpen: this.serverRoomOpen };
  }

  scoreRows(): ScoreRow[] {
    return this.scores.rows();
  }

  results(profileOf: (id: string) => PlayerProfile | undefined): ResultRow[] {
    return this.scores.results(profileOf);
  }

  /** Test cheat (/time): the match ends in this many seconds. */
  setTimeLeft(seconds: number): void {
    this.endsAt = this.now + seconds * 1000;
    this.nextCall = PA_CALLS.findIndex((c) => c.at < seconds * 1000);
    if (this.nextCall < 0) this.nextCall = PA_CALLS.length;
  }

  // ------------------------------------------------------------ combat ---

  equip(id: string, uid: string, slot: EquipSlot): ItemResult {
    const player = this.players.get(id);
    if (!player) return { ok: false, reason: 'Not in the match.', quiet: true };
    return this.combat.equip(player, uid, slot);
  }

  unequip(id: string, slot: EquipSlot): ItemResult {
    const player = this.players.get(id);
    if (!player) return { ok: false, reason: 'Not in the match.', quiet: true };
    return this.combat.unequip(player, slot);
  }

  selectWeapon(id: string, slot: 0 | 1): void {
    const player = this.players.get(id);
    if (player) this.combat.selectWeapon(player, slot);
  }

  useGadget(id: string, slot: 0 | 1): ItemResult {
    const player = this.players.get(id);
    if (!player) return { ok: false, reason: 'Not in the match.', quiet: true };
    return this.combat.useGadget(player, slot);
  }

  vent(id: string): ItemResult {
    const player = this.players.get(id);
    if (!player) return { ok: false, reason: 'Not in the match.', quiet: true };
    return this.combat.vent(player);
  }

  /** What every player wears (sent to someone who joins mid-match). */
  allGear(): GearPayload[] {
    return [...this.players.values()].map((p) => ({ id: p.id, gear: this.combat.gearView(p) }));
  }

  gearOf(id: string): GearPayload | null {
    const player = this.players.get(id);
    return player ? { id, gear: this.combat.gearView(player) } : null;
  }

  // ------------------------------------------------------------- items ---

  /**
   * Picks up a world item. Every rule is checked HERE, on the server: the item
   * still exists (two players can press E on the same samsa; the first message
   * to arrive wins), it is within reach and in line of sight, and it fits in
   * the backpack.
   */
  pickup(id: string, worldId: number): ItemResult {
    const player = this.players.get(id);
    if (!player) return { ok: false, reason: 'Not in the match.', quiet: true };
    if (player.combat.dead) return { ok: false, reason: 'You are knocked out.', quiet: true };
    const target = this.loot.get(worldId);
    if (!target) return { ok: false, reason: 'Someone was faster.', quiet: true };
    const s = player.state;
    const eyeY = s.y + eyeHeight(s);
    if (
      !canReachItem(this.world, s.x, eyeY, s.z, target.x, target.y, target.z, PICKUP_SERVER_SLACK)
    ) {
      return { ok: false, reason: 'Too far away.', quiet: true };
    }
    if (target.bag) return this.takeBag(player, target.id, target.bag);
    if (!addItem(player.inventory, target.item)) {
      const weight = inventoryWeight(player.inventory);
      return {
        ok: false,
        reason: `Too heavy: ${itemDisplayName(target.item)} doesn't fit (${weight.toFixed(1)} / ${maxCarryKg(player.inventory)} kg). Drop something first.`,
      };
    }
    this.loot.take(worldId, this.now);
    this.dirtyInventories.add(id);
    this.scores.pickup(id, target.item);
    this.itemEvents.push({ playerId: id, payload: { kind: 'pickup', item: target.item } });
    return { ok: true };
  }

  /**
   * Phase 5: opens a loot bag. You take everything that fits; whatever is too
   * heavy stays in the bag for the next person.
   */
  private takeBag(player: GamePlayer, worldId: number, contents: ItemInstance[]): ItemResult {
    const left: ItemInstance[] = [];
    let taken = 0;
    for (const item of contents) {
      if (addItem(player.inventory, item)) {
        taken++;
        this.scores.pickup(player.id, item);
        this.itemEvents.push({ playerId: player.id, payload: { kind: 'pickup', item } });
      } else {
        left.push(item);
      }
    }
    if (taken === 0)
      return { ok: false, reason: 'Your backpack is too full for anything in this bag.' };
    this.loot.refillBag(worldId, left);
    this.dirtyInventories.add(player.id);
    if (left.length > 0) {
      return {
        ok: false,
        reason: `Took ${taken}. ${left.length} left in the bag: your backpack is full.`,
      };
    }
    return { ok: true };
  }

  /** Drops `count` items from a stack in front of the player, for anyone to grab. */
  drop(id: string, uid: string, count: number): ItemResult {
    const player = this.players.get(id);
    if (!player) return { ok: false, reason: 'Not in the match.', quiet: true };
    if (player.combat.dead) return { ok: false, reason: 'You are knocked out.', quiet: true };
    if (player.fusion?.uids.includes(uid)) {
      return { ok: false, reason: 'That part is on the workbench. Cancel the fusion first.' };
    }
    const removed = removeItem(player.inventory, uid, count, () => this.newUid());
    if (!removed) return { ok: false, reason: "You don't have that.", quiet: true };
    if (player.status.using && !findItem(player.inventory, player.status.using.uid)) {
      player.status.using = null; // you dropped what you were eating
    }
    const [x, y, z] = this.dropPosition(player);
    this.loot.drop(removed, x, y, z, this.now);
    this.dirtyInventories.add(id);
    return { ok: true };
  }

  /** Starts eating/drinking. The effect happens when the progress bar is full. */
  use(id: string, uid: string): ItemResult {
    const player = this.players.get(id);
    if (!player) return { ok: false, reason: 'Not in the match.', quiet: true };
    if (player.combat.dead) return { ok: false, reason: 'You are knocked out.', quiet: true };
    const item = findItem(player.inventory, uid);
    if (!item) return { ok: false, reason: "You don't have that.", quiet: true };
    const def = getItemDef(item.defId);
    if (def?.kind === 'fused') {
      return {
        ok: false,
        reason: item.fused?.produces
          ? 'It makes food by itself while you carry it.'
          : 'Equip it first: open your backpack (Tab) and double-click it, or drag it onto a slot.',
      };
    }
    if (def?.kind !== 'consumable') {
      return { ok: false, reason: 'Parts go into a Fusion Workbench (F), not your mouth.' };
    }
    if (player.fusion) return { ok: false, reason: 'Your hands are busy at the workbench.' };
    if (player.status.using?.uid === uid) return { ok: true }; // already eating it
    player.hold = null;
    startUse(player.status, uid, def, this.now);
    return { ok: true };
  }

  cancelUse(id: string): void {
    const player = this.players.get(id);
    if (player) player.status.using = null;
  }

  // ------------------------------------------------------------ fusion ---

  /**
   * Starts a fusion (spec 8.1). Checks, in order: a real workbench, you're
   * next to it, nobody else is using it, you aren't busy, and the parts are
   * yours and valid (2-4 different parts). The parts stay in your backpack,
   * locked, until the channel ends. The result is rolled only THEN.
   */
  startFusion(id: string, benchId: number, uids: readonly string[]): ItemResult {
    const player = this.players.get(id);
    if (!player) return { ok: false, reason: 'Not in the match.', quiet: true };
    const bench = this.benchInReach(player, benchId);
    if (!bench) return { ok: false, reason: 'Walk up to a Fusion Workbench first.' };
    if (player.combat.dead) return { ok: false, reason: 'You are knocked out.', quiet: true };
    if (player.fusion) return { ok: false, reason: 'You are already fusing.', quiet: true };
    if (this.benchBusy(benchId, id))
      return { ok: false, reason: 'Someone else is using this workbench.' };
    if (player.status.using) return { ok: false, reason: 'Finish eating first.' };
    const parts = this.ownedItems(player, uids);
    if (!parts) return { ok: false, reason: "You don't have those parts.", quiet: true };
    const error = validateFusionInput(parts);
    if (error) return { ok: false, reason: error };
    const durationMs = Math.round(fusionChannelSeconds(parts) * 1000);
    player.hold = null;
    player.fusion = { benchId, uids: [...uids], endsAt: this.now + durationMs };
    // Sparks and humming: robots nearby come to look (spec 8.1).
    this.noise(bench.x, bench.minY, bench.z, ROBOT_AI.noise.fusion);
    this.fusionEvents.push({
      playerId: id,
      payload: {
        state: 'started',
        benchId,
        uids: [...uids],
        endsAt: player.fusion.endsAt,
        durationMs,
      },
    });
    return { ok: true };
  }

  cancelFusion(id: string, reason = 'Fusion cancelled. Your parts are safe.'): void {
    const player = this.players.get(id);
    if (!player?.fusion) return;
    player.fusion = null;
    this.fusionEvents.push({ playerId: id, payload: { state: 'cancelled', reason } });
  }

  /** Disassemble (spec 8.5): a fused item becomes 1-2 of its parts, lower quality. */
  disassembleItem(id: string, benchId: number, uid: string): ItemResult {
    const player = this.players.get(id);
    if (!player) return { ok: false, reason: 'Not in the match.', quiet: true };
    if (!this.benchInReach(player, benchId))
      return { ok: false, reason: 'Walk up to a Fusion Workbench first.' };
    if (player.fusion) return { ok: false, reason: 'You are already fusing.', quiet: true };
    if (this.benchBusy(benchId, id))
      return { ok: false, reason: 'Someone else is using this workbench.' };
    const item = findItem(player.inventory, uid);
    if (!item) return { ok: false, reason: "You don't have that.", quiet: true };
    const result = disassemble(item, createRng(this.fusionSeed()), () => this.newUid());
    if (!result.ok) return { ok: false, reason: result.error };
    removeItem(player.inventory, uid, 1, () => this.newUid());
    player.makers.delete(uid);
    this.scores.ignore(result.items);
    const onFloor = this.giveOrDrop(player, result.items);
    this.dirtyInventories.add(id);
    this.fusionEvents.push({
      playerId: id,
      payload: { state: 'disassembled', from: itemDisplayName(item), items: result.items, onFloor },
    });
    return { ok: true };
  }

  /** Re-roll affixes (spec 8.5): one part is used up, the item gets new affixes. */
  reroll(id: string, benchId: number, uid: string, partUid: string): ItemResult {
    const player = this.players.get(id);
    if (!player) return { ok: false, reason: 'Not in the match.', quiet: true };
    if (!this.benchInReach(player, benchId))
      return { ok: false, reason: 'Walk up to a Fusion Workbench first.' };
    if (player.fusion) return { ok: false, reason: 'You are already fusing.', quiet: true };
    if (this.benchBusy(benchId, id))
      return { ok: false, reason: 'Someone else is using this workbench.' };
    if (uid === partUid) return { ok: false, reason: 'Pick a part to pay with.', quiet: true };
    const item = findItem(player.inventory, uid);
    const part = findItem(player.inventory, partUid);
    if (!item || !part) return { ok: false, reason: "You don't have that.", quiet: true };
    const result = rerollAffixes(item, part, createRng(this.fusionSeed()));
    if (!result.ok) return { ok: false, reason: result.error };
    removeItem(player.inventory, partUid, 1, () => this.newUid());
    Object.assign(item, result.item);
    this.dirtyInventories.add(id);
    this.fusionEvents.push({ playerId: id, payload: { state: 'rerolled', item: { ...item } } });
    return { ok: true };
  }

  /** Finishes a fusion when its timer is up, or cancels it if you walked away. */
  private stepFusion(player: GamePlayer): void {
    const fusion = player.fusion;
    if (!fusion) return;
    const bench = this.layout.workbenches[fusion.benchId];
    const s = player.state;
    if (
      !bench ||
      !onWorkbenchFloor(bench, s.y) ||
      distanceToWorkbench(bench, s.x, s.z) > WORKBENCH_LEAVE_RANGE
    ) {
      this.cancelFusion(player.id, 'You walked away from the workbench. Your parts are safe.');
      return;
    }
    if (fusion.endsAt > this.now) return;
    player.fusion = null;
    const parts = this.ownedItems(player, fusion.uids);
    if (!parts) return; // can't happen: locked parts can't leave the backpack
    // A fresh RNG from a crypto-random seed for every fusion: the result
    // can't be predicted from the match seed, and asking again won't repeat it.
    const uid = this.newUid();
    let result = fuse(parts, createRng(this.fusionSeed()), uid);
    if (this.lucky.delete(player.id)) {
      // /luck: keep rolling fresh seeds until one is a jackpot (cheat, test only).
      for (let i = 0; i < 5000 && result.ok && !result.item.fused?.jackpot; i++) {
        result = fuse(parts, createRng(this.fusionSeed()), uid);
      }
    }
    if (!result.ok) {
      this.fusionEvents.push({
        playerId: player.id,
        payload: { state: 'cancelled', reason: result.error },
      });
      return;
    }
    for (const uid of fusion.uids) removeItem(player.inventory, uid, 1, () => this.newUid());
    const onFloor = this.giveOrDrop(player, [result.item]) > 0;
    this.scores.fused(player.id, result.item);
    this.dirtyInventories.add(player.id);
    this.fusionEvents.push({
      playerId: player.id,
      payload: { state: 'done', item: result.item, onFloor },
    });
    if (result.item.fused?.jackpot) {
      this.jackpots.push({
        playerName: this.nameOf(player.id),
        itemName: itemDisplayName(result.item),
        defId: result.item.defId,
        benchId: bench.id,
        x: bench.x,
        y: bench.y,
        z: bench.z,
        until: this.now + JACKPOT_BEAM_MS,
      });
    }
  }

  /** Samovar, Tandoor Module, Golden Kazan...: make food on a timer while carried. */
  private stepMakers(player: GamePlayer): void {
    const seen = new Set<string>();
    // The Golden Kazan makes plov while worn on your back, too.
    const carried = [...player.inventory.items, ...Object.values(player.combat.equipment)];
    for (const item of carried) {
      if (!item) continue;
      const produces = item.fused?.produces;
      const every = item.fused?.stats.produceEvery;
      if (!produces || !every) continue;
      seen.add(item.uid);
      const due = player.makers.get(item.uid);
      if (due === undefined) {
        player.makers.set(item.uid, this.now + every * 1000);
        continue;
      }
      if (due > this.now) continue;
      const def = getItemDef(produces);
      if (def?.kind !== 'consumable') continue;
      // of the Bazaar: sometimes makes two.
      const twice =
        item.fused?.affixes.includes('of_the_bazaar') &&
        this.random() < COMBAT_RULES.doubleFoodChance;
      const food = makeConsumable(def as ConsumableDef, this.newUid(), twice ? 2 : 1);
      if (addItem(player.inventory, food)) {
        player.makers.set(item.uid, this.now + every * 1000);
        this.dirtyInventories.add(player.id);
        this.itemEvents.push({ playerId: player.id, payload: { kind: 'made', item: food } });
      } else {
        player.makers.set(item.uid, this.now + 10_000); // backpack full: try again soon
      }
    }
    for (const uid of player.makers.keys()) if (!seen.has(uid)) player.makers.delete(uid);
  }

  /** Taking damage interrupts eating (status.ts) and fusing, and you keep the parts. */
  private damage(player: GamePlayer, amount: number): void {
    applyDamage(player.status, amount);
    if (player.fusion)
      this.cancelFusion(player.id, 'You got hit! Fusion interrupted. Your parts are safe.');
  }

  private benchInReach(player: GamePlayer, benchId: number): Workbench | undefined {
    const bench = this.layout.workbenches[benchId];
    if (!bench) return undefined;
    const s = player.state;
    if (!onWorkbenchFloor(bench, s.y)) return undefined;
    if (distanceToWorkbench(bench, s.x, s.z) > WORKBENCH_RANGE + WORKBENCH_SERVER_SLACK)
      return undefined;
    return bench;
  }

  private benchBusy(benchId: number, exceptId: string): boolean {
    for (const p of this.players.values()) {
      if (p.id !== exceptId && p.fusion?.benchId === benchId) return true;
    }
    return false;
  }

  private busyBenches(): number[] {
    const ids: number[] = [];
    for (const p of this.players.values()) if (p.fusion) ids.push(p.fusion.benchId);
    return ids;
  }

  /** The items with these uids, or undefined if any is missing or listed twice. */
  private ownedItems(player: GamePlayer, uids: readonly string[]): ItemInstance[] | undefined {
    const out: ItemInstance[] = [];
    for (const uid of uids) {
      const item = findItem(player.inventory, uid);
      if (!item) return undefined;
      out.push(item);
    }
    return out;
  }

  /** Adds items to the backpack; whatever doesn't fit lands at your feet. Returns how many fell. */
  private giveOrDrop(player: GamePlayer, items: readonly ItemInstance[]): number {
    let dropped = 0;
    for (const item of items) {
      if (addItem(player.inventory, item)) continue;
      const [x, y, z] = this.dropPosition(player);
      this.loot.drop(item, x, y, z, this.now);
      dropped++;
    }
    return dropped;
  }

  /** Test cheat (/luck): your next fusion is a jackpot. */
  /** Test cheat (Phase 6): a robot 4 m in front of you. */
  spawnRobot(id: string, kind: RobotKind): ItemResult {
    const player = this.players.get(id);
    if (!player) return { ok: false, reason: 'You are not in the match.' };
    const s = player.state;
    if (!this.robots.enabled)
      return { ok: false, reason: 'Robots are off. Type /robots on first.' };
    const robot = this.robots.spawnNear(kind, s.x, s.y, s.z, s.yaw);
    return robot ? { ok: true } : { ok: false, reason: 'No room for a robot here.' };
  }

  /** Test cheat (Phase 6): /robots on | off | clear. Returns how many were removed. */
  robotsMode(mode: 'on' | 'off' | 'clear'): number {
    return this.robots.setMode(mode);
  }

  luck(id: string): ItemResult {
    if (!this.players.has(id)) return { ok: false, reason: 'Join the match first.' };
    this.lucky.add(id);
    return { ok: true };
  }

  /** Test cheat (/give): adds items straight to the backpack. */
  give(id: string, defId: string, tier?: number, count = 1): ItemResult {
    const player = this.players.get(id);
    if (!player) return { ok: false, reason: 'Join the match first.' };
    let given = 0;
    for (let i = 0; i < count; i++) {
      let item = makeItem(defId, this.itemRng, this.newUid(), tier);
      if (!item && getItemDef(defId)?.kind === 'fused') {
        // Phase 5: /give beam_rifle 4 forges a fused item (test cheat only).
        const forgeTier = tier !== undefined && isTier(tier) ? tier : 3;
        const forged = forgeFused(defId, forgeTier, this.itemRng, this.newUid());
        if (forged.ok) item = forged.item;
      }
      if (!item) return { ok: false, reason: `Unknown item "${defId}".` };
      if (!addItem(player.inventory, item)) break;
      this.scores.ignore([item]); // no points for cheating
      given++;
      this.itemEvents.push({ playerId: id, payload: { kind: 'pickup', item } });
    }
    this.dirtyInventories.add(id);
    if (given === 0) return { ok: false, reason: 'Your backpack is too full.' };
    return { ok: true };
  }

  /** Test cheat (/hurt): takes damage, ignoring armor. Enough of it knocks you out (Phase 5). */
  hurt(id: string, amount: number): ItemResult {
    const player = this.players.get(id);
    if (!player) return { ok: false, reason: 'Join the match first.' };
    if (player.combat.dead) return { ok: false, reason: 'You are already knocked out.' };
    this.damage(player, amount);
    return { ok: true };
  }

  /** Test cheat (/tp): moves the player, but never into a wall. */
  teleport(id: string, x: number, y: number, z: number): ItemResult {
    const player = this.players.get(id);
    if (!player) return { ok: false, reason: 'Join the match first.' };
    const r = MOVEMENT.RADIUS;
    const area = { minX: x - r, minZ: z - r, maxX: x + r, maxZ: z + r };
    const blocked = this.world
      .queryBoxes(area, [])
      .some(
        (b) =>
          b.maxY > y + MOVEMENT.STEP_HEIGHT &&
          b.minY < y + MOVEMENT.STAND_HEIGHT &&
          circleOverlapsRect(x, z, r, b),
      );
    if (blocked) return { ok: false, reason: "Can't teleport into a wall." };
    Object.assign(player.state, { x, y, z, vx: 0, vy: 0, vz: 0 });
    return { ok: true };
  }

  inventoryPayload(id: string): InventoryPayload | null {
    const player = this.players.get(id);
    if (!player) return null;
    return {
      items: player.inventory.items.map((item) => ({ ...item })),
      weight: inventoryWeight(player.inventory),
      maxWeight: maxCarryKg(player.inventory),
      equipment: { ...player.combat.equipment },
    };
  }

  /** Collects what happened since the last call, for the Room to send. */
  drainEvents(): GameEvents {
    const events: GameEvents = {
      inventories: [...this.dirtyInventories],
      itemEvents: this.itemEvents,
      world: this.loot.flushChanges(),
      fusionEvents: this.fusionEvents,
      jackpots: this.jackpots,
      combat: this.combat.drain(),
      announcements: this.announcements,
      mallState: this.mallStateChanged ? this.mallState() : null,
      notices: this.notices,
      marks: this.marks,
    };
    this.mallStateChanged = false;
    this.announcements = [];
    this.notices = [];
    this.marks = [];
    this.dirtyInventories.clear();
    this.itemEvents = [];
    this.fusionEvents = [];
    this.jackpots = [];
    return events;
  }

  // --------------------------------------------------------- snapshots ---

  /**
   * Builds the snapshot for one player: their own full state (for
   * reconciliation) plus the other players within INTEREST_RADIUS.
   *
   * Interest management saves bandwidth and also limits wallhacks: a cheater
   * can't read the position of someone who is never sent to them.
   */
  snapshotFor(id: string, serverTime: number, tickMs: number): SnapshotPayload {
    const me = this.players.get(id);
    const players: PlayerSnapshot[] = [];
    for (const other of this.players.values()) {
      if (other.id === id) continue;
      if (me) {
        const dx = other.state.x - me.state.x;
        const dy = other.state.y - me.state.y;
        const dz = other.state.z - me.state.z;
        if (dx * dx + dy * dy + dz * dz > INTEREST_RADIUS * INTEREST_RADIUS) continue;
        if (!canShareView(this.layout, me.state, other.state)) continue;
      }
      players.push(publicSnapshot(other, this.now));
    }
    const near = me ? this.combat.entitiesNear(me.state.x, me.state.y, me.state.z) : null;
    return {
      t: Math.round(serverTime),
      you: me
        ? {
            ack: me.lastProcessedSeq,
            state: { ...me.state },
            status: statusView(me.status, this.now),
            combat: this.combat.combatView(me),
            hold: me.hold
              ? {
                  kind: me.hold.target.kind,
                  startedAt: Math.round(me.hold.startedAt),
                  endsAt: Math.round(me.hold.endsAt),
                }
              : null,
          }
        : null,
      players,
      tickMs: round(tickMs, 3),
      benches: this.busyBenches(),
      projectiles: near?.projectiles ?? [],
      zones: near?.zones ?? [],
      deployables: near?.deployables ?? [],
      robots: me ? this.robots.near(me.state.x, me.state.y, me.state.z) : [],
    };
  }

  isOver(nowMs: number): boolean {
    return nowMs >= this.endsAt;
  }

  // ----------------------------------------------------------- private ---

  newUid(): string {
    return `i${(this.nextUid++).toString(36)}`;
  }

  /** Finishes eating when the progress bar is full: one item is used up, its effects apply. */
  private finishEating(player: GamePlayer): void {
    const using = player.status.using;
    if (!using || using.endsAt > this.now) return;
    player.status.using = null;
    const def = getItemDef(using.defId);
    const eaten = removeItem(player.inventory, using.uid, 1, () => this.newUid());
    if (!eaten || def?.kind !== 'consumable') return;
    applyEffects(player.status, def, this.now);
    this.scores.ate(player.id, def.id);
    this.dirtyInventories.add(player.id);
    this.itemEvents.push({ playerId: player.id, payload: { kind: 'used', item: eaten } });
  }

  /** Just in front of the player's feet, but never inside a wall or shelf. */
  private dropPosition(player: GamePlayer): [number, number, number] {
    const s = player.state;
    const fx = -Math.sin(s.yaw);
    const fz = -Math.cos(s.yaw);
    const want = 0.8;
    const free = raycastBoxes(this.world, s.x, s.y + 0.3, s.z, fx, 0, fz, want + 0.3);
    const distance = Math.max(0, Math.min(want, free - 0.3));
    const x = s.x + fx * distance + (this.random() - 0.5) * 0.24;
    const z = s.z + fz * distance + (this.random() - 0.5) * 0.24;
    let y = s.y;
    if (!s.grounded) {
      // Mid-jump: let it fall to the floor below instead of hanging in the air.
      const down = raycastBoxes(this.world, x, s.y + 0.2, z, 0, -1, 0, 40);
      if (down < 40) y = s.y + 0.2 - down;
    }
    return [x, y, z];
  }

  /**
   * A random spawn point that's far enough from everyone in `avoid` (default:
   * all other players; respawns add your killer) and from robots (spec 12). In
   * a mall with five floors "as far as possible" would mean nobody ever meets,
   * so any point at a safe distance will do. If there is none, the farthest.
   */
  pickSpawn(
    excludeId?: string,
    avoid?: readonly { x: number; y: number; z: number }[],
  ): SpawnPoint {
    const others =
      avoid ??
      [...this.players.values()]
        .filter((p) => p.id !== excludeId)
        .map((p) => ({ x: p.state.x, y: p.state.y, z: p.state.z }));
    const spawns = this.layout.spawnPoints;
    const distanceTo = (
      spawn: SpawnPoint,
      list: Iterable<{ readonly x: number; readonly y: number; readonly z: number }>,
    ) => {
      let nearest = Infinity;
      for (const o of list) {
        // A floor in between counts as extra distance.
        const d = Math.hypot(o.x - spawn.x, (o.y - spawn.y) * 3, o.z - spawn.z);
        nearest = Math.min(nearest, d);
      }
      return nearest;
    };
    const robots = [...this.robots.all].map((r) => r.move);
    const safe = spawns.filter(
      (s) =>
        distanceTo(s, others) >= SPAWN_PLAYER_DISTANCE &&
        distanceTo(s, robots) >= SPAWN_ROBOT_DISTANCE,
    );
    if (safe.length > 0) return safe[Math.floor(this.random() * safe.length)]!;
    let best: SpawnPoint[] = [];
    let bestDistance = -1;
    for (const spawn of spawns) {
      let nearest = Infinity;
      for (const other of others) {
        const d = Math.hypot(other.x - spawn.x, other.y - spawn.y, other.z - spawn.z);
        nearest = Math.min(nearest, d);
      }
      if (nearest > bestDistance + 0.5) {
        best = [spawn];
        bestDistance = nearest;
      } else if (Math.abs(nearest - bestDistance) <= 0.5) {
        best.push(spawn);
      }
    }
    return best[Math.floor(this.random() * best.length)]!;
  }
}

/** Rounds positions to millimetres: shorter JSON, invisible difference on screen. */
function round(value: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

function publicSnapshot(player: GamePlayer, now: number): PlayerSnapshot {
  const s = player.state;
  return {
    id: player.id,
    x: round(s.x, 3),
    y: round(s.y, 3),
    z: round(s.z, 3),
    yaw: round(s.yaw, 3),
    pitch: round(s.pitch, 3),
    crouching: s.crouching,
    grounded: s.grounded,
    speed: round(Math.hypot(s.vx, s.vz), 2),
    hp: round(player.status.hp, 1),
    maxHp: maxHpOf(player.status),
    using: player.status.using !== null,
    fus: player.fusion !== null,
    dead: player.combat.dead !== null,
    prot: player.combat.protectedUntil > now,
    w: player.combat.weapon,
    hov: s.hovering,
    emp: isEmpd(player.status),
  };
}

/** Your own status for the HUD: one line per buff, with its end time. */
function statusView(status: PlayerStatus, now: number): StatusView {
  const effects: StatusView['effects'] = [];
  for (const b of status.buffs) {
    effects.push({ source: b.source, label: describeBuff(b.stat, b.amount), endsAt: b.endsAt });
  }
  for (const h of status.hots) {
    effects.push({
      source: h.source,
      label: `+${Math.ceil(h.remaining)} HP`,
      endsAt: Math.round(now + (h.remaining / h.perSecond) * 1000),
    });
  }
  for (const m of status.maxHpBonuses) {
    effects.push({ source: m.source, label: `+${m.amount} max HP`, endsAt: m.endsAt });
  }
  return {
    hp: round(status.hp, 1),
    maxHp: maxHpOf(status),
    energy: round(status.energy, 1),
    maxEnergy: maxEnergyOf(status),
    effects,
    using: status.using ? { ...status.using } : null,
    reviveCharges: status.reviveCharges,
  };
}
