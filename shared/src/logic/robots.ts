import robotsJson from '../data/robots.json';
import type { Difficulty } from '../constants';
import { areaOf } from '../mallgen/places';
import type { Area, MallLayout } from '../mallgen/types';
import type { Box } from '../physics/geometry';

/**
 * Phase 6: the rogue mall robots (spec section 11). Numbers live in
 * data/robots.json; this file has the types and the small pure rules the
 * server AI and the browser both need (hit boxes, "is this mannequin being
 * watched", how many robots for N players).
 */

export const ROBOT_KINDS = ['vacuum', 'drone', 'mannequin', 'mech', 'janitor'] as const;
export type RobotKind = (typeof ROBOT_KINDS)[number];

export interface RobotAttackDef {
  readonly name: string;
  readonly damage: number;
  /** Attacks per second. */
  readonly rate: number;
  readonly range: number;
  readonly slow?: number;
  readonly slowSeconds?: number;
  /** Drones: chance to hit a standing target at point-blank range (less when far or moving). */
  readonly accuracy?: number;
}

export interface RobotChargeDef {
  readonly name: string;
  readonly damage: number;
  readonly speed: number;
  readonly seconds: number;
  readonly windup: number;
  readonly minRange: number;
  readonly maxRange: number;
  readonly cooldown: number;
  readonly hitRadius: number;
  readonly knockback: number;
  readonly crashStun: number;
}

/** Phase 8: the Janitor's soap puddles. */
export interface RobotSoapDef {
  /** Per second, while you stand in it. */
  readonly damage: number;
  readonly slow: number;
  readonly radius: number;
  readonly seconds: number;
  /** Time between the throw and the landing: your chance to step aside. */
  readonly throwSeconds: number;
  readonly cooldown: number;
  readonly range: number;
}

/** Phase 8: a boss changes how it fights as it loses health. */
export interface RobotPhaseDef {
  /** This phase lasts while its health is above this share. */
  readonly above: number;
  readonly name: string;
  readonly speed: number;
  readonly rate: number;
  readonly charge: boolean;
  readonly soapThrows: number;
  /** Robo-vacuums called in when the phase starts. */
  readonly summon: number;
}

export interface RobotDropsDef {
  readonly count: readonly [number, number];
  readonly tier: readonly [number, number];
  readonly zones: readonly string[];
  /** Chance that the robot drops anything at all. */
  readonly chance: number;
  /** Mech: chance per part to be Quantum instead of Prototype. */
  readonly quantumChance?: number;
}

export interface RobotDef {
  readonly kind: RobotKind;
  readonly name: string;
  readonly hp: number;
  readonly armor: number;
  /** Size, for hit boxes and drawing. */
  readonly radius: number;
  readonly height: number;
  readonly walkSpeed: number;
  readonly chaseSpeed: number;
  readonly sight: number;
  /** Field of view in degrees (360 = sees all around). */
  readonly fov: number;
  /** How well it hears noise: 1 = the full noise radius, 0.5 = half. */
  readonly hearing: number;
  readonly attack: RobotAttackDef;
  readonly charge?: RobotChargeDef;
  readonly soap?: RobotSoapDef;
  readonly phases?: readonly RobotPhaseDef[];
  /** Bosses: extra HP for every player after the first. */
  readonly hpPerPlayer?: number;
  /** Gives up and walks home when the chase goes this far from home. */
  readonly leash: number;
  readonly patrolRadius: number;
  readonly respawnSeconds: number;
  readonly drops: RobotDropsDef;
  /** Points for Mall Mayhem scoring (Phase 8). */
  readonly score: number;
  readonly flyHeight?: number;
  readonly keepAway?: number;
  readonly alertRadius?: number;
  readonly watchCone?: number;
  readonly watchRange?: number;
}

export interface DifficultyScale {
  readonly hp: number;
  readonly damage: number;
  readonly density: number;
  readonly speed: number;
  /** Multiplies reaction time: higher = slower to notice you. */
  readonly reaction: number;
}

interface PopulationRule {
  readonly base: number;
  readonly perPlayer: number;
}

export interface RobotAiConfig {
  readonly reactionSeconds: number;
  readonly repathSeconds: number;
  readonly loseSightSeconds: number;
  readonly searchSeconds: number;
  readonly idleSeconds: readonly [number, number];
  readonly nearDistance: number;
  readonly midDistance: number;
  readonly midEvery: number;
  readonly farEvery: number;
  readonly spawnSafeDistance: number;
  readonly noise: {
    readonly shot: number;
    readonly melee: number;
    readonly explosion: number;
    readonly sprint: number;
    readonly alarm: number;
    /** Phase 10: a workbench at work (spec 8.1: fusing is a risk). */
    readonly fusion: number;
  };
}

interface RobotsJson {
  kinds: Record<RobotKind, Omit<RobotDef, 'kind'>>;
  difficulty: Record<Difficulty, DifficultyScale>;
  population: {
    vacuumGroups: PopulationRule;
    vacuumGroupSize: [number, number];
    drones: PopulationRule;
    mannequins: PopulationRule;
    mechs: PopulationRule;
    janitors: PopulationRule;
    maxRobots: number;
  };
  ai: RobotAiConfig;
}

const DATA = robotsJson as unknown as RobotsJson;

export const ROBOT_DEFS: Readonly<Record<RobotKind, RobotDef>> = Object.fromEntries(
  ROBOT_KINDS.map((kind) => [kind, { kind, ...DATA.kinds[kind] }]),
) as Record<RobotKind, RobotDef>;

export const ROBOT_AI: RobotAiConfig = DATA.ai;
export const ROBOT_POPULATION = DATA.population;

export function difficultyScale(difficulty: Difficulty): DifficultyScale {
  return DATA.difficulty[difficulty] ?? DATA.difficulty.normal;
}

/** Max HP of a robot at a difficulty. Bosses get tougher with more players. */
export function robotMaxHp(kind: RobotKind, difficulty: Difficulty, players = 1): number {
  const def = ROBOT_DEFS[kind];
  const hp = def.hp + (def.hpPerPlayer ?? 0) * Math.max(0, players - 1);
  return Math.round(hp * difficultyScale(difficulty).hp);
}

/** Robots with a boss bar, a killfeed line and a home they defend. */
export function isBoss(kind: RobotKind): boolean {
  return kind === 'mech' || kind === 'janitor';
}

/** Which phase a boss is in (0-based) at this share of its health. */
export function bossPhase(def: RobotDef, hpShare: number): number {
  const phases = def.phases ?? [];
  const index = phases.findIndex((p) => hpShare > p.above);
  return index < 0 ? Math.max(0, phases.length - 1) : index;
}

export interface RobotCounts {
  vacuumGroups: number;
  drones: number;
  mannequins: number;
  mechs: number;
  janitors: number;
}

/**
 * How many robots for this many players (spec: "density scales with player
 * count"). Each kind = base + perPlayer × players, times the difficulty's
 * density, rounded, at least 1 of each.
 */
export function robotCounts(players: number, difficulty: Difficulty): RobotCounts {
  const n = Math.max(1, Math.min(8, Math.floor(players)));
  const density = difficultyScale(difficulty).density;
  const P = DATA.population;
  const count = (rule: PopulationRule) =>
    Math.max(1, Math.round((rule.base + rule.perPlayer * n) * density));
  return {
    vacuumGroups: count(P.vacuumGroups),
    drones: count(P.drones),
    mannequins: count(P.mannequins),
    // One Mall Cop Mech guards its store whatever the difficulty.
    mechs: Math.max(1, Math.round(P.mechs.base + P.mechs.perPlayer * n)),
    janitors: Math.max(1, Math.round(P.janitors.base + P.janitors.perPlayer * n)),
  };
}

/** The box your shots must hit. Drones fly, so their box is around (x, y, z) where y is the body center. */
export function robotHitBox(kind: RobotKind, x: number, y: number, z: number): Box {
  const def = ROBOT_DEFS[kind];
  const r = def.radius;
  if (kind === 'drone') {
    return { minX: x - r, maxX: x + r, minY: y - 0.35, maxY: y + 0.35, minZ: z - r, maxZ: z + r };
  }
  return { minX: x - r, maxX: x + r, minY: y, maxY: y + def.height, minZ: z - r, maxZ: z + r };
}

/** Where a robot's "eyes" / center of mass are (for line-of-sight and damage numbers). */
export function robotCenterY(kind: RobotKind, y: number): number {
  return kind === 'drone' ? y : y + ROBOT_DEFS[kind].height * 0.6;
}

/**
 * Is a viewer looking at a point? True when the point is inside a cone
 * around the view direction. For the mannequins: they freeze while ANY
 * player has them inside this cone (and a clear line, checked by the
 * server). 50° is about the edge of a 16:9 screen at our 75° vertical FOV.
 */
export function inViewCone(
  eyeX: number,
  eyeY: number,
  eyeZ: number,
  yaw: number,
  pitch: number,
  px: number,
  py: number,
  pz: number,
  coneDegrees: number,
  range: number,
): boolean {
  const dx = px - eyeX;
  const dy = py - eyeY;
  const dz = pz - eyeZ;
  const d = Math.hypot(dx, dy, dz);
  if (d > range) return false;
  if (d < 0.5) return true; // right in your face: you see it
  const cp = Math.cos(pitch);
  const fx = -Math.sin(yaw) * cp;
  const fy = Math.sin(pitch);
  const fz = -Math.cos(yaw) * cp;
  const dot = (fx * dx + fy * dy + fz * dz) / d;
  return dot >= Math.cos((coneDegrees * Math.PI) / 180);
}

/**
 * Horizontal field-of-view test for a robot facing `yaw` (0 = looking toward -Z,
 * the same convention as players). fov 360 always passes.
 */
export function inRobotFov(
  yaw: number,
  fovDegrees: number,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
): boolean {
  if (fovDegrees >= 360) return true;
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  const d = Math.hypot(dx, dz);
  if (d < 0.01) return true;
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  return (fx * dx + fz * dz) / d >= Math.cos(((fovDegrees / 2) * Math.PI) / 180);
}

/** Yaw that faces from (ax, az) toward (bx, bz). */
export function yawToward(ax: number, az: number, bx: number, bz: number): number {
  return Math.atan2(-(bx - ax), -(bz - az));
}

/** Turns `from` toward `to` by at most `maxStep` radians (shortest way round). */
export function turnToward(from: number, to: number, maxStep: number): number {
  let diff = to - from;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  if (Math.abs(diff) <= maxStep) return to;
  return from + Math.sign(diff) * maxStep;
}

/** Drone taser accuracy: worse with distance and against a moving target. */
export function taserHitChance(
  base: number,
  distance: number,
  range: number,
  targetSpeed: number,
): number {
  const far = Math.min(1, distance / Math.max(1, range));
  const moving = Math.min(1, targetSpeed / 7);
  return Math.max(0.15, Math.min(0.95, base * (1 - 0.45 * far) * (1 - 0.35 * moving)));
}

/**
 * Robot states as small numbers (they travel in every snapshot).
 * The client only needs enough to choose an animation and a light color.
 */
export const ROBOT_STATE = {
  idle: 0,
  patrol: 1,
  alert: 2,
  chase: 3,
  attack: 4,
  return: 5,
  stunned: 6,
  windup: 7,
  charge: 8,
} as const;
export type RobotStateName = keyof typeof ROBOT_STATE;

/** The Mall Cop Mech's beat: the warehouse in the basement (Phase 8). */
export function mechStoreOf(layout: MallLayout): Area {
  return areaOf(layout, 'warehouse');
}

/** Checks robots.json for mistakes (run by tests). */
export function validateRobotData(): string[] {
  const errors: string[] = [];
  for (const kind of ROBOT_KINDS) {
    const d = ROBOT_DEFS[kind];
    if (!d) {
      errors.push(`robots.json: missing kind ${kind}`);
      continue;
    }
    if (!(d.hp > 0)) errors.push(`${kind}: hp must be > 0`);
    if (!(d.attack.rate > 0)) errors.push(`${kind}: attack rate must be > 0`);
    if (d.drops.count[0] > d.drops.count[1]) errors.push(`${kind}: drops.count min > max`);
    if (d.drops.tier[0] < 1 || d.drops.tier[1] > 5 || d.drops.tier[0] > d.drops.tier[1])
      errors.push(`${kind}: drops.tier must be within 1-5`);
    if (d.drops.zones.length === 0) errors.push(`${kind}: drops.zones is empty`);
  }
  if (!ROBOT_DEFS.drone.flyHeight) errors.push('drone: flyHeight missing');
  if (!ROBOT_DEFS.mech.charge) errors.push('mech: charge missing');
  const phases = ROBOT_DEFS.janitor.phases ?? [];
  if (phases.length < 2 || phases.at(-1)?.above !== 0)
    errors.push('janitor: the last phase must be "above": 0');
  if (!ROBOT_DEFS.janitor.soap || !ROBOT_DEFS.janitor.charge)
    errors.push('janitor: soap or charge missing');
  return errors;
}
