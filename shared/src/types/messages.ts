import type { Difficulty, MatchMinutes } from '../constants';
import type { Appearance } from '../logic/appearance';
import type { EquipSlot } from '../logic/combat';
import type { ItemInstance, Tier } from '../logic/items';
import type { MoveInput, MoveState } from '../logic/movement';
import type { InteractTarget } from '../logic/interact';
import type { MarkPayload, MarkTarget } from '../logic/mark';
import type { RobotKind } from '../logic/robots';
import type { ResultRow, ScoreRow } from '../logic/score';
import type { UseAction } from '../logic/status';
import type { PackedSnapshot } from '../logic/wire';
import type { SpawnPoint } from '../mallgen/types';

/**
 * Every message that travels between client and server is declared here.
 * Socket.IO takes these interfaces as generics, so a typo in an event name or
 * a wrong payload shape is a compile error on both sides.
 *
 * Types only protect OUR code. A cheater can send anything, so the server
 * validates every payload at runtime with zod schemas (server/src/validation.ts).
 * Protocol details and the reasoning behind them: docs/NETCODE.md.
 */

// ---------------------------------------------------------------- lobby ---

export interface MatchSettings {
  seed: string;
  matchMinutes: MatchMinutes;
  difficulty: Difficulty;
}

export type RoomPhase = 'lobby' | 'playing';

export interface LobbyPlayer {
  /** Short server-assigned id like "p3". Never chosen by the client. */
  id: string;
  name: string;
  color: string;
  /** Phase 7: what their character looks like. Sent here because it rarely changes. */
  appearance: Appearance;
  ready: boolean;
  inMatch: boolean;
  isHost: boolean;
  isBot: boolean;
}

export interface LobbyState {
  phase: RoomPhase;
  hostId: string | null;
  players: LobbyPlayer[];
  settings: MatchSettings;
  /** Server time (ms) when the running match ends, or null in the lobby. */
  matchEndsAt: number | null;
}

/** C→S: first message after connecting. */
export interface HelloPayload {
  protocolVersion: number;
  name: string;
  /** Preferred color from PLAYER_COLORS (optional). */
  color?: string;
  /** Phase 7: your saved character (optional: the server has a default). */
  appearance?: Appearance;
  /** Load-test bots identify themselves, so they can't become host. */
  bot?: boolean;
}

/** S→C: the answer to a successful hello. */
export interface WelcomePayload {
  yourId: string;
  name: string;
  color: string;
  /** Server clock (ms, monotonic) when it answered. Used for clock sync. */
  serverTime: number;
  maxPlayers: number;
  lobby: LobbyState;
}

export type HelloResult = { ok: true; welcome: WelcomePayload } | { ok: false; error: string };

/** C→S: change your name and/or color in the lobby. */
export interface ProfilePayload {
  name: string;
  color: string;
}

// ---------------------------------------------------------------- match ---

/** One fixed simulation step of input (1/60 s), numbered so the server can acknowledge it. */
export interface InputCommand extends MoveInput {
  /** Increases by 1 every step. */
  seq: number;
}

/** C→S: a batch of steps, sent ~30 times a second (usually 2 steps per message). */
export interface InputPayload {
  inputs: InputCommand[];
}

/** S→C: sent to a player when they enter a match. */
export interface MatchStartPayload {
  seed: string;
  /** Server time (ms) when the match ends. */
  endsAt: number;
  spawn: SpawnPoint;
}

/** What everyone may know about another player. Numbers are rounded to save bytes. */
export interface PlayerSnapshot {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  crouching: boolean;
  grounded: boolean;
  /** Horizontal speed, for the walk animation. */
  speed: number;
  hp: number;
  maxHp: number;
  /** Eating or drinking right now (the character lifts the food to its mouth). */
  using: boolean;
  /** Phase 7: working at a Fusion Workbench (hands busy, "fusing…" on the name tag). */
  fus: boolean;
  /** Phase 5: waiting to respawn (the body is hidden). */
  dead: boolean;
  /** Phase 5: spawn protection (drawn as a shimmer; can't be hurt). */
  prot: boolean;
  /** Phase 5: which weapon slot is in their hand (0 or 1). */
  w: 0 | 1;
  /** Phase 5: hover pack firing (jet flame). */
  hov: boolean;
  /** Phase 5: hit by an EMP (sparks). */
  emp: boolean;
}

/** One line under a buff icon on the HUD, e.g. "+30% speed" until `endsAt`. */
export interface StatusEffectView {
  /** Item id that caused it: the HUD shows that item's icon. */
  source: string;
  label: string;
  /** Server time (ms) when it runs out. */
  endsAt: number;
}

/** Your own health, energy, buffs and what you're eating. Only sent to you. */
export interface StatusView {
  hp: number;
  maxHp: number;
  energy: number;
  maxEnergy: number;
  effects: StatusEffectView[];
  using: UseAction | null;
  reviveCharges: number;
}

/** Heat of one weapon slot (empty slot = fists, which never heat up). */
export interface WeaponView {
  defId: string;
  heat: number;
  /** Server ms: locked after overheating until then. */
  overheatedUntil: number;
  /** Server ms: venting (R) until then. */
  ventingUntil: number;
}

/** Phase 5: your own combat state, for the HUD. Only sent to you. */
export interface CombatView {
  /** Weapon slot in your hand. */
  weapon: 0 | 1;
  weapons: [WeaponView, WeaponView];
  /** Server ms when each gadget slot is ready again (0 = ready). -1 = used up this life. */
  gadgets: [number, number];
  /** Charge weapons: server ms when you started charging, or null. */
  chargeStartedAt: number | null;
  /** Set while you wait to respawn. */
  dead: { until: number; killer: string; weapon: string } | null;
  /** Server ms: spawn protection until then. */
  protectedUntil: number;
  /** Light where you stand, 0..1 (solar items charge with it). */
  light: number;
  /** Equipped solar items. */
  solar: number;
  /** Wi-Fi Scanner: enemies within `radius` are marked until `until`. */
  scan: { radius: number; until: number } | null;
  /** Total armor and damage reduction from your gear (for the HUD). */
  armor: number;
  reduction: number;
}

/** The receiving player's own authoritative state, for reconciliation. */
export interface OwnSnapshot {
  /** Highest input seq the server has processed for you. */
  ack: number;
  /** Full movement state after that input. */
  state: MoveState;
  status: StatusView;
  combat: CombatView;
  /** Phase 8: opening a sealed box or the Server Room (server times, ms). */
  hold: { kind: InteractTarget['kind']; startedAt: number; endsAt: number } | null;
}

/** Phase 5: a flying grenade, drone, disk, arrow or samsa. */
export interface ProjectileView {
  id: number;
  /** Shape to draw. */
  s: 'orb' | 'drone' | 'disk' | 'arrow' | 'samsa';
  /** Color. */
  c: string;
  x: number;
  y: number;
  z: number;
}

/** Phase 5: a lasting area: a slowing puddle (Memory Leak) or a smoke cloud. */
export interface ZoneView {
  id: number;
  /** soap = the Janitor's puddles (Phase 8). */
  k: 'leak' | 'smoke' | 'soap';
  x: number;
  y: number;
  z: number;
  r: number;
}

/** Phase 5: something a gadget put into the world. */
export interface DeployableView {
  id: number;
  k: 'decoy' | 'turret' | 'vacuum' | 'portal';
  owner: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
}

/** S→C, ~20 times a second during a match. */
export interface SnapshotPayload {
  /** Server time (ms) of this snapshot. */
  t: number;
  you: OwnSnapshot | null;
  /** OTHER players near you (interest management). */
  players: PlayerSnapshot[];
  /** Average server tick duration in ms (for the F3 overlay). */
  tickMs: number;
  /** Phase 4: workbenches someone is fusing at right now (they spark). */
  benches: number[];
  /** Phase 5: projectiles, zones and deployables near you. */
  projectiles: ProjectileView[];
  zones: ZoneView[];
  deployables: DeployableView[];
  /** Phase 6: robots near you (compact, see RobotTuple). */
  robots: RobotTuple[];
}

/**
 * Phase 6: one robot in a snapshot, as a plain array to keep snapshots small
 * (30 robots × 20 snapshots/s adds up):
 * [id, kind (index in ROBOT_KINDS), x, y, z, yaw, hp, maxHp, state (ROBOT_STATE), extra].
 * `extra` is the mannequin's pose number or the Janitor's phase (1-3); 0 for the others.
 * For drones, y is the middle of the body (they fly); for the others, the feet.
 */
export type RobotTuple = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export interface MatchEndPayload {
  reason: 'time' | 'host' | 'empty';
  /** Phase 8: everyone's match, best first (also players who left early). */
  results: ResultRow[];
}

// -------------------------------------------------------------- mayhem ---

/** C→S (Phase 8): I'm holding E on this box or door. */
export type InteractPayload = InteractTarget;

/** S→C: which boxes are open and whether the Server Room is. Sent on every change. */
export interface MallStatePayload {
  openedBoxes: number[];
  serverRoomOpen: boolean;
}

/** S→C: the live scoreboard, best first. At most twice a second. */
export interface ScoresPayload {
  rows: ScoreRow[];
}

/** S→C: the mall PA. Shown as a big banner. */
export interface AnnouncePayload {
  text: string;
  tone: 'info' | 'warning' | 'danger';
}

// ---------------------------------------------------------------- items ---

/** An item lying in the mall (on a shelf, or dropped by a player). */
export interface WorldItem {
  /** Server-assigned number. The client says "pick up 17", never "give me a GPU". */
  id: number;
  item: ItemInstance;
  /** Where the bottom of the item rests. */
  x: number;
  y: number;
  z: number;
  /**
   * Phase 5: a loot bag dropped when someone died. `item` is then a stand-in
   * (defId "loot_bag") and the real contents are listed here.
   */
  bag?: ItemInstance[];
}

/** S→C: every item in the mall (sent when you enter a match). */
export interface WorldItemsPayload {
  items: WorldItem[];
}

/** S→C: items that appeared or disappeared since the last update (batched per tick). */
export interface WorldItemsChangedPayload {
  added: WorldItem[];
  removed: number[];
}

/** S→C: your whole backpack, after every change. */
export interface InventoryPayload {
  items: ItemInstance[];
  weight: number;
  maxWeight: number;
  /** Phase 5: what you're wearing and holding (not in the backpack, doesn't weigh). */
  equipment: Partial<Record<EquipSlot, ItemInstance>>;
}

/** C→S: pick up the world item with this id. */
export interface PickupPayload {
  worldId: number;
}

/** C→S: drop `count` items from the stack `uid`. */
export interface DropPayload {
  uid: string;
  count: number;
}

/** C→S: start eating/drinking from the stack `uid`. */
export interface UseItemPayload {
  uid: string;
}

/** S→C: something happened to one of your items (for the coloured toast). */
export interface ItemEventPayload {
  /** made = a Samovar or other maker in your backpack made food. */
  kind: 'pickup' | 'used' | 'made';
  item: ItemInstance;
}

// --------------------------------------------------------------- fusion ---

/** C→S: start fusing these 2-4 parts at a workbench. */
export interface FusePayload {
  benchId: number;
  uids: string[];
}

/** C→S: take a fused item apart at a workbench. */
export interface DisassemblePayload {
  benchId: number;
  uid: string;
}

/** C→S: reroll a fused item's affixes, paying with one part. */
export interface RerollPayload {
  benchId: number;
  uid: string;
  partUid: string;
}

/**
 * S→C: what happened at your workbench. The result is NOT known while the
 * reel spins: the server rolls it only when the channel is complete, so the
 * "started" message can't give anything away.
 */
export type FusionEventPayload =
  | { state: 'started'; benchId: number; uids: string[]; endsAt: number; durationMs: number }
  | { state: 'cancelled'; reason: string }
  | { state: 'done'; item: ItemInstance; onFloor: boolean }
  | { state: 'disassembled'; from: string; items: ItemInstance[]; onFloor: number }
  | { state: 'rerolled'; item: ItemInstance };

/** S→C to everyone in the match: someone fused a legendary jackpot. */
export interface JackpotPayload {
  playerName: string;
  itemName: string;
  defId: string;
  benchId: number;
  /** Top of the workbench, where the golden beam stands. */
  x: number;
  y: number;
  z: number;
  /** Server time (ms) when the beam fades. */
  until: number;
}

// --------------------------------------------------------------- combat ---

/** C→S: put a fused item from your backpack into a slot. */
export interface EquipPayload {
  uid: string;
  slot: EquipSlot;
}

/** C→S: take the item out of a slot (back into the backpack). */
export interface UnequipPayload {
  slot: EquipSlot;
}

/** C→S: switch weapons, or use a gadget (0 = first slot, 1 = second). */
export interface SlotPayload {
  slot: 0 | 1;
}

/** One visible piece of someone's gear. */
export interface GearPiece {
  defId: string;
  tier: Tier;
  /** RGB-Lit affix: glows in rainbow colours. */
  rgb?: boolean;
}
export type GearView = Partial<Record<EquipSlot, GearPiece>>;

/** S→C: what a player wears and holds, sent when it changes (and all of it when you join). */
export interface GearPayload {
  id: string;
  gear: GearView;
}

type Vec3 = [number, number, number];

/** Something to draw or play: a tracer, a swing, an explosion. Broadcast once per tick. */
export type FxEvent =
  | { k: 'shot'; id: string; w: string; c: string; a: Vec3; b: Vec3; hit: boolean }
  | { k: 'swing'; id: string; w: string }
  | { k: 'boom'; p: Vec3; r: number; c: string }
  | { k: 'confetti'; p: Vec3 }
  | { k: 'jingle'; p: Vec3 }
  | { k: 'blink'; id: string; a: Vec3; b: Vec3 }
  | { k: 'fizzle'; id: string }
  | { k: 'pop'; p: Vec3 }
  | { k: 'gadget'; id: string; g: string; p: Vec3 }
  | { k: 'revive'; id: string; p: Vec3 }
  | { k: 'overheat'; id: string }
  /** Phase 6: a security drone spotted someone (siren). */
  | { k: 'alarm'; p: Vec3 }
  /** Phase 6: a drone's taser shot. */
  | { k: 'zap'; a: Vec3; b: Vec3; hit: boolean }
  /** Phase 6: a robot's melee attack (vacuum nibble, mannequin grab, mech slam). `id` = robot id. */
  | { k: 'rhit'; id: number; rk: string }
  /** Phase 6: a robot is about to charge. */
  | { k: 'windup'; id: number }
  /** Phase 8: the Janitor throws soap: it lands at `p` in `ms` and makes a puddle of radius `r`. */
  | { k: 'soap'; id: number; p: Vec3; r: number; ms: number }
  /** Phase 8: the Janitor enters its next phase. */
  | { k: 'phase'; id: number; n: number }
  /** Phase 8: someone ripped open a sealed box. */
  | { k: 'unbox'; p: Vec3 }
  /** Phase 6: a robot was destroyed. */
  | { k: 'rdie'; p: Vec3; rk: string };

export interface FxPayload {
  events: FxEvent[];
}

/** You hit something: hit marker and a floating damage number. */
export interface HitInfo {
  /** Player id, or "decoy"/"turret"/"vacuum", or "robot:drone" etc. (Phase 6). */
  target: string;
  dmg: number;
  kill: boolean;
  x: number;
  y: number;
  z: number;
}

/** You got hurt: red flash and an arrow toward where it came from. */
export interface HurtInfo {
  amount: number;
  /** Where the attacker was (x, z), or null for burns and falls. */
  from: [number, number] | null;
}

/** S→C, to one player: hits you landed and damage you took this tick. */
export interface FeedbackPayload {
  hits: HitInfo[];
  hurts: HurtInfo[];
}

/** S→C to everyone: "Dovud [Overvolted Beam Rifle] Bot 3". */
export interface KillfeedPayload {
  killerId: string | null;
  killer: string;
  killerColor: string;
  victimId: string;
  victim: string;
  victimColor: string;
  /** The weapon's full generated name, or "Fists", "fell", "burned". */
  weapon: string;
  tier: number;
}

/** S→C, to the victim: the death screen. */
export interface DeathPayload {
  killer: string;
  weapon: string;
  /** Server ms when you respawn. */
  respawnAt: number;
  /** How many parts went into your loot bag. */
  dropped: number;
}

// ----------------------------------------------------------------- chat ---

export interface ChatPayload {
  text: string;
}

export interface ChatMessage {
  /** null for system messages ("Dovud joined"). */
  fromId: string | null;
  name: string;
  color: string;
  text: string;
  system: boolean;
}

// ---------------------------------------------------------------- admin ---

/**
 * Host-only commands (typed in chat as /end, /kick Name). `give`, `hurt` and
 * `tp` are test cheats: the server only allows them in dev mode or when started
 * with OVERCLOCK_CHEATS=1.
 */
export type AdminCommand =
  | { command: 'endMatch' }
  | { command: 'kick'; targetId: string }
  | { command: 'give'; defId: string; tier?: number; count?: number }
  /** Phase 5: /hurt can kill you now (to test death and the loot bag). */
  | { command: 'hurt'; amount: number }
  | { command: 'tp'; x: number; y: number; z: number }
  | { command: 'luck' }
  /** Phase 6 test cheats: put a robot in front of you; turn all robots off/on, or clear them. */
  | { command: 'spawnRobot'; kind: RobotKind }
  | { command: 'robots'; mode: 'on' | 'off' | 'clear' }
  /** Phase 8 test cheat: the match ends in this many seconds. */
  | { command: 'time'; seconds: number };

// ---------------------------------------------------------------- misc ---

export interface ServerNoticePayload {
  level: 'info' | 'warning' | 'error';
  message: string;
}

/** Messages the CLIENT sends to the SERVER. */
export interface ClientToServerEvents {
  hello: (payload: HelloPayload, ack: (result: HelloResult) => void) => void;
  setProfile: (payload: ProfilePayload) => void;
  /** Phase 7: your whole character, sent when you change it in the lobby. */
  customizeUpdate: (payload: Appearance) => void;
  setReady: (ready: boolean) => void;
  updateSettings: (settings: MatchSettings) => void;
  startMatch: () => void;
  joinMatch: () => void;
  input: (payload: InputPayload) => void;
  chat: (payload: ChatPayload) => void;
  adminCommand: (payload: AdminCommand) => void;
  pickup: (payload: PickupPayload) => void;
  drop: (payload: DropPayload) => void;
  useItem: (payload: UseItemPayload) => void;
  cancelUse: () => void;
  fuse: (payload: FusePayload) => void;
  cancelFusion: () => void;
  disassemble: (payload: DisassemblePayload) => void;
  rerollAffixes: (payload: RerollPayload) => void;
  equip: (payload: EquipPayload) => void;
  unequip: (payload: UnequipPayload) => void;
  selectWeapon: (payload: SlotPayload) => void;
  useGadget: (payload: SlotPayload) => void;
  /** R: dump the heat of the weapon in your hand. */
  vent: () => void;
  /** Phase 8: start / stop holding E on a sealed box or the Server Room door. */
  interact: (payload: InteractPayload) => void;
  stopInteract: () => void;
  /** Phase 9: ping what's under the crosshair (middle mouse). */
  mark: (payload: MarkTarget) => void;
  /** Latency probe: the server acks with its clock (ms). */
  ping: (clientTime: number, ack: (serverTime: number) => void) => void;
}

/** Messages the SERVER sends to the CLIENT. */
export interface ServerToClientEvents {
  lobbyState: (state: LobbyState) => void;
  matchStart: (payload: MatchStartPayload) => void;
  /** Packed (see logic/wire.ts): use a SnapshotUnpacker to read it. */
  snapshot: (payload: PackedSnapshot) => void;
  matchEnd: (payload: MatchEndPayload) => void;
  chat: (message: ChatMessage) => void;
  serverNotice: (payload: ServerNoticePayload) => void;
  worldItems: (payload: WorldItemsPayload) => void;
  worldItemsChanged: (payload: WorldItemsChangedPayload) => void;
  inventory: (payload: InventoryPayload) => void;
  itemEvent: (payload: ItemEventPayload) => void;
  fusion: (payload: FusionEventPayload) => void;
  jackpot: (payload: JackpotPayload) => void;
  gear: (payload: GearPayload) => void;
  fx: (payload: FxPayload) => void;
  feedback: (payload: FeedbackPayload) => void;
  killfeed: (payload: KillfeedPayload) => void;
  death: (payload: DeathPayload) => void;
  mallState: (payload: MallStatePayload) => void;
  scores: (payload: ScoresPayload) => void;
  announce: (payload: AnnouncePayload) => void;
  /** Phase 9: someone pinged something. */
  mark: (payload: MarkPayload) => void;
}

export type InterServerEvents = Record<string, never>;

/** Data the server attaches to each socket after a successful hello. */
export interface SocketData {
  playerId?: string;
}
