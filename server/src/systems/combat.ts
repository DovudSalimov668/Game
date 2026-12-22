import {
  addDebuff,
  addHeat,
  addItem,
  affixEffects,
  aimDirection,
  applyAffixes,
  applyDamage,
  attackInterval,
  backBehavior,
  buffTotal,
  BUTTON,
  canFireHeat,
  chooseLootDrop,
  COMBAT_RULES,
  createHeat,
  createMoveState,
  damageAfterArmor,
  damageReduction,
  EQUIP_SLOTS,
  equipError,
  eyeHeight,
  findItem,
  FISTS_ID,
  gadgetBehavior,
  gadgetCooldown,
  gearTotals,
  getItemDef,
  hasEffect,
  inMeleeArc,
  floorOf,
  INTEREST_RADIUS,
  isBoss,
  isEmpd,
  isSolarItem,
  lightLevel,
  maxEnergyOf,
  maxHpOf,
  MOVEMENT,
  outgoingDamage,
  playerHeight,
  playerHitBox,
  raycastBoxes,
  rayHitsPlayer,
  removeItem,
  robotCenterY,
  ROBOT_AI,
  solarCooldownRate,
  solarEnergyRegen,
  speedMultiplier,
  spreadDirection,
  startVent,
  stepHeat,
  stepMovement,
  wearMultiplier,
  weaponProfile,
  type Box,
  type CollisionWorld,
  type CombatView,
  type DeathPayload,
  type DeployableView,
  type EquipSlot,
  type Equipment,
  type FeedbackPayload,
  type FxEvent,
  type GadgetBehavior,
  type GearView,
  type InputCommand,
  type ItemInstance,
  type KillfeedPayload,
  type MallLayout,
  type MoveState,
  type OnHit,
  type ProjectileSpec,
  type ProjectileView,
  type RobotKind,
  type RobotSoapDef,
  type SpawnPoint,
  type WeaponHeat,
  type WeaponProfile,
  type ZoneView,
} from '@overclock/shared';
import type { GamePlayer, ItemResult } from '../Game';
import type { LootSystem } from './loot';
import type { Robot, RobotCombat, RobotSystem } from './robots';

/**
 * COMBAT (Phase 5): weapons, gadgets, damage, death, respawn and loot bags.
 *
 * Everything here runs on the server only. Clients send "I'm holding the
 * fire button" (a bit in their input) or "use gadget 1"; the server decides
 * whether a shot is allowed (cooldown, heat, energy), where it goes, who it
 * hits and for how much. A hacked client can't send "I hit Dovud for 500".
 *
 * Hits are checked against where players are on the SERVER right now. On a
 * LAN (1-5 ms ping) that matches what you see closely enough; lag
 * compensation (rewinding targets by your ping) is described in NETCODE.md
 * as a future improvement.
 */

const STEP = 1 / MOVEMENT.STEP_HZ;
const R = COMBAT_RULES;
/** Damage over time (puddles, vacuums) is collected and applied twice a second. */
const DOT_FLUSH_MS = 500;
/** Phase 6: how far robots hear things (metres, before each robot's hearing). */
const ROBOT_NOISE = ROBOT_AI.noise;
/** Killfeed color for robots. */
const ROBOT_COLOR = '#ff8787';
const BOSS_DOWN: Partial<Record<RobotKind, string>> = {
  mech: 'You took down the Mall Cop Mech! Its Prototype parts are on the floor.',
  janitor: 'You took down the Janitor Unit! It dropped a keycard. What does it open?',
};
/** The Janitor again, after someone already used the keycard: no card this time. */
const JANITOR_DOWN_AGAIN = 'You took down the Janitor Unit again! Its parts are on the floor.';
/** Ctrl+Z keeps this much position history. */
const HISTORY_MS = (R.rewindSeconds + 1) * 1000;

/** Everything combat needs to know about one player. Lives on GamePlayer. */
export interface PlayerCombat {
  equipment: Equipment;
  /** Weapon slot in your hand: 0 = Weapon 1, 1 = Weapon 2. */
  weapon: 0 | 1;
  /** Heat per weapon ITEM (by uid), so unequipping and re-equipping can't cool it. */
  readonly heat: Map<string, WeaponHeat>;
  /** Gadget cooldowns per item uid, for the same reason. -1 = used up this life. */
  readonly gadgetReadyAt: Map<string, number>;
  /** Seconds of simulated input: attack cooldowns count in input time, like movement. */
  simTime: number;
  nextAttackAt: number;
  prevButtons: number;
  /** Charge weapons: sim time and server ms when charging started. */
  chargeSim: number | null;
  chargeStartedAt: number | null;
  dead: { until: number; killer: string; weapon: string } | null;
  protectedUntil: number;
  /** Who hurt you last, for kill credit (burns and falls count for them for 10 s). */
  lastHit: { by: string; weapon: string; tier: number; at: number } | null;
  /** For the Ctrl+Z jackpot: where you were in the last few seconds. */
  history: { t: number; x: number; y: number; z: number; hp: number }[];
  /** Planned Obsolescence: when you got each decaying item. */
  readonly heldSince: Map<string, number>;
  /** Extended Warranty: the first hit of each life does nothing. */
  firstHitUsed: boolean;
  nextJingleAt: number;
  nextArmAt: number;
  portalCooldownUntil: number;
  scan: { radius: number; until: number } | null;
  light: number;
  solar: number;
  armor: number;
}

export function createPlayerCombat(now: number): PlayerCombat {
  return {
    equipment: {},
    weapon: 0,
    heat: new Map(),
    gadgetReadyAt: new Map(),
    simTime: 0,
    nextAttackAt: 0,
    prevButtons: 0,
    chargeSim: null,
    chargeStartedAt: null,
    dead: null,
    protectedUntil: now + R.spawnProtectionSeconds * 1000,
    lastHit: null,
    history: [],
    heldSince: new Map(),
    firstHitUsed: false,
    nextJingleAt: now + R.jingleEverySeconds * 1000,
    nextArmAt: 0,
    portalCooldownUntil: 0,
    scan: null,
    light: 0.5,
    solar: 0,
    armor: 0,
  };
}

/** What Combat needs from the Game (implemented by Game). */
export interface CombatHost {
  readonly layout: MallLayout;
  readonly world: CollisionWorld;
  readonly loot: LootSystem;
  readonly now: number;
  /** Phase 8: the Janitor only drops its keycard while the Server Room is locked. */
  readonly serverRoomOpen: boolean;
  random(): number;
  allPlayers(): Iterable<GamePlayer>;
  getPlayer(id: string): GamePlayer | undefined;
  nameOf(id: string): string;
  colorOf(id: string): string;
  newUid(): string;
  markInventory(id: string): void;
  cancelFusion(id: string, reason: string): void;
  dropAtFeet(player: GamePlayer, item: ItemInstance): void;
  pickSpawn(excludeId: string, avoid: readonly { x: number; y: number; z: number }[]): SpawnPoint;
  /** Phase 6: the robots (targets for your weapons). */
  readonly robots: RobotSystem;
  /** Phase 6: something loud happened here (robots come to look). */
  noise(x: number, y: number, z: number, radius: number): void;
  /** Phase 8: someone was knocked out (killer null = robot, mall or gravity). */
  playerDied(victimId: string, killerId: string | null): void;
  /** Phase 8: someone is back after a knock-out. */
  playerRespawned(player: GamePlayer): void;
}

interface Projectile {
  id: number;
  owner: string;
  spec: ProjectileSpec;
  color: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  expires: number;
  /** What happens when it lands. */
  payload:
    | { kind: 'weapon'; hit: HitSource; damage: number; radius: number }
    | { kind: 'grenade'; behavior: GadgetBehavior; item: ItemInstance }
    | { kind: 'lob'; hit: HitSource; damage: number; heal: number };
}

interface Zone {
  id: number;
  owner: string;
  kind: 'leak' | 'smoke' | 'soap';
  x: number;
  y: number;
  z: number;
  r0: number;
  r: number;
  grow: number;
  born: number;
  until: number;
  dps: number;
  slow: number;
  hit: HitSource;
}

interface Deployable {
  id: number;
  owner: string;
  kind: 'decoy' | 'turret' | 'vacuum' | 'portal';
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  until: number;
  damage: number;
  rate: number;
  range: number;
  nextShotAt: number;
  stunnedUntil: number;
  move?: MoveState;
  speed?: number;
  hit: HitSource;
}

/** Who/what is dealing damage, for kill credit, the killfeed and affix effects. */
interface HitSource {
  attackerId: string | null;
  weaponName: string;
  defId: string;
  tier: number;
  effects: readonly string[];
  onHit?: OnHit;
  /** Phase 6: set when a robot did it ("Security Drone"). */
  robot?: string;
}

type Target =
  | { kind: 'player'; player: GamePlayer }
  | { kind: 'deployable'; dep: Deployable }
  | { kind: 'robot'; robot: Robot };

/** A key per target, to skip the one a chain hit came from. */
function targetKey(t: Target): string {
  return t.kind === 'player' ? t.player.id : t.kind === 'robot' ? `r${t.robot.id}` : `d${t.dep.id}`;
}

interface DelayedHit {
  at: number;
  run: () => void;
}

/** Draining this after a tick gives the Room everything to send. */
export interface CombatEvents {
  fx: FxEvent[];
  feedback: Map<string, FeedbackPayload>;
  killfeed: KillfeedPayload[];
  deaths: { playerId: string; payload: DeathPayload }[];
  gearChanged: string[];
  notices: { playerId: string; message: string }[];
}

export class Combat implements RobotCombat {
  private readonly host: CombatHost;
  private projectiles: Projectile[] = [];
  private zones: Zone[] = [];
  private deployables: Deployable[] = [];
  private delayed: DelayedHit[] = [];
  private nextEntityId = 1;
  private fx: FxEvent[] = [];
  private feedback = new Map<string, FeedbackPayload>();
  private killfeed: KillfeedPayload[] = [];
  private deaths: { playerId: string; payload: DeathPayload }[] = [];
  private readonly gearChanged = new Set<string>();
  private notices: { playerId: string; message: string }[] = [];
  /** Damage over time, collected per (source, target) and applied twice a second. */
  private readonly dots = new Map<
    string,
    { target: Target; amount: number; hit: HitSource; from: [number, number] | null }
  >();
  private nextDotFlush = 0;
  private readonly rng = { next: () => this.host.random() };

  constructor(host: CombatHost) {
    this.host = host;
  }

  // ------------------------------------------------------------ gear ---

  /** Puts a fused item from the backpack into a slot. What was there goes back to the backpack. */
  equip(p: GamePlayer, uid: string, slot: EquipSlot): ItemResult {
    if (p.combat.dead) return { ok: false, reason: 'You are knocked out.', quiet: true };
    const item = findItem(p.inventory, uid);
    if (!item) return { ok: false, reason: "You don't have that.", quiet: true };
    if (p.fusion?.uids.includes(uid)) return { ok: false, reason: 'That is on the workbench.' };
    const error = equipError(item, slot);
    if (error) return { ok: false, reason: error };
    removeItem(p.inventory, uid, 1, () => this.host.newUid());
    const old = p.combat.equipment[slot];
    p.combat.equipment[slot] = item;
    if (old && !addItem(p.inventory, old)) this.host.dropAtFeet(p, old);
    this.afterGearChange(p);
    return { ok: true };
  }

  /** Takes a slot's item back into the backpack (refused if the backpack is full). */
  unequip(p: GamePlayer, slot: EquipSlot): ItemResult {
    const item = p.combat.equipment[slot];
    if (!item) return { ok: false, reason: 'That slot is empty.', quiet: true };
    if (!addItem(p.inventory, item)) {
      return { ok: false, reason: 'Your backpack is too full to take it off.' };
    }
    delete p.combat.equipment[slot];
    this.afterGearChange(p);
    return { ok: true };
  }

  selectWeapon(p: GamePlayer, slot: 0 | 1): void {
    if (p.combat.weapon === slot) return;
    p.combat.weapon = slot;
    p.combat.chargeSim = null;
    p.combat.chargeStartedAt = null;
  }

  /** R: vent the heat of the weapon in your hand. */
  vent(p: GamePlayer): ItemResult {
    const item = this.activeWeaponItem(p);
    if (!item) return { ok: false, reason: "Fists don't overheat.", quiet: true };
    return startVent(this.playerHeat(p, item), this.host.now)
      ? { ok: true }
      : { ok: false, reason: 'Nothing to vent.', quiet: true };
  }

  private afterGearChange(p: GamePlayer): void {
    this.host.markInventory(p.id);
    this.gearChanged.add(p.id);
    this.applyGearStats(p);
  }

  /** What everyone sees you wearing. */
  gearView(p: GamePlayer): GearView {
    const view: GearView = {};
    for (const slot of EQUIP_SLOTS) {
      const item = p.combat.equipment[slot];
      if (!item) continue;
      view[slot] = {
        defId: item.defId,
        tier: item.tier,
        ...(hasEffect(item, 'rgb_glow') ? { rgb: true } : {}),
      };
    }
    return view;
  }

  // ------------------------------------------------------ every tick ---

  /**
   * Before a player's inputs are simulated this tick: gear and buffs decide
   * speed, lift, max energy and carry weight. These travel in the movement
   * state, so the browser predicts with the same numbers.
   */
  beforeInputs(p: GamePlayer, useSlow: number): void {
    this.applyGearStats(p, useSlow);
  }

  private applyGearStats(p: GamePlayer, useSlow?: number): void {
    const c = p.combat;
    const totals = gearTotals(c.equipment, (item) => this.wear(p, item));
    c.armor = totals.armor;
    p.inventory.bonusKg = totals.carry;
    p.status.maxEnergyBonus = totals.capacity;
    p.status.energy = Math.min(p.status.energy, maxEnergyOf(p.status));
    if (useSlow !== undefined) {
      p.state.speedMul = Math.max(
        0.1,
        speedMultiplier(p.status, useSlow) * (1 + totals.speed / 100),
      );
    }
    const canHover =
      totals.thrust > 0 &&
      !isEmpd(p.status) &&
      !c.dead &&
      (totals.hoverEnergy <= 0 || p.status.energy > 0.5);
    p.state.thrust = canHover ? totals.thrust : 0;
  }

  /** After each simulated input step: hover energy, attacks. */
  onStep(p: GamePlayer, input: InputCommand): void {
    const c = p.combat;
    c.simTime += STEP;
    if (c.dead) return;
    if (p.state.hovering) {
      const totals = gearTotals(c.equipment);
      if (totals.hoverEnergy > 0) {
        p.status.energy = Math.max(0, p.status.energy - totals.hoverEnergy * STEP);
        if (p.status.energy <= 0) p.state.thrust = 0;
      }
    }
    const fire = (input.buttons & BUTTON.FIRE) !== 0;
    const wasFiring = (c.prevButtons & BUTTON.FIRE) !== 0;
    const aiming = (input.buttons & BUTTON.AIM) !== 0;
    c.prevButtons = input.buttons;
    if (p.fusion || p.status.using || p.hold) {
      // Busy hands: no attacks while fusing, eating or opening a box.
      c.chargeSim = null;
      c.chargeStartedAt = null;
      return;
    }
    const item = this.activeWeaponItem(p);
    const weapon = weaponProfile(item);
    if (weapon.mode === 'charge') {
      if (fire && !wasFiring && c.simTime >= c.nextAttackAt) {
        c.chargeSim = c.simTime;
        c.chargeStartedAt = this.host.now;
      } else if (!fire && wasFiring && c.chargeSim !== null) {
        const seconds = c.simTime - c.chargeSim;
        const charge = Math.min(
          1,
          Math.max(weapon.minCharge ?? 0.3, seconds / (weapon.chargeSeconds ?? 1)),
        );
        c.chargeSim = null;
        c.chargeStartedAt = null;
        this.attack(p, item, weapon, aiming, charge);
      }
      return;
    }
    if (fire && c.simTime >= c.nextAttackAt) this.attack(p, item, weapon, aiming, 1);
  }

  /** After a player's inputs this tick: heat, light, solar, regen, passive effects. */
  afterInputs(p: GamePlayer, dt: number): void {
    const c = p.combat;
    const now = this.host.now;
    const s = p.state;
    if (p.status.clearHeat) {
      for (const h of c.heat.values()) Object.assign(h, createHeat());
      p.status.clearHeat = false;
    }
    for (const h of c.heat.values()) stepHeat(h, dt, now);
    if (c.dead) return;

    c.light = lightLevel(this.host.layout, s.x, s.y + 1, s.z);
    let solar = 0;
    const solarRate = solarCooldownRate(c.light);
    for (const slot of EQUIP_SLOTS) {
      const item = c.equipment[slot];
      if (!item || !isSolarItem(item)) continue;
      solar++;
      // Solar gadgets recharge faster in the light, slower in the dark.
      const ready = c.gadgetReadyAt.get(item.uid);
      if (ready !== undefined && ready > now) {
        c.gadgetReadyAt.set(item.uid, ready - (solarRate - 1) * dt * 1000);
      }
    }
    c.solar = solar;
    if (solar > 0) {
      p.status.energy = Math.min(
        maxEnergyOf(p.status),
        p.status.energy + solarEnergyRegen(solar, c.light) * dt,
      );
    }

    const equipped = EQUIP_SLOTS.map((slot) => c.equipment[slot]).filter(
      (i): i is ItemInstance => i !== undefined,
    );
    // of the Chaikhana: 1 HP per second while standing still.
    if (
      equipped.some((i) => hasEffect(i, 'rest_heal')) &&
      s.grounded &&
      Math.hypot(s.vx, s.vz) < R.restMaxSpeed
    ) {
      p.status.hp = Math.min(maxHpOf(p.status), p.status.hp + R.restHealPerSecond * dt);
    }
    // Ad-Supported: a loud jingle every 30 s, heard by everyone near you.
    if (equipped.some((i) => hasEffect(i, 'jingle')) && now >= c.nextJingleAt) {
      c.nextJingleAt = now + R.jingleEverySeconds * 1000;
      this.fx.push({ k: 'jingle', p: v3(s.x, s.y + 1.5, s.z) });
    }
    // Spare Arm (back): punches the nearest enemy by itself.
    const back = c.equipment.back;
    if (back && backBehavior(back.defId)?.autoAttack && now >= c.nextArmAt) {
      const profile = weaponProfile(back);
      const reach = backBehavior(back.defId)?.reach ?? 2.2;
      const target = this.nearestTarget(p, s.x, s.y, s.z, reach, true);
      if (target) {
        c.nextArmAt = now + attackInterval(profile.rate, 0) * 1000;
        this.fx.push({ k: 'swing', id: p.id, w: back.defId });
        this.dealHit(target, this.outgoing(p, back, profile.damage), this.sourceOf(p, back), [
          s.x,
          s.z,
        ]);
      }
    }
    // Planned Obsolescence: remember when you got each decaying item.
    const owned = new Set<string>();
    for (const item of [...equipped, ...p.inventory.items]) {
      if (!hasEffect(item, 'decay')) continue;
      owned.add(item.uid);
      if (!c.heldSince.has(item.uid)) c.heldSince.set(item.uid, now);
    }
    for (const uid of c.heldSince.keys()) if (!owned.has(uid)) c.heldSince.delete(uid);

    // Position history for Ctrl+Z.
    c.history.push({ t: now, x: s.x, y: s.y, z: s.z, hp: p.status.hp });
    while (c.history.length > 0 && c.history[0]!.t < now - HISTORY_MS) c.history.shift();
    if (c.scan && c.scan.until <= now) c.scan = null;
  }

  /** Once per tick, after every player moved: projectiles, areas, gadgets, deaths, respawns. */
  tick(dt: number): void {
    const now = this.host.now;
    this.delayed = this.delayed.filter((d) => {
      if (d.at > now) return true;
      d.run();
      return false;
    });
    this.stepProjectiles(dt);
    this.stepZones(dt);
    this.stepDeployables(dt);
    if (now >= this.nextDotFlush) {
      this.nextDotFlush = now + DOT_FLUSH_MS;
      this.flushDots();
    }
    for (const p of this.host.allPlayers()) {
      const c = p.combat;
      if (c.dead) {
        if (now >= c.dead.until) this.respawn(p);
        continue;
      }
      if (p.status.hp <= 0) this.lethal(p, null);
    }
  }

  // --------------------------------------------------------- attacks ---

  private activeWeaponItem(p: GamePlayer): ItemInstance | undefined {
    const eq = p.combat.equipment;
    const wanted = p.combat.weapon === 0 ? eq.weapon1 : eq.weapon2;
    return wanted ?? eq.weapon1 ?? eq.weapon2;
  }

  private playerHeat(p: GamePlayer, item: ItemInstance): WeaponHeat {
    let h = p.combat.heat.get(item.uid);
    if (!h) {
      h = createHeat();
      p.combat.heat.set(item.uid, h);
    }
    return h;
  }

  /** One attack with the weapon in your hand. Every check happens here, on the server. */
  private attack(
    p: GamePlayer,
    item: ItemInstance | undefined,
    weapon: WeaponProfile,
    aiming: boolean,
    charge: number,
  ): void {
    const c = p.combat;
    const now = this.host.now;
    const heat = item ? this.playerHeat(p, item) : undefined;
    if (heat && !canFireHeat(heat, now)) return;
    if (weapon.energy > 0) {
      if (isEmpd(p.status)) return;
      if (p.status.energy < weapon.energy) return;
    }
    c.nextAttackAt = c.simTime + attackInterval(weapon.rate, buffTotal(p.status, 'cooldown'));
    // Attacking ends your spawn protection (spec 12).
    c.protectedUntil = Math.min(c.protectedUntil, now);
    // Bricked: sometimes it just refuses.
    if (weapon.effects.includes('refuses') && this.host.random() < R.refuseChance) {
      this.fx.push({ k: 'fizzle', id: p.id });
      return;
    }
    if (weapon.energy > 0) p.status.energy -= weapon.energy;
    if (heat) {
      const resist = gearTotals(c.equipment).heatResist;
      if (addHeat(heat, weapon.heat, resist, now)) this.fx.push({ k: 'overheat', id: p.id });
    }
    const s = p.state;
    const eye = v3(s.x, s.y + eyeHeight(s), s.z);
    if (weapon.effects.includes('confetti') && this.host.random() < R.confettiChance) {
      this.fx.push({ k: 'confetti', p: eye });
    }
    const damage = this.outgoing(p, item, weapon.damage) * charge;
    const source = this.sourceOf(p, item);
    // Phase 6: shots are loud, robots come to look (punches less so).
    this.host.noise(s.x, s.y, s.z, weapon.mode === 'melee' ? ROBOT_NOISE.melee : ROBOT_NOISE.shot);
    const dir = aimDirection(s.yaw, s.pitch);
    const spread = (weapon.spread ?? 0) * (aiming ? R.aimSpreadMultiplier : 1);
    switch (weapon.mode) {
      case 'melee':
        this.melee(p, weapon, damage, source);
        break;
      case 'hitscan':
      case 'charge': {
        const beams = weapon.beams ?? 1;
        if (beams > 1) {
          // Twin beams start from both shoulders and cross where you aim.
          const aimDist = raycastBoxes(
            this.host.world,
            eye[0],
            eye[1],
            eye[2],
            dir[0],
            dir[1],
            dir[2],
            weapon.range,
          );
          const aimPoint = v3(
            eye[0] + dir[0] * aimDist,
            eye[1] + dir[1] * aimDist,
            eye[2] + dir[2] * aimDist,
          );
          const right = [Math.cos(s.yaw), 0, -Math.sin(s.yaw)];
          for (const side of [-0.3, 0.3]) {
            const o = v3(eye[0] + right[0]! * side, eye[1] - 0.15, eye[2] + right[2]! * side);
            const d = normalize(aimPoint[0] - o[0], aimPoint[1] - o[1], aimPoint[2] - o[2]);
            this.hitscan(
              p,
              o,
              spreadDirection(d, spread, this.rng),
              weapon,
              damage / beams,
              source,
            );
          }
        } else {
          this.hitscan(p, eye, spreadDirection(dir, spread, this.rng), weapon, damage, source);
        }
        break;
      }
      case 'pellets': {
        const pellets = Math.max(1, weapon.pellets ?? 6);
        for (let i = 0; i < pellets; i++) {
          this.hitscan(
            p,
            eye,
            spreadDirection(dir, spread, this.rng),
            weapon,
            damage / pellets,
            source,
            i > 0,
          );
        }
        break;
      }
      case 'projectile':
        if (weapon.projectile) {
          this.launch(
            p,
            eye,
            spreadDirection(dir, spread, this.rng),
            weapon.projectile,
            weapon.color,
            {
              kind: 'weapon',
              hit: source,
              damage,
              radius: weapon.projectile.explode ? Math.max(1.5, weapon.radius) : 0,
            },
          );
        }
        break;
    }
    // Quantum-Entangled: sometimes you slip 1 m to the side.
    if (weapon.effects.includes('random_blink') && this.host.random() < R.blinkChance) {
      const side = this.host.random() < 0.5 ? -1 : 1;
      const tx = s.x + Math.cos(s.yaw) * R.blinkDistance * side;
      const tz = s.z - Math.sin(s.yaw) * R.blinkDistance * side;
      if (this.spaceFree(tx, s.y, tz)) {
        const from = v3(s.x, s.y + 1, s.z);
        s.x = tx;
        s.z = tz;
        this.fx.push({ k: 'blink', id: p.id, a: from, b: v3(tx, s.y + 1, tz) });
      }
    }
  }

  /** Damage before the target's armor: Shashlik buff, Night Shift in the dark, wear. */
  private outgoing(p: GamePlayer, item: ItemInstance | undefined, base: number): number {
    const effects = affixEffects(item);
    return outgoingDamage(base, {
      damageBuff: buffTotal(p.status, 'damage'),
      nightShift: effects.includes('dark_bonus'),
      dark: p.combat.light < R.darkThreshold,
      wear: item ? this.wear(p, item) : 1,
    });
  }

  private wear(p: GamePlayer, item: ItemInstance): number {
    const since = p.combat.heldSince.get(item.uid);
    if (since === undefined || !hasEffect(item, 'decay')) return 1;
    return wearMultiplier((this.host.now - since) / 60_000);
  }

  private sourceOf(p: GamePlayer, item: ItemInstance | undefined): HitSource {
    const weapon = weaponProfile(item);
    return {
      attackerId: p.id,
      weaponName: item?.fused?.name ?? 'Fists',
      defId: item?.defId ?? FISTS_ID,
      tier: item?.tier ?? 1,
      effects: weapon.effects,
      ...(weapon.onHit ? { onHit: weapon.onHit } : {}),
    };
  }

  /** A straight shot: the first thing on the line (or everything, for piercing rails). */
  private hitscan(
    p: GamePlayer,
    origin: Vec3,
    dir: Vec3,
    weapon: WeaponProfile,
    damage: number,
    source: HitSource,
    quietFx = false,
  ): void {
    const wall = raycastBoxes(
      this.host.world,
      origin[0],
      origin[1],
      origin[2],
      dir[0],
      dir[1],
      dir[2],
      weapon.range,
    );
    const hits: { t: number; target: Target }[] = [];
    for (const target of this.targets(p.id)) {
      const t = rayHitsPlayer(origin[0], origin[1], origin[2], dir, this.boxOf(target), wall);
      if (t !== null) hits.push({ t, target });
    }
    hits.sort((a, b) => a.t - b.t);
    const struck = weapon.pierce ? hits : hits.slice(0, 1);
    const end = struck.length > 0 && !weapon.pierce ? struck[0]!.t : wall;
    if (!quietFx || struck.length > 0) {
      this.fx.push({
        k: 'shot',
        id: p.id,
        w: weapon.defId,
        c: weapon.color,
        a: v3(origin[0] + dir[0] * 0.6, origin[1] + dir[1] * 0.6 - 0.15, origin[2] + dir[2] * 0.6),
        b: v3(origin[0] + dir[0] * end, origin[1] + dir[1] * end, origin[2] + dir[2] * end),
        hit: struck.length > 0,
      });
    }
    for (const { target } of struck) {
      this.dealHit(target, damage, source, [p.state.x, p.state.z]);
    }
  }

  private melee(p: GamePlayer, weapon: WeaponProfile, damage: number, source: HitSource): void {
    const s = p.state;
    this.fx.push({ k: 'swing', id: p.id, w: weapon.defId });
    const eyeY = s.y + eyeHeight(s);
    const candidates: { d: number; target: Target }[] = [];
    for (const target of this.targets(p.id)) {
      const pos = this.positionOf(target);
      if (!inMeleeArc(s.x, s.y, s.z, s.yaw, pos.x, pos.y, pos.z, weapon.range)) continue;
      // No hitting through walls: the line from your eyes to their chest must be clear.
      const cy = pos.y + 0.9;
      const dx = pos.x - s.x;
      const dy = cy - eyeY;
      const dz = pos.z - s.z;
      const d = Math.hypot(dx, dy, dz);
      if (d > 0.3 && raycastBoxes(this.host.world, s.x, eyeY, s.z, dx, dy, dz, d) < d - 0.05)
        continue;
      candidates.push({ d, target });
    }
    candidates.sort((a, b) => a.d - b.d);
    for (const { target } of candidates.slice(0, R.meleeMaxTargets)) {
      this.dealHit(target, damage, source, [s.x, s.z]);
    }
  }

  // ------------------------------------------------------- damage ---

  /** Every way to get hurt by someone goes through here (or dotOn for areas). */
  private dealHit(
    target: Target,
    damage: number,
    source: HitSource,
    from: [number, number] | null,
  ): void {
    // of Lag: the hit lands 0.2 s later.
    if (source.effects.includes('delay')) {
      const effects = source.effects.filter((e) => e !== 'delay');
      this.delayed.push({
        at: this.host.now + R.lagSeconds * 1000,
        run: () => this.dealHit(target, damage, { ...source, effects }, from),
      });
      return;
    }
    if (target.kind === 'deployable') {
      this.hurtDeployable(target.dep, damage, source);
      return;
    }
    if (target.kind === 'robot') {
      this.hurtRobot(target.robot, damage, source);
      return;
    }
    const dealt = this.damagePlayer(target.player, damage, source, from);
    if (dealt === null) return;
    const victim = target.player;
    const now = this.host.now;
    const onHit = source.onHit;
    if (onHit && !victim.combat.dead) {
      if (onHit.type === 'slow') {
        addDebuff(victim.status, source.defId, 'speed', -onHit.amount, onHit.seconds, now);
      } else if (onHit.type === 'emp') {
        addDebuff(victim.status, source.defId, 'emp', 1, onHit.seconds, now);
      } else if (onHit.type === 'burn') {
        const resist = gearTotals(victim.combat.equipment).heatResist / 100;
        addDebuff(
          victim.status,
          source.defId,
          'burn',
          onHit.dps * (1 - resist),
          onHit.seconds,
          now,
        );
        if (onHit.slow)
          addDebuff(victim.status, source.defId, 'speed', -onHit.slow, onHit.seconds, now);
      }
    }
    // of the Blue Screen: their HUD freezes for a moment.
    if (source.effects.includes('freeze_hud') && !victim.combat.dead) {
      addDebuff(victim.status, 'blue_screen_bomb', 'hudFreeze', 1, R.hudFreezeSeconds, now);
    }
    // Static-Charged: the hit jumps to one more enemy nearby, at half damage.
    if (source.effects.includes('chain_hit') && source.attackerId) {
      const vs = victim.state;
      const next = this.nearestTarget(
        this.host.getPlayer(source.attackerId),
        vs.x,
        vs.y,
        vs.z,
        R.chainRange,
        false,
        victim.id,
      );
      if (next) {
        const nextPos = this.positionOf(next);
        this.fx.push({
          k: 'shot',
          id: source.attackerId,
          w: source.defId,
          c: '#ffe14d',
          a: v3(vs.x, vs.y + 1, vs.z),
          b: v3(nextPos.x, nextPos.y + 1, nextPos.z),
          hit: true,
        });
        this.dealHit(next, damage * R.chainFactor, { ...source, effects: [] }, [vs.x, vs.z]);
      }
    }
  }

  /**
   * Applies damage to a player: spawn protection, Extended Warranty, armor,
   * Plov's resistance. Returns the damage dealt, or null if it was blocked.
   */
  private damagePlayer(
    victim: GamePlayer,
    raw: number,
    source: HitSource,
    from: [number, number] | null,
    bypassArmor = false,
  ): number | null {
    const c = victim.combat;
    const now = this.host.now;
    if (c.dead || !(raw > 0)) return null;
    if (now < c.protectedUntil) return null;
    const attacker = source.attackerId ? this.host.getPlayer(source.attackerId) : undefined;
    const s = victim.state;
    const pos = { x: s.x, y: s.y + playerHeight(s) * 0.7, z: s.z };
    const warranty = EQUIP_SLOTS.some((slot) => hasEffect(c.equipment[slot], 'first_hit_shield'));
    if (warranty && !c.firstHitUsed && source.attackerId) {
      c.firstHitUsed = true;
      this.addFeedback(attacker?.id, { target: victim.id, dmg: 0, kill: false, ...pos }, null);
      return null;
    }
    const amount = bypassArmor ? raw : damageAfterArmor(raw, c.armor);
    const dealt = applyDamage(victim.status, amount);
    if (victim.fusion) {
      this.host.cancelFusion(victim.id, 'You got hit! Fusion interrupted. Your parts are safe.');
    }
    if (source.attackerId && source.attackerId !== victim.id) {
      c.lastHit = { by: source.attackerId, weapon: source.weaponName, tier: source.tier, at: now };
    }
    const killed = victim.status.hp <= 0;
    this.addFeedback(victim.id, null, { amount: round1(dealt), from });
    if (killed) this.lethal(victim, source);
    const actuallyDead = victim.combat.dead !== null;
    if (attacker && attacker.id !== victim.id) {
      this.addFeedback(
        attacker.id,
        { target: victim.id, dmg: round1(dealt), kill: actuallyDead, ...pos },
        null,
      );
    }
    return dealt;
  }

  // ---------------------------------------------------------- robots ---

  /** A player's hit on a robot: armor, on-hit effects, the chain jump, hit marker. */
  private hurtRobot(robot: Robot, damage: number, source: HitSource): void {
    const robots = this.host.robots;
    if (robot.hp <= 0) return;
    const { dealt, killed } = robots.hurt(
      robot,
      damage,
      source.attackerId,
      source.weaponName,
      source.tier,
    );
    const m = robot.move;
    this.addFeedback(
      source.attackerId ?? undefined,
      {
        target: `robot:${robot.kind}`,
        dmg: round1(dealt),
        kill: killed,
        x: m.x,
        y: robotCenterY(robot.kind, m.y) + 0.3,
        z: m.z,
      },
      null,
    );
    if (killed) return;
    const onHit = source.onHit;
    if (onHit?.type === 'slow') robots.slowDown(robot, onHit.amount, onHit.seconds);
    else if (onHit?.type === 'emp') robots.stun(robot, onHit.seconds);
    else if (onHit?.type === 'burn') {
      robots.ignite(robot, onHit.dps, onHit.seconds, source.attackerId);
      if (onHit.slow) robots.slowDown(robot, onHit.slow, onHit.seconds);
    }
    // Static-Charged chains from robots too.
    if (source.effects.includes('chain_hit') && source.attackerId) {
      const next = this.nearestTarget(
        this.host.getPlayer(source.attackerId),
        m.x,
        m.y,
        m.z,
        R.chainRange,
        false,
        `r${robot.id}`,
      );
      if (next) {
        const nextPos = this.positionOf(next);
        this.fx.push({
          k: 'shot',
          id: source.attackerId,
          w: source.defId,
          c: '#ffe14d',
          a: v3(m.x, m.y + 0.5, m.z),
          b: v3(nextPos.x, nextPos.y + 1, nextPos.z),
          hit: true,
        });
        this.dealHit(next, damage * R.chainFactor, { ...source, effects: [] }, [m.x, m.z]);
      }
    }
  }

  /** RobotCombat: a robot hurts a player. Returns the damage dealt (null if blocked). */
  robotHitPlayer(
    robot: Robot,
    player: GamePlayer,
    damage: number,
    attack: string,
    from: [number, number],
    slow?: { amount: number; seconds: number },
  ): number | null {
    const source: HitSource = {
      attackerId: null,
      weaponName: attack.charAt(0).toUpperCase() + attack.slice(1),
      defId: `robot_${robot.kind}`,
      tier: 1,
      effects: [],
      robot: robot.def.name,
    };
    const dealt = this.damagePlayer(player, damage, source, from);
    if (dealt !== null && slow && !player.combat.dead) {
      addDebuff(
        player.status,
        `robot_${robot.kind}`,
        'speed',
        -slow.amount,
        slow.seconds,
        this.host.now,
      );
    }
    return dealt;
  }

  /** RobotCombat: clear line between two points (walls and smoke block it). */
  canSeeLine(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    return this.canSee([ax, ay, az], [bx, by, bz]);
  }

  /** RobotCombat: an effect everyone near it should see. */
  pushFx(event: FxEvent): void {
    this.fx.push(event);
  }

  /** RobotCombat (Phase 8): the Janitor's soap landed. */
  soapPuddle(robot: Robot, soap: RobotSoapDef, x: number, y: number, z: number): void {
    const now = this.host.now;
    this.zones.push({
      id: this.nextEntityId++,
      owner: `robot:${robot.id}`,
      kind: 'soap',
      x,
      y,
      z,
      r0: soap.radius,
      r: soap.radius,
      grow: 1,
      born: now,
      until: now + soap.seconds * 1000,
      dps: soap.damage,
      slow: soap.slow,
      hit: {
        attackerId: null,
        weaponName: 'Wet floor',
        defId: `robot_${robot.kind}`,
        tier: 1,
        effects: [],
        robot: robot.def.name,
      },
    });
  }

  /** RobotCombat: a robot was destroyed. The bosses make the killfeed. */
  robotDestroyed(robot: Robot, killerId: string | null, weapon: string, tier: number): void {
    if (!isBoss(robot.kind)) return;
    this.killfeed.push({
      killerId,
      killer: killerId ? this.host.nameOf(killerId) : 'The mall',
      killerColor: killerId ? this.host.colorOf(killerId) : '#adb5bd',
      victimId: `robot:${robot.id}`,
      victim: robot.def.name,
      victimColor: ROBOT_COLOR,
      weapon,
      tier,
    });
    if (killerId) {
      const again = robot.kind === 'janitor' && this.host.serverRoomOpen;
      this.notices.push({
        playerId: killerId,
        message: again ? JANITOR_DOWN_AGAIN : (BOSS_DOWN[robot.kind] ?? 'You took down a boss!'),
      });
    }
  }

  private addFeedback(
    id: string | undefined,
    hit: FeedbackPayload['hits'][number] | null,
    hurt: FeedbackPayload['hurts'][number] | null,
  ): void {
    if (!id) return;
    let fb = this.feedback.get(id);
    if (!fb) {
      fb = { hits: [], hurts: [] };
      this.feedback.set(id, fb);
    }
    if (hit) fb.hits.push({ ...hit, x: round1(hit.x), y: round1(hit.y), z: round1(hit.z) });
    if (hurt) fb.hurts.push(hurt);
  }

  /** Puddles and vacuums: damage collected and applied twice a second (less network spam). */
  private dotOn(
    target: GamePlayer | Target,
    key: string,
    amount: number,
    hit: HitSource,
    from: [number, number] | null,
  ): void {
    const t: Target = 'kind' in target ? target : { kind: 'player', player: target };
    const k = `${key}:${targetKey(t)}`;
    const entry = this.dots.get(k);
    if (entry) entry.amount += amount;
    else this.dots.set(k, { target: t, amount, hit, from });
  }

  private flushDots(): void {
    for (const dot of this.dots.values()) {
      if (!(dot.amount > 0)) continue;
      if (dot.target.kind === 'player') {
        this.damagePlayer(dot.target.player, dot.amount, dot.hit, dot.from);
      } else if (dot.target.kind === 'robot') {
        this.hurtRobot(dot.target.robot, dot.amount, dot.hit);
      }
    }
    this.dots.clear();
  }

  /**
   * HP reached 0. Self-revives first (Revive Power Bank, Golden Chocolate
   * Milk), otherwise you're knocked out until the respawn.
   */
  private lethal(p: GamePlayer, source: HitSource | null): void {
    const c = p.combat;
    if (c.dead) return;
    const now = this.host.now;
    const s = p.state;
    // Revive Power Bank: if it's charged, it saves you.
    for (const slot of ['gadget1', 'gadget2'] as const) {
      const bank = c.equipment[slot];
      if (bank?.defId !== 'revive_power_bank') continue;
      const ready = c.gadgetReadyAt.get(bank.uid) ?? 0;
      if (ready > now || ready < 0) continue;
      p.status.hp = Math.min(maxHpOf(p.status), bank.fused?.stats.heal ?? 40);
      c.gadgetReadyAt.set(bank.uid, now + gadgetCooldown(bank, 0) * 1000);
      this.fx.push({ k: 'revive', id: p.id, p: v3(s.x, s.y + 1, s.z) });
      this.notices.push({ playerId: p.id, message: 'Your Revive Power Bank saved you!' });
      return;
    }
    // Golden Chocolate Milk's self-revive charge.
    if (p.status.reviveCharges > 0) {
      p.status.reviveCharges--;
      p.status.hp = maxHpOf(p.status) * R.selfReviveHpFraction;
      c.protectedUntil = now + R.selfReviveProtectionSeconds * 1000;
      this.fx.push({ k: 'revive', id: p.id, p: v3(s.x, s.y + 1, s.z) });
      this.notices.push({ playerId: p.id, message: 'Golden Chocolate Milk revived you!' });
      return;
    }
    this.die(p, source, 'hit');
  }

  /** Fell off the mall (or into the void). */
  fell(p: GamePlayer): void {
    if (p.combat.dead) return;
    p.status.hp = 0;
    this.die(p, null, 'fell');
  }

  /** Death (spec 12): killfeed, loot bag with ~30% of your parts, respawn in 5 s. */
  private die(p: GamePlayer, source: HitSource | null, how: 'hit' | 'fell'): void {
    const c = p.combat;
    const now = this.host.now;
    const s = p.state;
    // Phase 6: a robot's own attack finished you: the robot gets the kill.
    const robotKill = source?.robot && !source.attackerId ? source : null;
    // Kill credit: whoever hit you within the last 10 s (also for burns and falls).
    const credit = robotKill
      ? null
      : source?.attackerId && source.attackerId !== p.id
        ? { by: source.attackerId, weapon: source.weaponName, tier: source.tier }
        : c.lastHit && now - c.lastHit.at <= R.killCreditSeconds * 1000
          ? c.lastHit
          : null;
    const weapon = robotKill
      ? robotKill.weaponName
      : how === 'fell'
        ? credit
          ? `knocked off with ${credit.weapon}`
          : 'fell'
        : (credit?.weapon ?? 'burned');
    const killerName = robotKill?.robot
      ? robotKill.robot
      : credit
        ? this.host.nameOf(credit.by)
        : how === 'fell'
          ? 'Gravity'
          : 'The mall';
    c.dead = { until: now + R.respawnSeconds * 1000, killer: killerName, weapon };
    p.status.hp = 0;
    p.status.using = null;
    p.status.buffs = [];
    p.status.hots = [];
    p.queue.length = 0;
    if (p.fusion) this.host.cancelFusion(p.id, 'You were knocked out. Your parts are safe.');
    c.chargeSim = null;
    c.chargeStartedAt = null;
    c.scan = null;
    s.vx = 0;
    s.vz = 0;
    // Portals close when their owner goes down.
    this.deployables = this.deployables.filter((d) => !(d.owner === p.id && d.kind === 'portal'));

    // The loot bag: ~30% of your PARTS (rounded up). Equipped gear, food and
    // other fused items stay with you.
    const uids = chooseLootDrop(p.inventory.items, this.rng);
    const bag: ItemInstance[] = [];
    for (const uid of uids) {
      const item = removeItem(p.inventory, uid, 1, () => this.host.newUid());
      if (item) bag.push(item);
    }
    if (bag.length > 0) {
      let bagY = s.y;
      const lowest = this.host.layout.minFloor * this.host.layout.floorHeight;
      if (how === 'fell' || s.y < lowest - 1) {
        // Fell into the void: the bag appears at the last safe floor spot instead.
        const last = c.history.find((h) => h.y > lowest - 0.5);
        bagY = last ? floorOf(this.host.layout, last.y) * this.host.layout.floorHeight : 0;
        this.host.loot.dropBag(
          bag,
          last?.x ?? s.x,
          bagY,
          last?.z ?? s.z,
          now,
          R.lootBagLifetimeSeconds,
        );
      } else {
        this.host.loot.dropBag(bag, s.x, bagY, s.z, now, R.lootBagLifetimeSeconds);
      }
      this.host.markInventory(p.id);
    }
    this.killfeed.push({
      killerId: credit?.by ?? null,
      killer: killerName,
      killerColor: credit ? this.host.colorOf(credit.by) : robotKill ? ROBOT_COLOR : '#adb5bd',
      victimId: p.id,
      victim: this.host.nameOf(p.id),
      victimColor: this.host.colorOf(p.id),
      weapon,
      tier: credit?.tier ?? 1,
    });
    this.host.playerDied(p.id, credit?.by ?? null);
    this.deaths.push({
      playerId: p.id,
      payload: { killer: killerName, weapon, respawnAt: c.dead.until, dropped: bag.length },
    });
  }

  /** Back in after 5 s, far from your killer and everyone else, with 3 s of protection. */
  private respawn(p: GamePlayer): void {
    const c = p.combat;
    const killer = c.lastHit ? this.host.getPlayer(c.lastHit.by) : undefined;
    const avoid = [...this.host.allPlayers()]
      .filter((o) => o.id !== p.id && !o.combat.dead)
      .map((o) => ({ x: o.state.x, y: o.state.y, z: o.state.z }));
    if (killer) avoid.push({ x: killer.state.x, y: killer.state.y, z: killer.state.z });
    const spawn = this.host.pickSpawn(p.id, avoid);
    const keep = {
      speedMul: p.state.speedMul,
      staminaRegenMul: p.state.staminaRegenMul,
      thrust: p.state.thrust,
    };
    p.state = { ...createMoveState(spawn.x, spawn.y, spawn.z, spawn.yaw), ...keep };
    p.status.hp = maxHpOf(p.status);
    c.dead = null;
    c.lastHit = null;
    c.history = [];
    c.firstHitUsed = false;
    c.protectedUntil = this.host.now + R.spawnProtectionSeconds * 1000;
    for (const [uid, ready] of c.gadgetReadyAt) if (ready < 0) c.gadgetReadyAt.delete(uid);
    // of Spaghetti Code: its stats shuffle a little every life.
    for (const item of [...Object.values(c.equipment), ...p.inventory.items]) {
      if (!item || !hasEffect(item, 'shuffle') || !item.fused) continue;
      const jittered: Record<string, number> = {};
      for (const [stat, value] of Object.entries(item.fused.baseStats)) {
        jittered[stat] = value * (1 + (this.host.random() * 2 - 1) * R.shuffleAmount);
      }
      const def = getItemDef(item.defId);
      const { stats } = applyAffixes(
        jittered,
        def?.weight ?? item.fused.weight,
        item.fused.affixes,
      );
      item.fused.stats = stats;
      this.host.markInventory(p.id);
    }
    this.host.playerRespawned(p);
  }

  // -------------------------------------------------------- gadgets ---

  /** G / T: use the gadget in slot 1 or 2. */
  useGadget(p: GamePlayer, slot: 0 | 1): ItemResult {
    const c = p.combat;
    const now = this.host.now;
    if (c.dead) return { ok: false, reason: 'You are knocked out.', quiet: true };
    const item = slot === 0 ? c.equipment.gadget1 : c.equipment.gadget2;
    if (!item) {
      return {
        ok: false,
        reason: `No gadget in slot ${slot + 1}. Equip one in your backpack (Tab).`,
      };
    }
    const behavior = gadgetBehavior(item.defId);
    if (!behavior) return { ok: false, reason: "That gadget doesn't do anything.", quiet: true };
    if (isEmpd(p.status)) return { ok: false, reason: 'EMP! Your gadgets are offline.' };
    if (p.fusion || p.status.using || p.hold) return { ok: false, reason: 'Your hands are busy.' };
    const ready = c.gadgetReadyAt.get(item.uid) ?? 0;
    if (ready < 0) return { ok: false, reason: 'Already used this life.' };
    if (ready > now) {
      return {
        ok: false,
        reason: `Recharging: ${Math.ceil((ready - now) / 1000)} s.`,
        quiet: true,
      };
    }
    const result = this.runGadget(p, item, behavior);
    if (!result.ok) return result;
    c.protectedUntil = Math.min(c.protectedUntil, now);
    const cooldown = gadgetCooldown(item, buffTotal(p.status, 'cooldown'));
    c.gadgetReadyAt.set(item.uid, behavior.action === 'rewind' ? -1 : now + cooldown * 1000);
    const s = p.state;
    this.fx.push({ k: 'gadget', id: p.id, g: item.defId, p: v3(s.x, s.y + 1.2, s.z) });
    return { ok: true };
  }

  private runGadget(p: GamePlayer, item: ItemInstance, b: GadgetBehavior): ItemResult {
    const s = p.state;
    const stats = item.fused?.stats ?? {};
    const now = this.host.now;
    const eye = v3(s.x, s.y + eyeHeight(s), s.z);
    const dir = aimDirection(s.yaw, s.pitch);
    const source = this.sourceOf(p, item);
    switch (b.action) {
      case 'throw':
        if (!b.projectile) return { ok: false, reason: 'Broken gadget.', quiet: true };
        // Thrown a little upward so it arcs nicely.
        this.launch(p, eye, normalize(dir[0], dir[1] + 0.25, dir[2]), b.projectile, b.color, {
          kind: 'grenade',
          behavior: b,
          item,
        });
        return { ok: true };
      case 'lob':
        if (!b.projectile) return { ok: false, reason: 'Broken gadget.', quiet: true };
        this.launch(p, eye, normalize(dir[0], dir[1] + 0.1, dir[2]), b.projectile, b.color, {
          kind: 'lob',
          hit: source,
          damage: this.outgoing(p, item, stats.damage ?? 15),
          heal: stats.heal ?? 10,
        });
        return { ok: true };
      case 'scan':
        p.combat.scan = { radius: stats.radius ?? 30, until: now + (stats.duration ?? 6) * 1000 };
        return { ok: true };
      case 'heal': {
        const amount = stats.heal ?? 40;
        const seconds = b.healSeconds ?? 2;
        p.status.hots.push({ source: item.defId, perSecond: amount / seconds, remaining: amount });
        return { ok: true };
      }
      case 'speed':
        p.status.buffs = p.status.buffs.filter((x) => x.source !== item.defId);
        p.status.buffs.push({
          source: item.defId,
          stat: 'speed',
          amount: (stats.speed ?? 20) / 100,
          endsAt: now + (stats.duration ?? 6) * 1000,
          negative: false,
        });
        return { ok: true };
      case 'blink':
        return this.blink(p, stats.range ?? 20);
      case 'rewind': {
        const sample =
          p.combat.history.find((h) => h.t >= now - R.rewindSeconds * 1000) ?? p.combat.history[0];
        if (!sample) return { ok: false, reason: 'Nothing to rewind yet.' };
        const from = v3(s.x, s.y + 1, s.z);
        Object.assign(s, { x: sample.x, y: sample.y, z: sample.z, vx: 0, vy: 0, vz: 0 });
        p.status.hp = Math.min(maxHpOf(p.status), Math.max(p.status.hp, sample.hp));
        this.fx.push({ k: 'blink', id: p.id, a: from, b: v3(s.x, s.y + 1, s.z) });
        return { ok: true };
      }
      case 'decoy':
      case 'turret': {
        const spot = this.placeInFront(p, 1.3);
        this.addDeployable(p, {
          kind: b.action,
          ...spot,
          yaw: s.yaw,
          hp: b.hp ?? 1,
          until: now + (stats.duration ?? 10) * 1000,
          damage: stats.damage ?? 0,
          rate: stats.rate ?? 1,
          range: b.range ?? 20,
          hit: source,
        });
        return { ok: true };
      }
      case 'vacuum': {
        const count = b.count ?? 1;
        for (let i = 0; i < count; i++) {
          const spot = this.placeInFront(p, 1 + i * 0.4);
          const move = createMoveState(spot.x + (i - (count - 1) / 2) * 0.6, spot.y, spot.z, s.yaw);
          move.speedMul = (b.speed ?? 4.5) / MOVEMENT.WALK_SPEED;
          this.addDeployable(p, {
            kind: 'vacuum',
            x: move.x,
            y: move.y,
            z: move.z,
            yaw: s.yaw,
            hp: b.hp ?? 30,
            until: now + (stats.duration ?? 20) * 1000,
            damage: stats.damage ?? 4,
            rate: 1,
            range: b.range ?? 20,
            move,
            hit: source,
          });
        }
        return { ok: true };
      }
      case 'portal': {
        const mine = this.deployables.filter((d) => d.owner === p.id && d.kind === 'portal');
        if (mine.length >= 2) {
          const oldest = mine[0]!;
          this.deployables = this.deployables.filter((d) => d !== oldest);
        }
        const spot = this.placeInFront(p, 1.5);
        this.addDeployable(p, {
          kind: 'portal',
          ...spot,
          yaw: s.yaw,
          hp: 1,
          until: Infinity,
          damage: 0,
          rate: 0,
          range: stats.range ?? 50,
          hit: source,
        });
        return { ok: true };
      }
    }
  }

  /** Router Teleporter: jump forward up to `range` m, stopping in front of walls. */
  private blink(p: GamePlayer, range: number): ItemResult {
    const s = p.state;
    const fx = -Math.sin(s.yaw);
    const fz = -Math.cos(s.yaw);
    let distance = range;
    for (const h of [0.3, 1, 1.6]) {
      distance = Math.min(
        distance,
        raycastBoxes(this.host.world, s.x, s.y + h, s.z, fx, 0, fz, range) - 0.6,
      );
    }
    if (distance < 1) return { ok: false, reason: 'A wall is in the way.' };
    const from = v3(s.x, s.y + 1, s.z);
    s.x += fx * distance;
    s.z += fz * distance;
    s.vx = 0;
    s.vz = 0;
    this.fx.push({ k: 'blink', id: p.id, a: from, b: v3(s.x, s.y + 1, s.z) });
    return { ok: true };
  }

  /** A spot on the floor in front of you (not inside a wall). */
  private placeInFront(p: GamePlayer, want: number): { x: number; y: number; z: number } {
    const s = p.state;
    const fx = -Math.sin(s.yaw);
    const fz = -Math.cos(s.yaw);
    const free = raycastBoxes(this.host.world, s.x, s.y + 0.5, s.z, fx, 0, fz, want + 0.5);
    const d = Math.max(0, Math.min(want, free - 0.5));
    const x = s.x + fx * d;
    const z = s.z + fz * d;
    const down = raycastBoxes(this.host.world, x, s.y + 1, z, 0, -1, 0, 30);
    return { x, y: down < 30 ? s.y + 1 - down : s.y, z };
  }

  private addDeployable(
    p: GamePlayer,
    d: Omit<Deployable, 'id' | 'owner' | 'maxHp' | 'nextShotAt' | 'stunnedUntil'>,
  ): void {
    const mine = this.deployables.filter((x) => x.owner === p.id && x.kind !== 'portal');
    if (d.kind !== 'portal' && mine.length >= R.maxDeployablesPerPlayer) {
      const oldest = mine[0]!;
      this.deployables = this.deployables.filter((x) => x !== oldest);
    }
    this.deployables.push({
      ...d,
      id: this.nextEntityId++,
      owner: p.id,
      maxHp: d.hp,
      nextShotAt: this.host.now + 500,
      stunnedUntil: 0,
    });
  }

  // --------------------------------------------------- projectiles ---

  private launch(
    p: GamePlayer,
    from: Vec3,
    dir: Vec3,
    spec: ProjectileSpec,
    color: string,
    payload: Projectile['payload'],
  ): void {
    if (this.projectiles.length >= R.maxProjectiles) this.projectiles.shift();
    this.projectiles.push({
      id: this.nextEntityId++,
      owner: p.id,
      spec,
      color,
      x: from[0] + dir[0] * 0.5,
      y: from[1] + dir[1] * 0.5 - 0.1,
      z: from[2] + dir[2] * 0.5,
      vx: dir[0] * spec.speed + p.state.vx * 0.3,
      vy: dir[1] * spec.speed,
      vz: dir[2] * spec.speed + p.state.vz * 0.3,
      expires: this.host.now + spec.lifetime * 1000,
      payload,
    });
  }

  private stepProjectiles(dt: number): void {
    const now = this.host.now;
    const keep: Projectile[] = [];
    for (const pr of this.projectiles) {
      // Drones turn toward the nearest enemy (or decoy!) in front of them.
      if (pr.spec.homing) {
        const owner = this.host.getPlayer(pr.owner);
        const target = this.nearestTarget(owner, pr.x, pr.y - 1, pr.z, 25, true);
        if (target) {
          const pos = this.positionOf(target);
          const speed = Math.hypot(pr.vx, pr.vy, pr.vz);
          const want = normalize(pos.x - pr.x, pos.y + 1 - pr.y, pos.z - pr.z);
          const turn = Math.min(1, pr.spec.homing * dt);
          const d = normalize(
            pr.vx / speed + (want[0] - pr.vx / speed) * turn,
            pr.vy / speed + (want[1] - pr.vy / speed) * turn,
            pr.vz / speed + (want[2] - pr.vz / speed) * turn,
          );
          pr.vx = d[0] * speed;
          pr.vy = d[1] * speed;
          pr.vz = d[2] * speed;
        }
      }
      pr.vy -= pr.spec.gravity * dt;
      const len = Math.hypot(pr.vx, pr.vy, pr.vz) * dt;
      const dir = normalize(pr.vx, pr.vy, pr.vz);
      const wall = raycastBoxes(this.host.world, pr.x, pr.y, pr.z, dir[0], dir[1], dir[2], len);
      let hitTarget: Target | null = null;
      let hitT = wall;
      for (const target of this.targets(pr.owner)) {
        const t = rayHitsPlayer(pr.x, pr.y, pr.z, dir, this.boxOf(target), hitT);
        if (t !== null && t < hitT) {
          hitT = t;
          hitTarget = target;
        }
      }
      const hitWall = hitTarget === null && wall < len;
      const travel = hitTarget || hitWall ? Math.max(0, hitT - 0.05) : len;
      pr.x += dir[0] * travel;
      pr.y += dir[1] * travel;
      pr.z += dir[2] * travel;
      if (hitTarget || hitWall) {
        this.impact(pr, hitTarget);
        continue;
      }
      if (now >= pr.expires || pr.y < -40) {
        // Grenades go off when their fuse runs out; bullets just vanish.
        if (pr.payload.kind === 'grenade' || pr.spec.explode) this.impact(pr, null);
        continue;
      }
      keep.push(pr);
    }
    this.projectiles = keep;
  }

  private impact(pr: Projectile, target: Target | null): void {
    const pos = v3(pr.x, pr.y, pr.z);
    const payload = pr.payload;
    if (payload.kind === 'weapon') {
      if (payload.radius > 0) {
        this.fx.push({ k: 'boom', p: pos, r: payload.radius, c: pr.color });
        this.explode(pr.owner, pos, payload.radius, payload.damage, payload.hit);
      } else if (target) {
        this.dealHit(target, payload.damage, payload.hit, [
          pr.x - pr.vx * 0.05,
          pr.z - pr.vz * 0.05,
        ]);
      }
      return;
    }
    if (payload.kind === 'lob') {
      if (target) {
        this.dealHit(target, payload.damage, payload.hit, [pr.x, pr.z]);
        const owner = this.host.getPlayer(pr.owner);
        if (owner && !owner.combat.dead) {
          owner.status.hp = Math.min(maxHpOf(owner.status), owner.status.hp + payload.heal);
        }
      }
      this.fx.push({ k: 'boom', p: pos, r: 0.6, c: pr.color });
      return;
    }
    // Grenades: an area (puddle, smoke) or a one-off pulse (EMP).
    const b = payload.behavior;
    const stats = payload.item.fused?.stats ?? {};
    const owner = this.host.getPlayer(pr.owner);
    const source = owner ? this.sourceOf(owner, payload.item) : this.orphanSource(payload.item);
    const radius = stats.radius ?? 4;
    const floorY = this.floorBelow(pr.x, pr.y + 0.2, pr.z);
    if (b.zone) {
      const now = this.host.now;
      this.zones.push({
        id: this.nextEntityId++,
        owner: pr.owner,
        kind: b.zone.kind,
        x: pr.x,
        y: floorY,
        z: pr.z,
        r0: radius,
        r: radius,
        grow: b.zone.grow ?? 1,
        born: now,
        until: now + (stats.duration ?? 6) * 1000,
        dps: stats.damage ?? 0,
        slow: b.zone.slow ?? 0,
        hit: source,
      });
      this.fx.push({ k: 'boom', p: v3(pr.x, floorY + 0.3, pr.z), r: radius * 0.5, c: b.color });
    }
    if (b.burst?.kind === 'emp') {
      const seconds = stats.duration ?? 2;
      this.fx.push({ k: 'boom', p: pos, r: radius, c: b.color });
      for (const p of this.host.allPlayers()) {
        if (p.id === pr.owner || p.combat.dead || this.host.now < p.combat.protectedUntil) continue;
        if (!this.inBlast(pos, radius, p.state.x, p.state.y + 1, p.state.z)) continue;
        addDebuff(p.status, payload.item.defId, 'emp', 1, seconds, this.host.now);
        if (b.burst.freezeHud)
          addDebuff(p.status, 'blue_screen_bomb', 'hudFreeze', 1, seconds, this.host.now);
        this.addFeedback(
          pr.owner,
          { target: p.id, dmg: 0, kill: false, x: p.state.x, y: p.state.y + 1.5, z: p.state.z },
          null,
        );
      }
      // ...robots are electronics too: they shut down for a moment...
      for (const r of this.host.robots.alive) {
        if (this.inBlast(pos, radius, r.move.x, robotCenterY(r.kind, r.move.y), r.move.z)) {
          this.host.robots.stun(r, seconds);
        }
      }
      // ...and it knocks out enemy turrets and vacuums for a moment.
      for (const d of this.deployables) {
        if (d.owner !== pr.owner && this.inBlast(pos, radius, d.x, d.y + 0.4, d.z)) {
          d.stunnedUntil = this.host.now + seconds * 1000;
        }
      }
    }
  }

  /** Everyone in the radius with a clear line to the center takes damage (100% at the center, 50% at the edge). */
  private explode(
    ownerId: string,
    pos: Vec3,
    radius: number,
    damage: number,
    source: HitSource,
  ): void {
    this.host.noise(pos[0], pos[1], pos[2], ROBOT_NOISE.explosion);
    for (const target of this.targets(ownerId)) {
      const tp = this.positionOf(target);
      const cy = tp.y + 0.9;
      const d = Math.hypot(tp.x - pos[0], cy - pos[1], tp.z - pos[2]);
      if (d > radius + MOVEMENT.RADIUS) continue;
      if (!this.inBlast(pos, radius + MOVEMENT.RADIUS, tp.x, cy, tp.z)) continue;
      const falloff = 1 - 0.5 * Math.min(1, d / radius);
      this.dealHit(target, damage * falloff, source, [pos[0], pos[2]]);
    }
  }

  private inBlast(pos: Vec3, radius: number, x: number, y: number, z: number): boolean {
    const dx = x - pos[0];
    const dy = y - pos[1];
    const dz = z - pos[2];
    const d = Math.hypot(dx, dy, dz);
    if (d > radius) return false;
    if (d < 0.2) return true;
    return raycastBoxes(this.host.world, pos[0], pos[1], pos[2], dx, dy, dz, d) >= d - 0.1;
  }

  // ---------------------------------------------- zones, deployables ---

  private stepZones(dt: number): void {
    const now = this.host.now;
    this.zones = this.zones.filter((z) => z.until > now);
    for (const z of this.zones) {
      const life = (now - z.born) / Math.max(1, z.until - z.born);
      z.r = z.r0 * (1 + (z.grow - 1) * Math.min(1, life));
      if (z.kind === 'smoke') continue;
      for (const p of this.host.allPlayers()) {
        if (p.id === z.owner || p.combat.dead) continue;
        const s = p.state;
        if (Math.hypot(s.x - z.x, s.z - z.z) > z.r || Math.abs(s.y - z.y) > 1.5) continue;
        const source = z.kind === 'soap' ? z.hit.defId : 'memory_leak_grenade';
        if (z.slow > 0) addDebuff(p.status, source, 'speed', -z.slow, 0.4, now);
        if (z.dps > 0) this.dotOn(p, `zone${z.id}`, z.dps * dt, z.hit, [z.x, z.z]);
      }
      // Robots roll through puddles too. (The Janitor's crew is used to soap.)
      if (z.kind === 'soap') continue;
      for (const r of this.host.robots.alive) {
        const m = r.move;
        if (r.kind === 'drone') continue;
        if (Math.hypot(m.x - z.x, m.z - z.z) > z.r || Math.abs(m.y - z.y) > 1.5) continue;
        if (z.slow > 0) this.host.robots.slowDown(r, z.slow, 0.4);
        if (z.dps > 0)
          this.dotOn({ kind: 'robot', robot: r }, `zone${z.id}`, z.dps * dt, z.hit, null);
      }
    }
  }

  private stepDeployables(dt: number): void {
    const now = this.host.now;
    this.deployables = this.deployables.filter((d) => d.until > now && d.hp > 0);
    for (const d of this.deployables) {
      const owner = this.host.getPlayer(d.owner);
      if (!owner) {
        d.until = 0;
        continue;
      }
      if (d.stunnedUntil > now) continue;
      if (d.kind === 'turret') this.stepTurret(d, owner);
      else if (d.kind === 'vacuum') this.stepVacuum(d, owner, dt);
      else if (d.kind === 'portal') this.stepPortal(d);
    }
  }

  private stepTurret(d: Deployable, owner: GamePlayer): void {
    const now = this.host.now;
    if (now < d.nextShotAt) return;
    const eye = v3(d.x, d.y + 0.7, d.z);
    let best: { p: GamePlayer; dist: number } | null = null;
    for (const p of this.host.allPlayers()) {
      if (p.id === owner.id || p.combat.dead || now < p.combat.protectedUntil) continue;
      const s = p.state;
      const dist = Math.hypot(s.x - d.x, s.y + 1 - eye[1], s.z - d.z);
      if (dist > d.range || (best && dist >= best.dist)) continue;
      if (!this.canSee(eye, v3(s.x, s.y + 1, s.z))) continue;
      best = { p, dist };
    }
    // Phase 6: robots in range count too (closest thing wins).
    let robot: { r: Robot; dist: number } | null = null;
    for (const r of this.host.robots.alive) {
      const ry = robotCenterY(r.kind, r.move.y);
      const dist = Math.hypot(r.move.x - d.x, ry - eye[1], r.move.z - d.z);
      if (dist > d.range || (robot && dist >= robot.dist) || (best && dist >= best.dist)) continue;
      if (!this.canSee(eye, v3(r.move.x, ry, r.move.z))) continue;
      robot = { r, dist };
    }
    if (!best && !robot) return;
    d.nextShotAt = now + 1000 / Math.max(0.2, d.rate);
    const target: Target = robot
      ? { kind: 'robot', robot: robot.r }
      : { kind: 'player', player: best!.p };
    const tp = this.positionOf(target);
    d.yaw = Math.atan2(-(tp.x - d.x), -(tp.z - d.z));
    this.fx.push({
      k: 'shot',
      id: owner.id,
      w: 'mini_turret',
      c: '#ffa94d',
      a: eye,
      b: v3(tp.x, tp.y + 1, tp.z),
      hit: true,
    });
    this.dealHit(target, d.damage, d.hit, [d.x, d.z]);
  }

  private stepVacuum(d: Deployable, owner: GamePlayer, dt: number): void {
    const move = d.move;
    if (!move) return;
    const now = this.host.now;
    let target: GamePlayer | null = null;
    let bestDist = d.range;
    for (const p of this.host.allPlayers()) {
      if (p.id === owner.id || p.combat.dead || now < p.combat.protectedUntil) continue;
      const s = p.state;
      if (Math.abs(s.y - move.y) > 2.5) continue;
      const dist = Math.hypot(s.x - move.x, s.z - move.z);
      if (dist >= bestDist) continue;
      if (!this.canSee(v3(move.x, move.y + 0.3, move.z), v3(s.x, s.y + 0.6, s.z))) continue;
      bestDist = dist;
      target = p;
    }
    let input = { moveX: 0, moveZ: 0, yaw: move.yaw, pitch: 0, buttons: 0 };
    if (target) {
      const yaw = Math.atan2(-(target.state.x - move.x), -(target.state.z - move.z));
      input = { ...input, yaw, moveZ: bestDist > 0.6 ? 1 : 0 };
    }
    stepMovement(move, input, dt / 2, this.host.world);
    stepMovement(move, input, dt / 2, this.host.world);
    d.x = move.x;
    d.y = move.y;
    d.z = move.z;
    d.yaw = move.yaw;
    if (move.y < -30) d.hp = 0;
    if (target && bestDist < 0.95 && Math.abs(target.state.y - move.y) < 1) {
      this.dotOn(target, `vac${d.id}`, d.damage * dt, d.hit, [d.x, d.z]);
    }
  }

  /** Walk into one of a pair of portals and come out of the other. Anyone can use them. */
  private stepPortal(d: Deployable): void {
    const partner = this.deployables.find(
      (o) => o !== d && o.owner === d.owner && o.kind === 'portal',
    );
    if (!partner) return;
    const now = this.host.now;
    for (const p of this.host.allPlayers()) {
      const c = p.combat;
      if (c.dead || now < c.portalCooldownUntil) continue;
      const s = p.state;
      if (Math.hypot(s.x - d.x, s.z - d.z) > R.portalRadius || Math.abs(s.y - d.y) > 1.6) continue;
      const from = v3(s.x, s.y + 1, s.z);
      Object.assign(s, { x: partner.x, y: partner.y, z: partner.z });
      c.portalCooldownUntil = now + R.portalCooldownSeconds * 1000;
      this.fx.push({ k: 'blink', id: p.id, a: from, b: v3(s.x, s.y + 1, s.z) });
    }
  }

  private hurtDeployable(d: Deployable, damage: number, source: HitSource): void {
    if (d.kind === 'portal' || d.hp <= 0) return;
    if (source.attackerId === d.owner) return;
    d.hp -= damage;
    const killed = d.hp <= 0;
    this.addFeedback(
      source.attackerId ?? undefined,
      {
        target: d.kind,
        dmg: round1(damage),
        kill: killed,
        x: d.x,
        y: d.y + 0.8,
        z: d.z,
      },
      null,
    );
    if (killed) {
      d.until = 0;
      this.fx.push({ k: 'pop', p: v3(d.x, d.y + 0.8, d.z) });
    }
  }

  // ---------------------------------------------------------- helpers ---

  /** Everything you can hurt: other living players, and other people's decoys, turrets, vacuums. */
  private *targets(exceptId: string): Iterable<Target> {
    for (const p of this.host.allPlayers()) {
      if (p.id === exceptId || p.combat.dead) continue;
      yield { kind: 'player', player: p };
    }
    for (const d of this.deployables) {
      if (d.owner === exceptId || d.kind === 'portal' || d.hp <= 0) continue;
      yield { kind: 'deployable', dep: d };
    }
    for (const r of this.host.robots.alive) yield { kind: 'robot', robot: r };
  }

  private boxOf(target: Target): Box {
    if (target.kind === 'player') {
      const s = target.player.state;
      return playerHitBox(s.x, s.y, s.z, s.crouching);
    }
    if (target.kind === 'robot') return this.host.robots.hitBox(target.robot);
    const d = target.dep;
    if (d.kind === 'decoy') return playerHitBox(d.x, d.y, d.z, false);
    const half = d.kind === 'turret' ? 0.35 : 0.35;
    const height = d.kind === 'turret' ? 0.9 : 0.3;
    return {
      minX: d.x - half,
      maxX: d.x + half,
      minY: d.y,
      maxY: d.y + height,
      minZ: d.z - half,
      maxZ: d.z + half,
    };
  }

  private positionOf(target: Target): { x: number; y: number; z: number } {
    if (target.kind === 'player') return target.player.state;
    if (target.kind === 'robot') {
      const m = target.robot.move;
      // Drones fly: their "feet" for aiming purposes are 1 m under the body.
      return target.robot.kind === 'drone' ? { x: m.x, y: m.y - 1, z: m.z } : m;
    }
    return target.dep;
  }

  /** Nearest hurtable thing within `range` with a clear line (used by drones, chains, the Spare Arm). */
  private nearestTarget(
    from: GamePlayer | undefined,
    x: number,
    y: number,
    z: number,
    range: number,
    includeDecoys: boolean,
    excludeId?: string,
  ): Target | null {
    let best: Target | null = null;
    let bestDist = range;
    const ownerId = from?.id ?? '';
    for (const target of this.targets(ownerId)) {
      if (excludeId !== undefined && targetKey(target) === excludeId) continue;
      if (target.kind === 'player' && this.host.now < target.player.combat.protectedUntil) continue;
      if (target.kind === 'deployable' && !includeDecoys && target.dep.kind === 'decoy') continue;
      const pos = this.positionOf(target);
      const dist = Math.hypot(pos.x - x, pos.y - y, pos.z - z);
      if (dist >= bestDist) continue;
      if (!this.canSee(v3(x, y + 1, z), v3(pos.x, pos.y + 1, pos.z))) continue;
      best = target;
      bestDist = dist;
    }
    return best;
  }

  /** Clear line of sight: no wall in between, and no smoke cloud. */
  private canSee(a: Vec3, b: Vec3): boolean {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const d = Math.hypot(dx, dy, dz);
    if (d < 0.05) return true;
    if (raycastBoxes(this.host.world, a[0], a[1], a[2], dx, dy, dz, d) < d - 0.1) return false;
    for (const z of this.zones) {
      if (z.kind !== 'smoke') continue;
      if (segmentHitsSphere(a, b, v3(z.x, z.y + 1, z.z), z.r)) return false;
    }
    return true;
  }

  private spaceFree(x: number, y: number, z: number): boolean {
    const r = MOVEMENT.RADIUS;
    return !this.host.world
      .queryBoxes({ minX: x - r, minZ: z - r, maxX: x + r, maxZ: z + r }, [])
      .some(
        (b) =>
          b.maxY > y + MOVEMENT.STEP_HEIGHT &&
          b.minY < y + MOVEMENT.STAND_HEIGHT &&
          b.minX < x + r &&
          b.maxX > x - r &&
          b.minZ < z + r &&
          b.maxZ > z - r,
      );
  }

  private floorBelow(x: number, y: number, z: number): number {
    const down = raycastBoxes(this.host.world, x, y, z, 0, -1, 0, 30);
    return down < 30 ? y - down : y;
  }

  private orphanSource(item: ItemInstance): HitSource {
    return {
      attackerId: null,
      weaponName: item.fused?.name ?? 'Gadget',
      defId: item.defId,
      tier: item.tier,
      effects: [],
    };
  }

  // ---------------------------------------------------------- output ---

  /** Your combat HUD state. */
  combatView(p: GamePlayer): CombatView {
    const c = p.combat;
    const now = this.host.now;
    const weaponView = (item: ItemInstance | undefined) => {
      const h = item ? c.heat.get(item.uid) : undefined;
      return {
        defId: item?.defId ?? FISTS_ID,
        heat: round1(h?.heat ?? 0),
        overheatedUntil: h && h.overheatedUntil > now ? Math.round(h.overheatedUntil) : 0,
        ventingUntil: h && h.ventingUntil > now ? Math.round(h.ventingUntil) : 0,
      };
    };
    const gadget = (item: ItemInstance | undefined): number => {
      if (!item) return 0;
      const ready = c.gadgetReadyAt.get(item.uid) ?? 0;
      if (ready < 0) return -1;
      return ready > now ? Math.round(ready) : 0;
    };
    return {
      weapon: c.weapon,
      weapons: [weaponView(c.equipment.weapon1), weaponView(c.equipment.weapon2)],
      gadgets: [gadget(c.equipment.gadget1), gadget(c.equipment.gadget2)],
      chargeStartedAt: c.chargeStartedAt === null ? null : Math.round(c.chargeStartedAt),
      dead: c.dead ? { ...c.dead, until: Math.round(c.dead.until) } : null,
      protectedUntil: c.protectedUntil > now ? Math.round(c.protectedUntil) : 0,
      light: round1(c.light),
      solar: c.solar,
      scan: c.scan ? { radius: c.scan.radius, until: Math.round(c.scan.until) } : null,
      armor: Math.round(c.armor),
      reduction: Math.round(damageReduction(c.armor) * 100) / 100,
    };
  }

  /** Projectiles, areas and gadgets within your interest radius. */
  entitiesNear(
    x: number,
    y: number,
    z: number,
  ): {
    projectiles: ProjectileView[];
    zones: ZoneView[];
    deployables: DeployableView[];
  } {
    const near = (px: number, py: number, pz: number) =>
      (px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2 <= INTEREST_RADIUS * INTEREST_RADIUS;
    return {
      projectiles: this.projectiles
        .filter((p) => near(p.x, p.y, p.z))
        .map((p) => ({
          id: p.id,
          s: p.spec.shape,
          c: p.color,
          x: r2(p.x),
          y: r2(p.y),
          z: r2(p.z),
        })),
      zones: this.zones
        .filter((zz) => near(zz.x, zz.y, zz.z))
        .map((zz) => ({
          id: zz.id,
          k: zz.kind,
          x: r2(zz.x),
          y: r2(zz.y),
          z: r2(zz.z),
          r: r2(zz.r),
        })),
      deployables: this.deployables
        .filter((d) => d.hp > 0 && near(d.x, d.y, d.z))
        .map((d) => ({
          id: d.id,
          k: d.kind,
          owner: d.owner,
          x: r2(d.x),
          y: r2(d.y),
          z: r2(d.z),
          yaw: r2(d.yaw),
          hp: Math.max(0, Math.ceil(d.hp)),
          maxHp: d.maxHp,
        })),
    };
  }

  /** Counts for tests and the debug overlay. */
  get counts(): { projectiles: number; zones: number; deployables: number } {
    return {
      projectiles: this.projectiles.length,
      zones: this.zones.length,
      deployables: this.deployables.filter((d) => d.hp > 0).length,
    };
  }

  removePlayer(id: string): void {
    this.deployables = this.deployables.filter((d) => d.owner !== id);
    this.projectiles = this.projectiles.filter((p) => p.owner !== id);
  }

  drain(): CombatEvents {
    const events: CombatEvents = {
      fx: this.fx,
      feedback: this.feedback,
      killfeed: this.killfeed,
      deaths: this.deaths,
      gearChanged: [...this.gearChanged],
      notices: this.notices,
    };
    this.fx = [];
    this.feedback = new Map();
    this.killfeed = [];
    this.deaths = [];
    this.gearChanged.clear();
    this.notices = [];
    return events;
  }
}

type Vec3 = [number, number, number];

function v3(x: number, y: number, z: number): Vec3 {
  return [r2(x), r2(y), r2(z)];
}

function r2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function normalize(x: number, y: number, z: number): Vec3 {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

/** Does the segment a→b pass within `r` of `c`? (smoke blocks sight) */
function segmentHitsSphere(a: Vec3, b: Vec3, c: Vec3, r: number): boolean {
  const abx = b[0] - a[0];
  const aby = b[1] - a[1];
  const abz = b[2] - a[2];
  const len2 = abx * abx + aby * aby + abz * abz;
  let t = len2 > 0 ? ((c[0] - a[0]) * abx + (c[1] - a[1]) * aby + (c[2] - a[2]) * abz) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const px = a[0] + abx * t - c[0];
  const py = a[1] + aby * t - c[1];
  const pz = a[2] + abz * t - c[2];
  return px * px + py * py + pz * pz <= r * r;
}
