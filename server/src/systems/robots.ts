import {
  areaOf,
  bossPhase,
  canShareView,
  createMoveState,
  createRng,
  difficultyScale,
  getItemDef,
  inRobotFov,
  inViewCone,
  INTERACT,
  isBoss,
  LOOT_CONFIG,
  makeItem,
  makePart,
  mechStoreOf,
  MOVEMENT,
  eyeHeight,
  raycastBoxes,
  robotCenterY,
  robotCounts,
  robotHitBox,
  robotMaxHp,
  ROBOT_AI,
  ROBOT_DEFS,
  ROBOT_KINDS,
  ROBOT_POPULATION,
  ROBOT_STATE,
  stepMovement,
  taserHitChance,
  turnToward,
  weightedPick,
  yawToward,
  damageAfterArmor,
  type Box,
  type CollisionWorld,
  type DifficultyScale,
  type FxEvent,
  type ItemInstance,
  type LootZoneId,
  type MallLayout,
  type MatchSettings,
  type MoveInput,
  type MoveState,
  type NavGrid,
  type NavPoint,
  type RobotDef,
  type RobotKind,
  type RobotPhaseDef,
  type RobotSoapDef,
  type RobotStateName,
  type RobotTuple,
  type Rng,
  type Place,
} from '@overclock/shared';
import type { GamePlayer } from '../Game';
import type { LootSystem } from './loot';

/**
 * Phase 6: the rogue mall robots (spec section 11).
 *
 * Every robot runs the same small STATE MACHINE:
 *
 *   idle ──► patrol ──► idle ...            (nobody around)
 *     │  hears a noise / the drone alarm
 *     ▼
 *   alert (walk to the noise, look around) ──► return (walk home) ──► idle
 *     │  sees you
 *     ▼
 *   chase ──► attack ──► chase ...          (loses you for 4 s → alert at your last spot)
 *     │  too far from home (leash)
 *     ▼
 *   return
 *
 * plus `stunned` (EMP), and for the bosses `windup` → `charge`.
 *
 * Kinds only change a few decisions: vacuums share a target with their
 * group, drones fly and keep their distance, mannequins only move while no
 * player is looking at them, the Mech guards the warehouse and charges, and
 * the Janitor (Phase 8) guards the Server Room keycard, throws soap puddles
 * and fights harder in three phases.
 *
 * COST: a robot near a player thinks every tick (30/s). One 35-70 m away
 * thinks every 3rd tick, a far one every 10th tick (with a bigger time step,
 * so it still moves at the right speed). Looking around (line-of-sight
 * raycasts) happens 10 times a second, and at most a few A* searches run
 * per tick; walking in a straight line needs no A* at all.
 */

const AI = ROBOT_AI;
/** Robots farther than this from you are not in your snapshot. */
export const ROBOT_INTEREST_RADIUS = 70;
/**
 * A* work per tick, in cells looked at (about 1.5 µs each). A short search is
 * a few hundred cells, one across several floors a few thousand. When a tick
 * has done its share, the other robots wait for the next one.
 */
const PATH_CELLS_PER_TICK = 4000;
/** The longest single search. Farther than this isn't worth walking. */
const PATH_CELLS_MAX = 8000;
/** After "no way there", don't ask again for a while. */
const NO_PATH_WAIT_MS = 4000;
const SENSE_EVERY_MS = 100;
const STUCK_CHECK_MS = 1500;
const ARRIVE = 0.6;
const KILL_Y = -30;
/** Drones don't fly into stores: the sign band above the doors is at 3.2 m. */
const CONCOURSE_HALF_DEPTH = 14;

export interface Robot {
  readonly id: number;
  readonly kind: RobotKind;
  readonly def: RobotDef;
  /** Ground robots move with the same physics as players. Drones: x/z move, y = body center. */
  readonly move: MoveState;
  hp: number;
  readonly maxHp: number;
  state: RobotStateName;
  stateSince: number;
  readonly home: NavPoint;
  /** Vacuums: group number (they hunt together). -1 for the others. */
  readonly group: number;
  /** Drones: their patrol loop. */
  readonly route: NavPoint[];
  routeIndex: number;
  path: NavPoint[];
  pathGoal: NavPoint | null;
  nextPathAt: number;
  targetId: string | null;
  lastSeen: { x: number; y: number; z: number; at: number } | null;
  /** When the robot first noticed its current target (reaction time). */
  noticedAt: number;
  investigate: NavPoint | null;
  idleUntil: number;
  nextAttackAt: number;
  nextSenseAt: number;
  stunnedUntil: number;
  slow: { amount: number; until: number } | null;
  burn: { dps: number; until: number; source: string | null } | null;
  /** Mech charge. */
  charge: {
    phase: 'windup' | 'run';
    until: number;
    dx: number;
    dz: number;
    hit: Set<string>;
  } | null;
  nextChargeAt: number;
  /** Mannequins: someone is looking at it, so it can't move. */
  watched: boolean;
  pose: number;
  /** Bosses with phases: the highest phase reached in this fight (0-based). */
  phase: number;
  /** Soap that's in the air: where and when it lands. */
  readonly soap: { at: number; x: number; y: number; z: number }[];
  nextSoapAt: number;
  /** Called in by the Janitor: doesn't come back. */
  readonly summoned: boolean;
  stuck: { x: number; z: number; at: number; strikes: number };
  /** LOD: time saved up while skipping ticks. */
  pending: number;
  tickCounter: number;
  lastDamagedAt: number;
}

/** What the robots need from the Game. */
export interface RobotHost {
  readonly now: number;
  readonly world: CollisionWorld;
  readonly nav: NavGrid;
  readonly layout: MallLayout;
  readonly settings: MatchSettings;
  readonly loot: LootSystem;
  random(): number;
  allPlayers(): Iterable<GamePlayer>;
  getPlayer(id: string): GamePlayer | undefined;
  newUid(): string;
  /** Phase 8: is the Server Room still locked (then the Janitor drops the keycard)? */
  readonly serverRoomOpen: boolean;
  /** Phase 8: loot luck of a player (last place gets a little help). */
  luckOf(id: string): number;
  /** Phase 8: points for destroying a robot. */
  robotKilled(killerId: string, kind: RobotKind): void;
}

/** What the robots need from Combat (hurting players, effects, line of sight). */
export interface RobotCombat {
  robotHitPlayer(
    robot: Robot,
    player: GamePlayer,
    damage: number,
    attack: string,
    from: [number, number],
    slow?: { amount: number; seconds: number },
  ): number | null;
  canSeeLine(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean;
  pushFx(event: FxEvent): void;
  robotDestroyed(robot: Robot, killerId: string | null, weapon: string, tier: number): void;
  /** Phase 8: a soap puddle on the floor. */
  soapPuddle(robot: Robot, soap: RobotSoapDef, x: number, y: number, z: number): void;
}

interface SpawnOrder {
  kind: RobotKind;
  at: number;
  group: number;
}

export class RobotSystem {
  private readonly host: RobotHost;
  private readonly combat: RobotCombat;
  private robots: Robot[] = [];
  private nextId = 1;
  private nextGroup = 1;
  private readonly scale: DifficultyScale;
  private readonly rng: Pick<Rng, 'next'>;
  /** Item rolls for drops (makePart wants the full Rng). */
  private readonly items: Rng;
  private spawnQueue: SpawnOrder[] = [];
  private nextPopulationCheck = 0;
  private pathCellsThisTick = 0;
  /** Off with the /robots off test cheat. */
  enabled = true;
  /** For tests and the F3 overlay: work done in the last tick. */
  readonly stats = { thinking: 0, skipped: 0, paths: 0, lastTickMs: 0 };

  constructor(host: RobotHost, combat: RobotCombat) {
    this.host = host;
    this.combat = combat;
    this.scale = difficultyScale(host.settings.difficulty);
    this.rng = { next: () => host.random() };
    this.items = createRng(Math.floor(host.random() * 0xffffffff));
  }

  get all(): readonly Robot[] {
    return this.robots;
  }

  get alive(): Iterable<Robot> {
    return this.robots.filter((r) => r.hp > 0);
  }

  get count(): number {
    return this.robots.length;
  }

  find(id: number): Robot | undefined {
    return this.robots.find((r) => r.id === id);
  }

  // ------------------------------------------------------------- spawning ---

  /** Fills the mall for the players now in the match. Called once at match start and every 5 s. */
  populate(): void {
    if (!this.enabled) return;
    const players = [...this.host.allPlayers()].length;
    const want = robotCounts(players, this.host.settings.difficulty);
    const have = this.countByKind();
    const queued = (kind: RobotKind) => this.spawnQueue.filter((o) => o.kind === kind).length;
    const groups = new Set(
      this.robots.filter((r) => r.kind === 'vacuum' && !r.summoned).map((r) => r.group),
    );
    for (const o of this.spawnQueue) if (o.kind === 'vacuum') groups.add(o.group);
    const room = () => ROBOT_POPULATION.maxRobots - this.robots.length - this.spawnQueue.length;
    for (let g = groups.size; g < want.vacuumGroups && room() > 0; g++) {
      this.spawnVacuumGroup();
    }
    const topUp = (kind: RobotKind, n: number) => {
      for (let i = have[kind] + queued(kind); i < n && room() > 0; i++) this.spawnRobot(kind);
    };
    topUp('drone', want.drones);
    topUp('mannequin', want.mannequins);
    topUp('mech', want.mechs);
    topUp('janitor', want.janitors);
  }

  /** Test cheat: a robot right in front of a player. */
  spawnNear(kind: RobotKind, x: number, y: number, z: number, yaw: number): Robot | null {
    const level = this.host.nav.levelOf(y);
    const fx = x - Math.sin(yaw) * 4;
    const fz = z - Math.cos(yaw) * 4;
    const node = this.host.nav.nearestWalkable(level, fx, fz, 6);
    if (node < 0) return null;
    const p = this.host.nav.pointOf(node);
    const robot = this.create(kind, p, kind === 'vacuum' ? this.nextGroup++ : -1);
    robot.move.yaw = yawToward(p.x, p.z, x, z);
    return robot;
  }

  /** /robots off|on|clear. */
  setMode(mode: 'on' | 'off' | 'clear'): number {
    const removed = this.robots.length;
    if (mode === 'on') {
      this.enabled = true;
      this.nextPopulationCheck = 0;
      return 0;
    }
    this.robots = [];
    this.spawnQueue = [];
    if (mode === 'off') this.enabled = false;
    return removed;
  }

  private countByKind(): Record<RobotKind, number> {
    const counts = { vacuum: 0, drone: 0, mannequin: 0, mech: 0, janitor: 0 };
    for (const r of this.robots) if (!r.summoned) counts[r.kind]++;
    return counts;
  }

  private spawnVacuumGroup(): void {
    const home = this.pickHome('vacuum');
    if (!home) return;
    const group = this.nextGroup++;
    const [min, max] = ROBOT_POPULATION.vacuumGroupSize;
    const size = min + Math.floor(this.rng.next() * (max - min + 1));
    for (let i = 0; i < size; i++) {
      const p = this.host.nav.randomPoint(this.rng, home.level, home, 2) ?? home;
      this.create('vacuum', p, group, home);
    }
  }

  private spawnRobot(kind: RobotKind): Robot | null {
    const home = this.pickHome(kind);
    return home ? this.create(kind, home, -1) : null;
  }

  private create(
    kind: RobotKind,
    at: NavPoint,
    group: number,
    home: NavPoint = at,
    summoned = false,
  ): Robot {
    const def = ROBOT_DEFS[kind];
    const nav = this.host.nav;
    const y = nav.levelY(at.level) + (kind === 'drone' ? (def.flyHeight ?? 3) : 0);
    const move = createMoveState(at.x, y, at.z, this.rng.next() * Math.PI * 2);
    const players = [...this.host.allPlayers()].length;
    const hp = robotMaxHp(kind, this.host.settings.difficulty, players);
    const now = this.host.now;
    const robot: Robot = {
      id: this.nextId++,
      kind,
      def,
      move,
      hp,
      maxHp: hp,
      state: 'idle',
      stateSince: now,
      home,
      group,
      route: kind === 'drone' ? this.droneRoute(home) : [],
      routeIndex: 0,
      path: [],
      pathGoal: null,
      nextPathAt: 0,
      targetId: null,
      lastSeen: null,
      noticedAt: 0,
      investigate: null,
      idleUntil: now + this.idleTime(),
      nextAttackAt: 0,
      nextSenseAt: now + this.rng.next() * SENSE_EVERY_MS,
      stunnedUntil: 0,
      slow: null,
      burn: null,
      charge: null,
      nextChargeAt: 0,
      watched: false,
      pose: Math.floor(this.rng.next() * 5),
      phase: 0,
      soap: [],
      nextSoapAt: 0,
      summoned,
      stuck: { x: at.x, z: at.z, at: now, strikes: 0 },
      pending: 0,
      tickCounter: Math.floor(this.rng.next() * 10),
      lastDamagedAt: 0,
    };
    this.robots.push(robot);
    return robot;
  }

  /**
   * Where a new robot lives. Vacuums and mannequins: inside a random store,
   * or down in the parking and the warehouse. Drones: the concourse with the
   * fewest drones. The Mech: the warehouse. The Janitor: its lair. Never close
   * to a player.
   */
  private pickHome(kind: RobotKind): NavPoint | null {
    const nav = this.host.nav;
    const layout = this.host.layout;
    const players = [...this.host.allPlayers()].filter((p) => !p.combat.dead);
    const farFromPlayers = (p: NavPoint) =>
      players.every(
        (pl) =>
          Math.hypot(pl.state.x - p.x, pl.state.y - nav.levelY(p.level), pl.state.z - p.z) >=
          AI.spawnSafeDistance,
      );
    for (let attempt = 0; attempt < 30; attempt++) {
      let point: NavPoint | null;
      if (kind === 'mech') {
        point = this.centerOf(mechStoreOf(layout));
      } else if (kind === 'janitor') {
        point = this.centerOf(areaOf(layout, 'lair'));
      } else if (kind === 'drone') {
        let level = 0;
        for (let f = 1; f < layout.floors; f++) {
          if (this.droneCountOn(f) < this.droneCountOn(level)) level = f;
        }
        point = this.concoursePoint(level);
      } else {
        // The basement is big: about one in six lives down there.
        const places: readonly Place[] =
          this.rng.next() < 0.16
            ? [areaOf(layout, 'parking'), areaOf(layout, 'warehouse')]
            : layout.stores;
        point = this.pointIn(places[Math.floor(this.rng.next() * places.length)]!);
      }
      if (!point) continue;
      // Bosses always go home, even with players near (they guard it).
      if (isBoss(kind) || farFromPlayers(point) || attempt > 25) return point;
    }
    return null;
  }

  private droneCountOn(level: number): number {
    return this.robots.filter((r) => r.kind === 'drone' && r.home.level === level).length;
  }

  private centerOf(store: Place): NavPoint | null {
    const nav = this.host.nav;
    const cx = (store.minX + store.maxX) / 2;
    const cz = (store.minZ + store.maxZ) / 2;
    const node = nav.nearestWalkable(store.floor, cx, cz, 6);
    return node < 0 ? null : nav.pointOf(node);
  }

  private pointIn(store: Place): NavPoint | null {
    const nav = this.host.nav;
    for (let i = 0; i < 20; i++) {
      const x = store.minX + 1 + this.rng.next() * (store.maxX - store.minX - 2);
      const z = store.minZ + 1 + this.rng.next() * (store.maxZ - store.minZ - 2);
      if (nav.isWalkable(store.floor, x, z)) return { x, z, level: store.floor };
    }
    return null;
  }

  private concoursePoint(level: number): NavPoint | null {
    const nav = this.host.nav;
    const half = this.host.layout.width / 2 - 3;
    for (let i = 0; i < 40; i++) {
      const x = -half + this.rng.next() * half * 2;
      const z = (this.rng.next() * 2 - 1) * (CONCOURSE_HALF_DEPTH - 2);
      if (nav.isWalkable(level, x, z)) return { x, z, level };
    }
    return null;
  }

  /** A loop of 4-5 points along the concourse, starting near home. */
  private droneRoute(home: NavPoint): NavPoint[] {
    const route: NavPoint[] = [home];
    for (let i = 0; i < 4; i++) {
      const p = this.concoursePoint(home.level);
      if (p) route.push(p);
    }
    return route;
  }

  private idleTime(): number {
    const [a, b] = AI.idleSeconds;
    return (a + this.rng.next() * (b - a)) * 1000;
  }

  // ----------------------------------------------------------------- tick ---

  tick(dt: number): void {
    const started = performance.now();
    const now = this.host.now;
    this.pathCellsThisTick = 0;
    this.stats.thinking = 0;
    this.stats.skipped = 0;
    this.stats.paths = 0;
    if (now >= this.nextPopulationCheck) {
      this.nextPopulationCheck = now + 5000;
      this.populate();
    }
    this.runSpawnQueue();

    const players = [...this.host.allPlayers()].filter((p) => !p.combat.dead);
    for (const r of this.robots) {
      if (r.hp <= 0) continue;
      // Level of detail: how often this robot thinks depends on the nearest player.
      let nearest = Infinity;
      for (const p of players) {
        const d = Math.hypot(p.state.x - r.move.x, p.state.y - r.move.y, p.state.z - r.move.z);
        if (d < nearest) nearest = d;
      }
      r.pending += dt;
      r.tickCounter++;
      const every =
        nearest <= AI.nearDistance ? 1 : nearest <= AI.midDistance ? AI.midEvery : AI.farEvery;
      if (r.tickCounter % every !== 0) {
        this.stats.skipped++;
        continue;
      }
      const step = Math.min(r.pending, 0.5);
      r.pending = 0;
      this.stats.thinking++;
      this.think(r, step, players);
    }
    // Remove the destroyed ones (their respawn is already queued).
    this.robots = this.robots.filter((r) => r.hp > 0);
    this.stats.lastTickMs = performance.now() - started;
  }

  private runSpawnQueue(): void {
    if (!this.enabled || this.spawnQueue.length === 0) return;
    const now = this.host.now;
    const due = this.spawnQueue.filter((o) => o.at <= now);
    if (due.length === 0) return;
    this.spawnQueue = this.spawnQueue.filter((o) => o.at > now);
    const vacuumGroups = new Set<number>();
    for (const order of due) {
      if (order.kind === 'vacuum') vacuumGroups.add(order.group);
      else this.spawnRobot(order.kind);
    }
    // A whole vacuum group comes back together (a new group, somewhere else).
    for (let i = 0; i < vacuumGroups.size; i++) this.spawnVacuumGroup();
  }

  private think(r: Robot, dt: number, players: GamePlayer[]): void {
    const now = this.host.now;
    // Burning (Thermal Paste Flamethrower and friends).
    if (r.burn) {
      if (now >= r.burn.until) r.burn = null;
      else {
        this.hurt(r, r.burn.dps * dt, r.burn.source, 'burned', 1, true);
        if (r.hp <= 0) return;
      }
    }
    if (r.slow && now >= r.slow.until) r.slow = null;

    if (now < r.stunnedUntil) {
      this.setState(r, 'stunned');
      r.charge = null;
      if (r.kind === 'drone') {
        // A stunned drone sinks toward the floor.
        const floor = this.host.nav.levelY(this.host.nav.levelOf(r.move.y - 1)) + 0.5;
        r.move.y = Math.max(floor, r.move.y - 2.5 * dt);
      } else {
        this.stepGround(r, null, 0, dt);
      }
      return;
    }
    if (r.state === 'stunned') this.setState(r, r.targetId ? 'chase' : 'return');

    if (r.kind === 'mannequin') this.updateWatched(r, players);

    // Look around 10 times a second (raycasts are the expensive part).
    if (now >= r.nextSenseAt) {
      r.nextSenseAt = now + SENSE_EVERY_MS;
      this.sense(r, players);
    }

    switch (r.kind) {
      case 'drone':
        this.thinkDrone(r, dt);
        break;
      case 'mech':
      case 'janitor':
        this.thinkBoss(r, dt);
        break;
      default:
        this.thinkWalker(r, dt);
    }
    if (r.move.y < KILL_Y) {
      // Fell out of the mall somehow: quietly gone, and it comes back later.
      r.hp = 0;
      this.queueRespawn(r);
    }
  }

  // ------------------------------------------------------------ senses ---

  /** Updates target / last seen position from what the robot can see right now. */
  private sense(r: Robot, players: GamePlayer[]): void {
    const now = this.host.now;
    const current = r.targetId ? this.host.getPlayer(r.targetId) : undefined;
    if (current && this.isValidTarget(current) && this.canSeePlayer(r, current)) {
      const s = current.state;
      r.lastSeen = { x: s.x, y: s.y, z: s.z, at: now };
      return;
    }
    if (r.targetId && (!current || !this.isValidTarget(current))) {
      r.targetId = null;
      r.lastSeen = null;
    }
    if (r.kind === 'mannequin' && r.watched) return;
    // Pick the closest player it can see.
    let best: GamePlayer | null = null;
    let bestD = Infinity;
    for (const p of players) {
      if (!this.isValidTarget(p)) continue;
      const s = p.state;
      const d = Math.hypot(s.x - r.move.x, s.y - r.move.y, s.z - r.move.z);
      if (d >= bestD || this.leashBroken(r, p) || !this.canSeePlayer(r, p)) continue;
      best = p;
      bestD = d;
    }
    if (!best) return;
    if (r.targetId === best.id) return;
    // Bosses only care about intruders near the place they guard.
    if (isBoss(r.kind) && this.distToHome(best.state.x, best.state.z, r) > r.def.leash) return;
    this.acquire(r, best);
    if (r.kind === 'drone') this.raiseAlarm(r, best);
  }

  private acquire(r: Robot, p: GamePlayer): void {
    const now = this.host.now;
    const fresh = r.targetId !== p.id;
    r.targetId = p.id;
    r.lastSeen = { x: p.state.x, y: p.state.y, z: p.state.z, at: now };
    if (fresh) r.noticedAt = now;
    if (r.state !== 'chase' && r.state !== 'attack' && r.state !== 'windup' && r.state !== 'charge')
      this.setState(r, 'chase');
    // Vacuums hunt as a pack.
    if (r.group >= 0) {
      for (const o of this.robots) {
        if (o !== r && o.group === r.group && o.hp > 0 && o.targetId !== p.id) {
          o.targetId = p.id;
          o.lastSeen = r.lastSeen;
          o.noticedAt = now;
          this.setState(o, 'chase');
        }
      }
    }
  }

  private isValidTarget(p: GamePlayer): boolean {
    return !p.combat.dead && this.host.now >= p.combat.protectedUntil;
  }

  private canSeePlayer(r: Robot, p: GamePlayer): boolean {
    const s = p.state;
    const eyeY = robotCenterY(r.kind, r.move.y) + (r.kind === 'drone' ? 0 : 0.3);
    const d = Math.hypot(s.x - r.move.x, s.z - r.move.z);
    if (d > r.def.sight || Math.abs(s.y - r.move.y) > (r.kind === 'drone' ? 6 : 3.5)) return false;
    // Very close: it notices you even behind its back (bumping into it).
    if (d > 2 && !inRobotFov(r.move.yaw, r.def.fov, r.move.x, r.move.z, s.x, s.z)) return false;
    return this.combat.canSeeLine(r.move.x, eyeY, r.move.z, s.x, s.y + 1.2, s.z);
  }

  /** Mannequins freeze while any player has them on screen with a clear line. */
  private updateWatched(r: Robot, players: GamePlayer[]): void {
    const cone = r.def.watchCone ?? 50;
    const range = r.def.watchRange ?? 60;
    const cy = r.move.y + 1.4;
    let watched = false;
    for (const p of players) {
      const s = p.state;
      const eye = s.y + eyeHeight(s);
      if (!inViewCone(s.x, eye, s.z, s.yaw, s.pitch, r.move.x, cy, r.move.z, cone, range)) continue;
      // Either the head or the feet visible counts.
      if (
        this.combat.canSeeLine(s.x, eye, s.z, r.move.x, cy, r.move.z) ||
        this.combat.canSeeLine(s.x, eye, s.z, r.move.x, r.move.y + 0.4, r.move.z)
      ) {
        watched = true;
        break;
      }
    }
    if (watched && !r.watched) {
      // Every time you look back it stands in a different pose. Creepy.
      r.pose = (r.pose + 1 + Math.floor(this.rng.next() * 4)) % 5;
      r.move.vx = 0;
      r.move.vz = 0;
    }
    r.watched = watched;
  }

  /** A loud thing happened (a shot, an explosion, someone sprinting): nearby robots come to look. */
  noise(x: number, y: number, z: number, radius: number): void {
    for (const r of this.robots) {
      if (r.hp <= 0 || r.targetId) continue;
      if (r.state === 'stunned' || (r.kind === 'mannequin' && r.watched)) continue;
      const hear = radius * r.def.hearing;
      if (Math.abs(y - r.move.y) > 6 && r.kind !== 'drone') continue;
      if (Math.hypot(x - r.move.x, z - r.move.z) > hear) continue;
      if (isBoss(r.kind) && this.host.nav.levelOf(y) !== r.home.level) continue;
      if (isBoss(r.kind) && this.distToHome(x, z, r) > r.def.leash) continue;
      this.investigatePoint(r, x, y, z);
    }
  }

  private investigatePoint(r: Robot, x: number, y: number, z: number): void {
    const level = this.host.nav.levelOf(y);
    r.investigate = { x, z, level };
    this.setState(r, 'alert');
    r.path = [];
    r.pathGoal = null;
    if (r.group >= 0) {
      for (const o of this.robots) {
        if (o !== r && o.group === r.group && o.hp > 0 && !o.targetId && o.state !== 'alert') {
          o.investigate = { x, z, level };
          this.setState(o, 'alert');
          o.path = [];
          o.pathGoal = null;
        }
      }
    }
  }

  /** A drone saw you: siren, and every robot within 26 m on that floor comes to that spot. */
  private raiseAlarm(drone: Robot, p: GamePlayer): void {
    const s = p.state;
    this.combat.pushFx({ k: 'alarm', p: [r2(drone.move.x), r2(drone.move.y), r2(drone.move.z)] });
    const radius = drone.def.alertRadius ?? 26;
    for (const r of this.robots) {
      if (r === drone || r.hp <= 0 || r.targetId) continue;
      if (Math.hypot(r.move.x - s.x, r.move.z - s.z) > radius) continue;
      if (this.robotLevel(r) !== this.host.nav.levelOf(s.y)) continue;
      if (isBoss(r.kind) && this.distToHome(s.x, s.z, r) > r.def.leash) continue;
      this.investigatePoint(r, s.x, s.y, s.z);
    }
  }

  // ------------------------------------------------------------- brains ---

  /** Vacuums and mannequins: walk, chase, bite. */
  private thinkWalker(r: Robot, dt: number): void {
    if (r.kind === 'mannequin' && r.watched) {
      // Frozen. Not even turning its head.
      r.move.vx = 0;
      r.move.vz = 0;
      return;
    }
    const speedChase = r.def.chaseSpeed * this.scale.speed;
    const speedWalk = r.def.walkSpeed * this.scale.speed;
    const target = this.currentTarget(r);
    if (target) {
      if (this.reacting(r)) {
        this.face(r, target.state.x, target.state.z, dt);
        this.stepGround(r, null, 0, dt);
        return;
      }
      if (this.leashBroken(r, target)) {
        this.giveUp(r);
      } else {
        const s = target.state;
        const reach = r.def.attack.range + MOVEMENT.RADIUS;
        const d = Math.hypot(s.x - r.move.x, s.z - r.move.z);
        if (d <= reach && Math.abs(s.y - r.move.y) < 1.5) {
          this.setState(r, 'attack');
          this.face(r, s.x, s.z, dt);
          this.stepGround(r, null, 0, dt);
          this.meleeAttack(r, target);
          return;
        }
        this.setState(r, 'chase');
        const goal = this.chaseGoal(r, target);
        this.stepGround(r, this.followPath(r, goal), speedChase, dt);
        return;
      }
    }
    this.wander(r, dt, speedWalk, speedChase);
  }

  /**
   * The bosses: walk slowly, slam up close, charge from a distance. The
   * Janitor also throws soap and gets faster in every phase.
   */
  private thinkBoss(r: Robot, dt: number): void {
    const now = this.host.now;
    const def = r.def;
    const ch = def.charge!;
    this.landSoap(r);
    const phase = this.updatePhase(r);
    const pace = (phase?.speed ?? 1) * this.scale.speed;
    if (r.charge) {
      this.stepCharge(r, dt);
      return;
    }
    const target = this.currentTarget(r);
    // No one around for a while: it repairs itself back to full.
    if (!target && now - r.lastDamagedAt > 10_000 && r.hp < r.maxHp) {
      r.hp = Math.min(r.maxHp, r.hp + r.maxHp * 0.05 * dt);
      if (r.hp >= r.maxHp) r.phase = 0; // the fight starts over
    }
    if (target) {
      if (this.reacting(r)) {
        this.face(r, target.state.x, target.state.z, dt);
        this.stepGround(r, null, 0, dt);
        return;
      }
      if (this.leashBroken(r, target)) {
        this.giveUp(r);
      } else {
        const s = target.state;
        const d = Math.hypot(s.x - r.move.x, s.z - r.move.z);
        const reach = def.attack.range + MOVEMENT.RADIUS;
        if (d <= reach && Math.abs(s.y - r.move.y) < 2.5) {
          this.setState(r, 'attack');
          this.face(r, s.x, s.z, dt);
          this.stepGround(r, null, 0, dt);
          this.slam(r, phase?.rate ?? 1);
          return;
        }
        const sees = r.lastSeen !== null && now - r.lastSeen.at < 300;
        if (sees && def.soap && now >= r.nextSoapAt && d <= def.soap.range) {
          this.throwSoap(r, def.soap, phase, target);
        }
        const mayCharge = phase?.charge ?? true;
        if (mayCharge && sees && now >= r.nextChargeAt && d >= ch.minRange && d <= ch.maxRange) {
          // Wind up: stop, flash, then charge in a straight line.
          r.charge = {
            phase: 'windup',
            until: now + ch.windup * 1000 * this.scale.reaction,
            dx: 0,
            dz: 0,
            hit: new Set(),
          };
          this.setState(r, 'windup');
          this.combat.pushFx({ k: 'windup', id: r.id });
          return;
        }
        this.setState(r, 'chase');
        const goal = this.chaseGoal(r, target);
        this.stepGround(r, this.followPath(r, goal), def.chaseSpeed * pace, dt);
        return;
      }
    }
    this.wander(r, dt, def.walkSpeed * pace, def.chaseSpeed * pace);
  }

  /** Less health = the next phase: an announcement, faster attacks, and helpers. */
  private updatePhase(r: Robot): RobotPhaseDef | null {
    const phases = r.def.phases;
    if (!phases) return null;
    const reached = bossPhase(r.def, r.hp / r.maxHp);
    if (reached > r.phase) {
      r.phase = reached;
      this.combat.pushFx({ k: 'phase', id: r.id, n: reached + 1 });
      r.nextSoapAt = 0;
      this.callVacuums(r, phases[reached]!.summon);
    }
    return phases[r.phase]!;
  }

  /** The Janitor's little helpers: vacuums that go straight for whoever it's fighting. */
  private callVacuums(r: Robot, count: number): void {
    const level = this.robotLevel(r);
    const here: NavPoint = { x: r.move.x, z: r.move.z, level };
    const group = this.nextGroup++;
    for (let i = 0; i < count && this.robots.length < ROBOT_POPULATION.maxRobots + 8; i++) {
      const p = this.host.nav.randomPoint(this.rng, level, here, 4) ?? here;
      const v = this.create('vacuum', p, group, r.home, true);
      v.targetId = r.targetId;
      v.lastSeen = r.lastSeen;
      v.noticedAt = this.host.now;
      this.setState(v, r.targetId ? 'chase' : 'idle');
    }
  }

  /**
   * Throws soap: the first one where you're about to be, the others around
   * you. It lands after a moment, so watch the floor and step aside.
   */
  private throwSoap(
    r: Robot,
    soap: RobotSoapDef,
    phase: RobotPhaseDef | null,
    target: GamePlayer,
  ): void {
    const now = this.host.now;
    r.nextSoapAt = now + (soap.cooldown * 1000) / (phase?.rate ?? 1);
    const s = target.state;
    const level = this.robotLevel(r);
    const y = this.host.nav.levelY(level);
    const throws = phase?.soapThrows ?? 1;
    for (let i = 0; i < throws; i++) {
      const spread = i === 0 ? 0 : 2 + this.rng.next() * 3.5;
      const angle = this.rng.next() * Math.PI * 2;
      const x = s.x + s.vx * soap.throwSeconds * 0.6 + Math.cos(angle) * spread;
      const z = s.z + s.vz * soap.throwSeconds * 0.6 + Math.sin(angle) * spread;
      if (!this.host.nav.isWalkable(level, x, z)) continue;
      const ms = soap.throwSeconds * 1000 + i * 120;
      r.soap.push({ at: now + ms, x, y, z });
      this.combat.pushFx({
        k: 'soap',
        id: r.id,
        p: [r2(x), r2(y), r2(z)],
        r: soap.radius,
        ms,
      });
    }
  }

  private landSoap(r: Robot): void {
    const soap = r.def.soap;
    if (!soap || r.soap.length === 0) return;
    for (let i = r.soap.length - 1; i >= 0; i--) {
      const s = r.soap[i]!;
      if (this.host.now < s.at) continue;
      r.soap.splice(i, 1);
      this.combat.soapPuddle(r, soap, s.x, s.y, s.z);
    }
  }

  private stepCharge(r: Robot, dt: number): void {
    const now = this.host.now;
    const ch = r.def.charge!;
    const c = r.charge!;
    const target = this.currentTarget(r);
    if (c.phase === 'windup') {
      if (target) this.face(r, target.state.x, target.state.z, dt, 6);
      this.stepGround(r, null, 0, dt);
      if (now < c.until) return;
      // Lock the direction now: you can dodge sideways once it starts.
      c.phase = 'run';
      c.until = now + ch.seconds * 1000;
      c.dx = -Math.sin(r.move.yaw);
      c.dz = -Math.cos(r.move.yaw);
      this.setState(r, 'charge');
      return;
    }
    const before = { x: r.move.x, z: r.move.z };
    const want = ch.speed * this.scale.speed;
    this.stepGround(r, null, want, dt, true);
    const moved = Math.hypot(r.move.x - before.x, r.move.z - before.z);
    // Run over everyone in the way (each player once per charge).
    for (const p of this.host.allPlayers()) {
      if (c.hit.has(p.id) || !this.isValidTarget(p)) continue;
      const s = p.state;
      if (Math.abs(s.y - r.move.y) > 2) continue;
      if (Math.hypot(s.x - r.move.x, s.z - r.move.z) > ch.hitRadius + MOVEMENT.RADIUS) continue;
      c.hit.add(p.id);
      const dealt = this.combat.robotHitPlayer(r, p, ch.damage * this.scale.damage, ch.name, [
        r.move.x,
        r.move.z,
      ]);
      if (dealt !== null && !p.combat.dead) {
        // Knocked flying (the server owns your position; your browser corrects itself).
        s.vx += c.dx * ch.knockback;
        s.vz += c.dz * ch.knockback;
        s.vy = 4;
        s.grounded = false;
      }
    }
    const elapsedRun = now - (c.until - ch.seconds * 1000);
    // Ran into a wall: it crashes and is stunned for a moment (your chance!).
    const crashed = elapsedRun > 250 && moved < want * dt * 0.3;
    if (crashed) {
      r.stunnedUntil = now + ch.crashStun * 1000;
      this.combat.pushFx({
        k: 'boom',
        p: [r2(r.move.x + c.dx), r2(r.move.y + 1.5), r2(r.move.z + c.dz)],
        r: 1.2,
        c: '#ffd43b',
      });
    }
    if (crashed || now >= c.until) {
      r.charge = null;
      r.nextChargeAt = now + ch.cooldown * 1000;
      r.move.vx = 0;
      r.move.vz = 0;
      this.setState(r, crashed ? 'stunned' : 'chase');
    }
  }

  /** Drones: patrol a loop, spot you with the spotlight, keep their distance and tase. */
  private thinkDrone(r: Robot, dt: number): void {
    const now = this.host.now;
    const target = this.currentTarget(r);
    const speedChase = r.def.chaseSpeed * this.scale.speed;
    const speedWalk = r.def.walkSpeed * this.scale.speed;
    if (target && !this.reacting(r) && !this.leashBroken(r, target)) {
      const s = target.state;
      const d = Math.hypot(s.x - r.move.x, s.z - r.move.z);
      // Drones stay on their own floor (they shoot across the atrium if they can see you).
      const level = r.home.level;
      // Hover `keepAway` metres from you, on the concourse.
      const keep = r.def.keepAway ?? 7;
      let gx = r.move.x;
      let gz = r.move.z;
      if (d > keep + 1.5 || d < keep - 2) {
        const ux = (r.move.x - s.x) / (d || 1);
        const uz = (r.move.z - s.z) / (d || 1);
        gx = s.x + ux * keep;
        gz = s.z + uz * keep;
      }
      gz = Math.max(-CONCOURSE_HALF_DEPTH + 1, Math.min(CONCOURSE_HALF_DEPTH - 1, gz));
      const goal = this.snapGoal({ x: gx, z: gz, level });
      this.face(r, s.x, s.z, dt, 5);
      this.flyTo(r, goal ? this.followPath(r, goal) : null, speedChase, dt, level, false);
      const sees = r.lastSeen !== null && now - r.lastSeen.at < 300;
      if (sees && d <= r.def.attack.range) {
        this.setState(r, 'attack');
        this.taser(r, target);
      } else {
        this.setState(r, 'chase');
      }
      return;
    }
    if (target && this.reacting(r)) {
      this.face(r, target.state.x, target.state.z, dt, 5);
      this.flyTo(r, null, 0, dt, r.home.level, true);
      return;
    }
    if (target) this.giveUp(r);
    if (r.state === 'alert' && r.investigate) {
      const goal = this.snapGoal({
        x: r.investigate.x,
        z: Math.max(-CONCOURSE_HALF_DEPTH + 1, Math.min(CONCOURSE_HALF_DEPTH - 1, r.investigate.z)),
        level: r.home.level,
      });
      const wp = goal ? this.followPath(r, goal) : null;
      this.flyTo(r, wp, speedChase, dt, r.home.level, true);
      if (!wp || this.arrived(r, goal!)) {
        if (now - r.stateSince > AI.searchSeconds * 1000 + 4000 || !wp) {
          r.investigate = null;
          this.setState(r, 'patrol');
        }
      }
      return;
    }
    // Patrol loop.
    this.setState(r, 'patrol');
    const goal = r.route[r.routeIndex % Math.max(1, r.route.length)] ?? r.home;
    const wp = this.followPath(r, goal);
    this.flyTo(r, wp, speedWalk, dt, goal.level, true);
    if (!wp || this.arrived(r, goal)) {
      r.routeIndex = (r.routeIndex + 1) % Math.max(1, r.route.length);
      r.path = [];
      r.pathGoal = null;
    }
  }

  /** Idle / patrol / alert / return for walkers and the Mech. */
  private wander(r: Robot, dt: number, walk: number, run: number): void {
    const now = this.host.now;
    if (r.state === 'chase' || r.state === 'attack') {
      // Lost the target: go look where it was last seen.
      if (r.lastSeen) {
        this.investigatePoint(r, r.lastSeen.x, r.lastSeen.y, r.lastSeen.z);
        r.lastSeen = null;
      } else this.setState(r, 'return');
    }
    if (r.state === 'alert') {
      const goal = r.investigate ? this.snapGoal(r.investigate) : null;
      if (!goal) {
        this.setState(r, 'return');
      } else if (this.arrived(r, goal)) {
        // Look around for a moment, then go home.
        r.move.yaw += dt * 1.5;
        this.stepGround(r, null, 0, dt);
        if (now - r.stateSince > AI.searchSeconds * 1000 + 6000) {
          r.investigate = null;
          this.setState(r, 'return');
        }
        if (this.stuckFor(r, 4000)) this.setState(r, 'return');
        return;
      } else {
        const wp = this.followPath(r, goal);
        if (!wp || now - r.stateSince > 20_000) {
          r.investigate = null;
          this.setState(r, 'return');
        } else {
          this.stepGround(r, wp, run * 0.8, dt);
        }
        return;
      }
    }
    if (r.state === 'return') {
      if (this.arrived(r, r.home)) {
        this.setState(r, 'idle');
        r.idleUntil = now + this.idleTime();
      } else {
        const wp = this.followPath(r, r.home);
        if (!wp || now - r.stateSince > 30_000) {
          this.warpHomeIfUnseen(r);
          this.setState(r, 'idle');
          r.idleUntil = now + this.idleTime();
        } else {
          this.stepGround(r, wp, walk, dt);
        }
        return;
      }
    }
    if (r.state === 'idle') {
      this.stepGround(r, null, 0, dt);
      if (now >= r.idleUntil && r.def.patrolRadius > 0) {
        const p = this.host.nav.randomPoint(this.rng, r.home.level, r.home, r.def.patrolRadius);
        if (p) {
          r.investigate = p;
          this.setState(r, 'patrol');
          r.path = [];
          r.pathGoal = null;
        } else r.idleUntil = now + this.idleTime();
      }
      return;
    }
    if (r.state === 'patrol') {
      const goal = r.investigate ?? r.home;
      const wp = this.followPath(r, goal);
      if (!wp || this.arrived(r, goal) || now - r.stateSince > 15_000) {
        r.investigate = null;
        this.setState(r, 'idle');
        r.idleUntil = now + this.idleTime();
        this.stepGround(r, null, 0, dt);
      } else {
        this.stepGround(r, wp, walk, dt);
      }
      return;
    }
    // Any other state with nothing to do.
    this.setState(r, 'idle');
    this.stepGround(r, null, 0, dt);
  }

  // ---------------------------------------------------------- attacks ---

  private meleeAttack(r: Robot, target: GamePlayer): void {
    const now = this.host.now;
    if (now < r.nextAttackAt) return;
    const a = r.def.attack;
    r.nextAttackAt = now + 1000 / a.rate;
    this.combat.pushFx({ k: 'rhit', id: r.id, rk: r.kind });
    this.combat.robotHitPlayer(r, target, a.damage * this.scale.damage, a.name, [
      r.move.x,
      r.move.z,
    ]);
  }

  /** A boss slam or mop sweep: hits everyone in front of it, not just its target. */
  private slam(r: Robot, rate: number): void {
    const now = this.host.now;
    if (now < r.nextAttackAt) return;
    const a = r.def.attack;
    r.nextAttackAt = now + 1000 / (a.rate * rate);
    this.combat.pushFx({ k: 'rhit', id: r.id, rk: r.kind });
    for (const p of this.host.allPlayers()) {
      if (!this.isValidTarget(p)) continue;
      const s = p.state;
      const d = Math.hypot(s.x - r.move.x, s.z - r.move.z);
      if (d > a.range + MOVEMENT.RADIUS || Math.abs(s.y - r.move.y) > 2.5) continue;
      if (!inRobotFov(r.move.yaw, 200, r.move.x, r.move.z, s.x, s.z)) continue;
      this.combat.robotHitPlayer(r, p, a.damage * this.scale.damage, a.name, [r.move.x, r.move.z]);
    }
  }

  private taser(r: Robot, target: GamePlayer): void {
    const now = this.host.now;
    if (now < r.nextAttackAt) return;
    const a = r.def.attack;
    r.nextAttackAt = now + 1000 / a.rate;
    const s = target.state;
    const from: [number, number, number] = [r.move.x, r.move.y - 0.2, r.move.z];
    const to: [number, number, number] = [s.x, s.y + 1.1, s.z];
    const d = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    const speed = Math.hypot(s.vx, s.vz);
    const hit = this.rng.next() < taserHitChance(a.accuracy ?? 0.8, d, a.range, speed);
    const miss = hit
      ? to
      : ([
          to[0] + (this.rng.next() - 0.5) * 2.4,
          to[1] + (this.rng.next() - 0.5) * 1.2,
          to[2] + (this.rng.next() - 0.5) * 2.4,
        ] as [number, number, number]);
    this.combat.pushFx({
      k: 'zap',
      a: [r2(from[0]), r2(from[1]), r2(from[2])],
      b: [r2(miss[0]), r2(miss[1]), r2(miss[2])],
      hit,
    });
    if (!hit) return;
    this.combat.robotHitPlayer(
      r,
      target,
      a.damage * this.scale.damage,
      a.name,
      [r.move.x, r.move.z],
      a.slow ? { amount: a.slow, seconds: a.slowSeconds ?? 1 } : undefined,
    );
  }

  // ----------------------------------------------------------- damage ---

  /** Box your shots have to hit. */
  hitBox(r: Robot): Box {
    return robotHitBox(r.kind, r.move.x, r.move.y, r.move.z);
  }

  /**
   * A player (or their gadget) hurt a robot. Returns the damage dealt after
   * armor, and whether that destroyed it. The robot turns on its attacker.
   */
  hurt(
    r: Robot,
    raw: number,
    attackerId: string | null,
    weapon: string,
    tier: number,
    ignoreArmor = false,
  ): { dealt: number; killed: boolean } {
    if (r.hp <= 0 || !(raw > 0)) return { dealt: 0, killed: false };
    const amount = ignoreArmor ? raw : damageAfterArmor(raw, r.def.armor);
    const dealt = Math.min(r.hp, amount);
    r.hp -= amount;
    r.lastDamagedAt = this.host.now;
    if (r.hp <= 0) {
      r.hp = 0;
      this.destroy(r, attackerId, weapon, tier);
      return { dealt, killed: true };
    }
    // Hit from behind? It turns around and comes for you.
    const attacker = attackerId ? this.host.getPlayer(attackerId) : undefined;
    if (attacker && this.isValidTarget(attacker) && r.targetId !== attacker.id) {
      if (!(
        isBoss(r.kind) && this.distToHome(attacker.state.x, attacker.state.z, r) > r.def.leash * 1.5
      )) {
        this.acquire(r, attacker);
        r.noticedAt = 0; // no reaction delay when you're shooting it
      }
    }
    return { dealt, killed: false };
  }

  stun(r: Robot, seconds: number): void {
    if (r.hp <= 0) return;
    r.stunnedUntil = Math.max(r.stunnedUntil, this.host.now + seconds * 1000);
    r.charge = null;
  }

  slowDown(r: Robot, amount: number, seconds: number): void {
    r.slow = { amount: Math.min(0.8, amount), until: this.host.now + seconds * 1000 };
  }

  ignite(r: Robot, dps: number, seconds: number, attackerId: string | null): void {
    r.burn = { dps, until: this.host.now + seconds * 1000, source: attackerId };
  }

  private destroy(r: Robot, killerId: string | null, weapon: string, tier: number): void {
    const center = robotCenterY(r.kind, r.move.y);
    this.combat.pushFx({ k: 'rdie', p: [r2(r.move.x), r2(center), r2(r.move.z)], rk: r.kind });
    this.dropParts(r, killerId ? this.host.luckOf(killerId) : 0);
    if (r.kind === 'janitor' && !this.host.serverRoomOpen) {
      const card = makeItem(INTERACT.KEYCARD, this.items, this.host.newUid());
      if (card) this.host.loot.drop(card, r.move.x, r.move.y, r.move.z, this.host.now);
    }
    this.queueRespawn(r);
    if (killerId) this.host.robotKilled(killerId, r.kind);
    this.combat.robotDestroyed(r, killerId, weapon, tier);
  }

  private queueRespawn(r: Robot): void {
    if (!this.enabled || r.summoned) return;
    const at = this.host.now + r.def.respawnSeconds * 1000;
    if (r.kind === 'vacuum') {
      // A group respawns when its last member is gone.
      const others = this.robots.some((o) => o !== r && o.group === r.group && o.hp > 0);
      if (!others) this.spawnQueue.push({ kind: 'vacuum', at, group: r.group });
      return;
    }
    this.spawnQueue.push({ kind: r.kind, at, group: -1 });
  }

  /** Robots are made of parts: they drop some when destroyed. Tougher robot = better parts. */
  private dropParts(r: Robot, luck: number): void {
    const drops = r.def.drops;
    if (this.rng.next() >= drops.chance) return;
    const [cMin, cMax] = drops.count;
    const count = cMin + Math.floor(this.rng.next() * (cMax - cMin + 1));
    const floorY = r.kind === 'drone' ? this.floorBelow(r.move.x, r.move.y, r.move.z) : r.move.y;
    for (let i = 0; i < count; i++) {
      const item = this.rollDrop(r, luck);
      if (!item) continue;
      const a = (i / Math.max(1, count)) * Math.PI * 2 + this.rng.next();
      const dist = 0.4 + this.rng.next() * 0.5;
      let x = r.move.x + Math.cos(a) * dist;
      let z = r.move.z + Math.sin(a) * dist;
      if (!this.host.nav.isWalkable(this.host.nav.levelOf(floorY), x, z)) {
        x = r.move.x;
        z = r.move.z;
      }
      this.host.loot.drop(item, x, floorY, z, this.host.now);
    }
  }

  private rollDrop(r: Robot, luck: number): ItemInstance | null {
    const drops = r.def.drops;
    const [tMin, tMax] = drops.tier;
    const roll = () => tMin + Math.floor(this.rng.next() * (tMax - tMin + 1));
    let tier = roll();
    if (luck > 0 && this.rng.next() < luck) tier = Math.max(tier, roll());
    if (drops.quantumChance !== undefined) tier = this.rng.next() < drops.quantumChance ? 5 : tMin;
    const zone = drops.zones[Math.floor(this.rng.next() * drops.zones.length)] as LootZoneId;
    const table = LOOT_CONFIG.zones[zone];
    if (!table) return null;
    // Only parts that exist at this rarity (a Quantum drop picks a part that can be Quantum).
    const atTier: Record<string, number> = {};
    for (const [id, weight] of Object.entries(table.parts)) {
      const def = getItemDef(id);
      if (def?.kind === 'part' && def.tierMin <= tier && tier <= def.tierMax) atTier[id] = weight;
    }
    const id = weightedPick(this.items, atTier) ?? weightedPick(this.items, table.parts);
    const def = id ? getItemDef(id) : undefined;
    if (def?.kind !== 'part') return null;
    return makePart(def, tier, this.items, this.host.newUid());
  }

  // ---------------------------------------------------------- movement ---

  private currentTarget(r: Robot): GamePlayer | null {
    if (!r.targetId) return null;
    const p = this.host.getPlayer(r.targetId);
    if (!p || !this.isValidTarget(p)) {
      r.targetId = null;
      return null;
    }
    // Lost sight for too long.
    if (!r.lastSeen || this.host.now - r.lastSeen.at > AI.loseSightSeconds * 1000) {
      r.targetId = null;
      return null;
    }
    return p;
  }

  /** Just noticed you: a short "huh?" before it reacts (difficulty changes how long). */
  private reacting(r: Robot): boolean {
    return this.host.now - r.noticedAt < AI.reactionSeconds * 1000 * this.scale.reaction;
  }

  private leashBroken(r: Robot, target: GamePlayer): boolean {
    // Nobody hunts through the whole building: one floor up or down at most.
    const floorsAway = Math.abs(this.host.nav.levelOf(target.state.y) - r.home.level);
    if (floorsAway > (isBoss(r.kind) ? 0 : 1)) return true;
    const away = this.distToHome(r.move.x, r.move.z, r);
    if (r.kind === 'drone') return away > r.def.leash;
    return away > r.def.leash && this.distToHome(target.state.x, target.state.z, r) > r.def.leash;
  }

  private giveUp(r: Robot): void {
    r.targetId = null;
    r.lastSeen = null;
    r.investigate = null;
    r.path = [];
    r.pathGoal = null;
    this.setState(r, r.kind === 'drone' ? 'patrol' : 'return');
  }

  private distToHome(x: number, z: number, r: Robot): number {
    return Math.hypot(x - r.home.x, z - r.home.z);
  }

  /** Where to run when chasing: your last seen spot (it doesn't see through walls). */
  private chaseGoal(r: Robot, target: GamePlayer): NavPoint {
    const nav = this.host.nav;
    const seen = r.lastSeen ?? { x: target.state.x, y: target.state.y, z: target.state.z };
    return { x: seen.x, z: seen.z, level: nav.levelOf(seen.y) };
  }

  /** A walkable point near the asked one, or null. */
  private snapGoal(p: NavPoint): NavPoint | null {
    const nav = this.host.nav;
    if (nav.isWalkable(p.level, p.x, p.z)) return p;
    const node = nav.nearestWalkable(p.level, p.x, p.z);
    return node < 0 ? null : nav.pointOf(node);
  }

  /**
   * Next point to walk toward on the way to `goal`. Walks straight when it
   * can; otherwise uses (and every 0.6 s refreshes) an A* path.
   */
  private followPath(r: Robot, goal: NavPoint): NavPoint | null {
    const nav = this.host.nav;
    const now = this.host.now;
    const level = this.robotLevel(r);
    // Same floor, clear straight line: no search needed.
    if (
      goal.level === level &&
      !this.onRamp(r) &&
      nav.lineWalkable(level, r.move.x, r.move.z, goal.x, goal.z)
    ) {
      r.path = [];
      r.pathGoal = goal;
      return goal;
    }
    const goalMoved =
      !r.pathGoal ||
      r.pathGoal.level !== goal.level ||
      Math.hypot(r.pathGoal.x - goal.x, r.pathGoal.z - goal.z) > 1.5;
    if ((r.path.length === 0 || goalMoved) && now >= r.nextPathAt) {
      if (this.pathCellsThisTick < PATH_CELLS_PER_TICK) {
        this.stats.paths++;
        r.nextPathAt = now + AI.repathSeconds * 1000;
        const from: NavPoint = { x: r.move.x, z: r.move.z, level };
        r.path = nav.findPath(from, goal, PATH_CELLS_MAX) ?? [];
        this.pathCellsThisTick += nav.lastExpansions;
        r.pathGoal = goal;
        if (r.path.length === 0) {
          r.nextPathAt = now + NO_PATH_WAIT_MS;
          return null;
        }
      }
    }
    // Drop the waypoints we've reached.
    while (r.path.length > 0) {
      const wp = r.path[0]!;
      if (Math.hypot(wp.x - r.move.x, wp.z - r.move.z) > ARRIVE) break;
      r.path.shift();
    }
    return r.path[0] ?? goal;
  }

  private robotLevel(r: Robot): number {
    const nav = this.host.nav;
    return r.kind === 'drone'
      ? nav.levelOf(r.move.y - (r.def.flyHeight ?? 3))
      : nav.levelOf(r.move.y);
  }

  private onRamp(r: Robot): boolean {
    const y = r.move.y - (r.kind === 'drone' ? (r.def.flyHeight ?? 3) : 0);
    const frac = y / this.host.nav.floorHeight;
    return Math.abs(frac - Math.round(frac)) > 0.04;
  }

  private arrived(r: Robot, p: NavPoint): boolean {
    return (
      Math.hypot(p.x - r.move.x, p.z - r.move.z) <= ARRIVE + 0.2 && this.robotLevel(r) === p.level
    );
  }

  private face(r: Robot, x: number, z: number, dt: number, rate = 8): void {
    r.move.yaw = turnToward(r.move.yaw, yawToward(r.move.x, r.move.z, x, z), rate * dt);
  }

  /**
   * Walks a ground robot toward `wp` with the players' own movement code
   * (same walls, same escalators). Big time steps are cut into small ones,
   * so a fast robot can't tunnel through a thin shop window.
   */
  private stepGround(
    r: Robot,
    wp: NavPoint | null,
    speed: number,
    dt: number,
    straight = false,
  ): void {
    const m = r.move;
    const slow = r.slow ? 1 - r.slow.amount : 1;
    const turnRate = isBoss(r.kind) ? 3.2 : r.kind === 'mannequin' ? 20 : 10;
    let moveZ = 0;
    if (straight) {
      moveZ = 1;
    } else if (wp && speed > 0) {
      m.yaw = turnToward(m.yaw, yawToward(m.x, m.z, wp.x, wp.z), turnRate * dt);
      moveZ = 1;
    }
    m.speedMul = Math.max(0.1, Math.min(3, (speed * slow) / MOVEMENT.WALK_SPEED));
    const input: MoveInput = { moveX: 0, moveZ, yaw: m.yaw, pitch: 0, buttons: 0 };
    const maxStep = 0.2;
    const steps = Math.max(1, Math.ceil((Math.max(speed, 1) * dt) / maxStep));
    for (let i = 0; i < steps; i++) stepMovement(m, input, dt / steps, this.host.world);
    if (moveZ > 0) this.checkStuck(r);
    else r.stuck = { x: m.x, z: m.z, at: this.host.now, strikes: r.stuck.strikes };
  }

  /** Drones fly: no gravity, they just glide toward the next point at their flying height. */
  private flyTo(
    r: Robot,
    wp: NavPoint | null,
    speed: number,
    dt: number,
    level: number,
    faceMovement: boolean,
  ): void {
    const m = r.move;
    const slow = r.slow ? 1 - r.slow.amount : 1;
    const flyY = this.host.nav.levelY(level) + (r.def.flyHeight ?? 3.3);
    // A gentle bob, so it looks like it hovers.
    const bob = Math.sin((this.host.now / 1000) * 2 + r.id) * 0.12;
    m.y += Math.max(-2 * dt, Math.min(2 * dt, flyY + bob - m.y));
    if (!wp || speed <= 0) {
      m.vx = 0;
      m.vz = 0;
      return;
    }
    const dx = wp.x - m.x;
    const dz = wp.z - m.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) return;
    const stepLen = Math.min(d, speed * slow * dt);
    // Don't fly through walls (a pillar, the edge of a store).
    const free = raycastBoxes(this.host.world, m.x, m.y, m.z, dx / d, 0, dz / d, stepLen + 0.5);
    const go = Math.max(0, Math.min(stepLen, free - 0.5));
    m.x += (dx / d) * go;
    m.z += (dz / d) * go;
    m.vx = (dx / d) * speed;
    m.vz = (dz / d) * speed;
    if (faceMovement) m.yaw = turnToward(m.yaw, yawToward(0, 0, dx, dz), 4 * dt);
    if (go < stepLen * 0.3) this.checkStuck(r);
  }

  /** Not getting anywhere for 1.5 s? Find a new path; after 3 tries, give up. */
  private checkStuck(r: Robot): void {
    const now = this.host.now;
    const st = r.stuck;
    if (now - st.at < STUCK_CHECK_MS) return;
    const moved = Math.hypot(r.move.x - st.x, r.move.z - st.z);
    if (moved < 0.35) {
      st.strikes++;
      r.path = [];
      r.pathGoal = null;
      r.nextPathAt = 0;
      if (st.strikes >= 3) {
        st.strikes = 0;
        if (r.targetId) this.giveUp(r);
        else {
          r.investigate = null;
          this.setState(r, 'idle');
          r.idleUntil = now + this.idleTime();
          this.warpHomeIfUnseen(r);
        }
      }
    } else st.strikes = 0;
    r.stuck = { x: r.move.x, z: r.move.z, at: now, strikes: st.strikes };
  }

  private stuckFor(r: Robot, ms: number): boolean {
    return this.host.now - r.stateSince > ms;
  }

  /** Last resort for a robot that can't get home: teleport, but only if nobody is near to see it. */
  private warpHomeIfUnseen(r: Robot): void {
    for (const p of this.host.allPlayers()) {
      const s = p.state;
      if (Math.hypot(s.x - r.move.x, s.z - r.move.z) < 40) return;
      if (Math.hypot(s.x - r.home.x, s.z - r.home.z) < 40) return;
    }
    const y =
      this.host.nav.levelY(r.home.level) + (r.kind === 'drone' ? (r.def.flyHeight ?? 3) : 0);
    Object.assign(r.move, { x: r.home.x, y, z: r.home.z, vx: 0, vy: 0, vz: 0 });
  }

  private setState(r: Robot, state: RobotStateName): void {
    if (r.state === state) return;
    r.state = state;
    r.stateSince = this.host.now;
  }

  private floorBelow(x: number, y: number, z: number): number {
    const down = raycastBoxes(this.host.world, x, y, z, 0, -1, 0, 30);
    return down < 30 ? y - down : 0;
  }

  // ---------------------------------------------------------- snapshots ---

  /** Robots within 70 m of (x, y, z), as compact arrays. */
  near(x: number, y: number, z: number): RobotTuple[] {
    const out: RobotTuple[] = [];
    const R2 = ROBOT_INTEREST_RADIUS * ROBOT_INTEREST_RADIUS;
    for (const r of this.robots) {
      if (r.hp <= 0) continue;
      const m = r.move;
      if ((m.x - x) ** 2 + (m.y - y) ** 2 + (m.z - z) ** 2 > R2) continue;
      if (!canShareView(this.host.layout, { x, y, z }, m)) continue;
      out.push([
        r.id,
        ROBOT_KINDS.indexOf(r.kind),
        r2(m.x),
        r2(m.y),
        r2(m.z),
        r2(m.yaw),
        Math.ceil(r.hp),
        r.maxHp,
        ROBOT_STATE[r.state],
        r.kind === 'mannequin' ? r.pose : r.def.phases ? r.phase + 1 : 0,
      ]);
    }
    return out;
  }
}

/** Kept here too for older imports (tests). */
export const mechStore = mechStoreOf;

function r2(value: number): number {
  return Math.round(value * 100) / 100;
}
