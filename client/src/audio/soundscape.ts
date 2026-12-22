import {
  elevatorState,
  ELEVATOR,
  placeAt,
  type FxEvent,
  type MallLayout,
  type RobotKind,
  weaponBehavior,
} from '@overclock/shared';
import type { Settings } from '../settings';
import { Announcer } from './announcer';
import { stepRange, StepTimer, surfaceAt } from './footsteps';
import { LoopBank } from './loops';
import { Mixer } from './mixer';
import { MallMusic } from './music';
import { Sfx } from './sfx';
import { spatialMix } from './spatial';

interface Walker {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly speed: number;
  readonly grounded: boolean;
  readonly crouching: boolean;
}

/** Everything the ears need to know about one frame of a match. */
export interface HearingFrame {
  readonly layout: MallLayout;
  readonly me: Walker & { readonly yaw: number; readonly dead: boolean };
  readonly others: Iterable<Walker>;
  readonly robots: Iterable<{
    readonly id: number;
    readonly kind: RobotKind;
    readonly x: number;
    readonly y: number;
    readonly z: number;
  }>;
  readonly serverNow: number;
  readonly busyBenches: readonly { readonly x: number; readonly y: number; readonly z: number }[];
  /** What you're eating or drinking, or null. */
  readonly using: { readonly drink: boolean } | null;
  readonly hp: number;
  readonly msLeft: number | null;
}

interface Point {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Sounds of combat carry this far, metres. */
const FX_RANGE = 50;

/**
 * Phase 9: everything you hear. Owns the mixer and decides, frame by frame,
 * which footsteps, hums and music belong to where you are.
 */
export class Soundscape {
  readonly mixer = new Mixer();
  readonly sfx = new Sfx(this.mixer);
  readonly announcer = new Announcer(this.mixer, this.sfx);
  private readonly music = new MallMusic(this.mixer);
  private readonly loops = new LoopBank(this.mixer);
  private readonly steps = new Map<string, StepTimer>();
  private readonly elevatorFloors: (number | null)[] = [];
  private points: { layout: MallLayout; cookers: Point[]; escalators: Point[] } | null = null;
  private nextBite = 0;
  private nextBeat = 0;

  constructor() {
    // Any click or key press allows sound; browsers insist on that.
    for (const type of ['pointerdown', 'keydown'] as const)
      window.addEventListener(type, () => this.mixer.unlock(), { capture: true });
  }

  apply(settings: Readonly<Settings>): void {
    this.mixer.setVolume(settings.volume);
    this.announcer.voice = settings.paVoice;
  }

  /** What hums right now (for tests). */
  get active(): { loops: string[]; context: string | null } {
    return { loops: this.loops.active, context: this.mixer.context?.state ?? null };
  }

  /** In the lobby: just soft music. */
  lobby(): void {
    this.music.urgent = false;
    this.music.update(0.45, true);
  }

  update(dt: number, frame: HearingFrame): void {
    const { sfx, loops } = this;
    const { me, layout } = frame;
    Object.assign(sfx.listener, { x: me.x, y: me.y + 1.6, z: me.z, yaw: me.yaw });

    // --- Footsteps: yours, then everybody else's at their place. ---
    if (!me.dead) this.walk(me, dt, layout, true);
    const seen = new Set([me.id]);
    for (const other of frame.others) {
      seen.add(other.id);
      this.walk(other, dt, layout, false);
    }
    for (const id of this.steps.keys()) if (!seen.has(id)) this.steps.delete(id);

    // --- Music and hum of the place you're in. ---
    const place = placeAt(layout, me.x, me.y, me.z);
    const area = place && 'kind' in place ? place.kind : null;
    const below = me.y < -1.5;
    const inStore = place !== null && area === null;
    this.music.urgent = frame.msLeft !== null && frame.msLeft < 60_000;
    this.music.update(
      below ? 0.12 : inStore ? 0.6 : area === 'foodcourt' ? 0.8 : 1,
      below || inStore,
    );
    loops.set('air', below ? 0.25 : inStore ? 0.7 : 1);
    loops.set('rumble', below ? 1 : 0);
    loops.set('servers', area === 'serverroom' ? 1 : area === 'lair' ? 0.15 : 0);

    // --- The nearest of each humming thing. ---
    const fixed = this.fixedPoints(layout);
    this.nearest('kitchen', fixed.cookers, 14);
    this.nearest('escalator', fixed.escalators, 9);
    const flying = [];
    const cleaning = [];
    for (const r of frame.robots) {
      if (r.kind === 'drone') flying.push(r);
      else if (r.kind === 'vacuum' || r.kind === 'janitor') cleaning.push(r);
    }
    this.nearest('drone', flying, 22);
    this.nearest('vacuum', cleaning, 13);
    this.elevators(frame);

    // --- Small sounds that repeat. ---
    for (const bench of frame.busyBenches) {
      if (Math.random() < dt * 16) sfx.at(bench, 24, (g) => sfx.spark(g));
    }
    const now = performance.now();
    if (frame.using && now > this.nextBite) {
      sfx.bite(frame.using.drink);
      this.nextBite = now + (frame.using.drink ? 330 : 420);
    }
    if (frame.hp > 0 && frame.hp <= 25 && !me.dead && now > this.nextBeat) {
      sfx.heartbeat();
      this.nextBeat = now + 900;
    }
  }

  /** Where the ovens and escalators are: looked up once per mall, not every frame. */
  private fixedPoints(layout: MallLayout): { cookers: Point[]; escalators: Point[] } {
    if (this.points?.layout !== layout) {
      const middle = (
        b: { minX: number; maxX: number; minZ: number; maxZ: number },
        y: number,
      ) => ({
        x: (b.minX + b.maxX) / 2,
        y,
        z: (b.minZ + b.maxZ) / 2,
      });
      this.points = {
        layout,
        cookers: layout.solids.filter(isCooker).map((s) => middle(s, s.minY + 1)),
        // Both ends: an escalator is long, and you stand at one of them.
        escalators: layout.ramps
          .filter((r) => r.kind !== 'stairs')
          .flatMap((r) => {
            const low = r.ascending === 1 ? r.minX : r.maxX;
            const high = r.ascending === 1 ? r.maxX : r.minX;
            const { z } = middle(r, 0);
            return [
              { x: low, y: r.lowY + 1, z },
              { x: high, y: r.highY + 1, z },
            ];
          }),
      };
    }
    return this.points;
  }

  /** Back in the lobby: the mall falls silent. */
  leave(): void {
    this.loops.silence();
    this.steps.clear();
    this.elevatorFloors.length = 0;
    this.announcer.stop();
  }

  private walk(w: Walker, dt: number, layout: MallLayout, mine: boolean): void {
    let timer = this.steps.get(w.id);
    if (!timer) this.steps.set(w.id, (timer = new StepTimer()));
    const event = timer.update(dt, w.speed, w.grounded);
    if (!event) return;
    const surface = surfaceAt(layout, w.x, w.y, w.z);
    const force = event === 'land' ? 1.5 : w.crouching ? 0.3 : 0.6 + w.speed * 0.06;
    if (mine) this.sfx.footstep(surface, force * 0.6);
    else {
      const range = event === 'land' ? 16 : stepRange(w.speed, w.crouching);
      this.sfx.at(w, range, (g) => this.sfx.footstep(surface, g * force * 1.3));
    }
  }

  private nearest(
    loop: Parameters<LoopBank['set']>[0],
    places: readonly { readonly x: number; readonly y: number; readonly z: number }[],
    range: number,
  ): void {
    let gain = 0;
    let pan = 0;
    for (const p of places) {
      const mix = spatialMix(this.sfx.listener, p, range);
      if (mix.gain <= gain) continue;
      gain = mix.gain;
      pan = mix.pan;
    }
    this.loops.set(loop, gain, pan);
  }

  private elevators({ layout, serverNow }: HearingFrame): void {
    const moving: { x: number; y: number; z: number }[] = [];
    layout.elevators.forEach((e, i) => {
      const s = elevatorState(e, serverNow, layout.floorHeight);
      const at = { x: (e.minX + e.maxX) / 2, y: s.y + 1, z: (e.minZ + e.maxZ) / 2 };
      if (s.floor === null) moving.push(at);
      const before = this.elevatorFloors[i];
      this.elevatorFloors[i] = s.floor;
      // It was between floors a frame ago and stands at one now: ding.
      if (before === null && s.floor !== null)
        this.sfx.at({ ...at, y: at.y + ELEVATOR.DOOR_HEIGHT - 1 }, 20, (g) =>
          this.sfx.elevatorDing(g * 0.8),
        );
    });
    this.nearest('elevator', moving, 13);
  }

  /** The sound of something the server reported, at the place where it happened. */
  effect(e: FxEvent, myId: string | null, robotAt: (id: number) => readonly number[] | null): void {
    const { sfx } = this;
    const at = (p: readonly number[], play: (gain: number) => void, range = FX_RANGE) =>
      sfx.at(p, range, play);
    switch (e.k) {
      case 'shot': {
        const kind = e.w === 'mini_turret' ? 'tick' : (weaponBehavior(e.w)?.sound ?? 'laser');
        // Your own weapon is in your hands: no direction, always the same volume.
        if (e.id === myId && e.w !== 'mini_turret') sfx.shot(kind, 0.8);
        else at(e.a, (g) => sfx.shot(kind, g));
        break;
      }
      case 'swing':
        if (e.id === myId) sfx.shot(weaponBehavior(e.w)?.sound ?? 'thud', 0.5);
        break;
      case 'boom':
        if (e.r > 1) at(e.p, (g) => sfx.explosion(g), 70);
        break;
      case 'jingle':
        at(e.p, (g) => sfx.jingle(g));
        break;
      case 'fizzle':
        if (e.id === myId) sfx.fizzle();
        break;
      case 'overheat':
        if (e.id === myId) sfx.overheat();
        break;
      case 'gadget':
        at(e.p, (g) => sfx.gadget(g));
        break;
      case 'revive':
        if (e.id === myId) sfx.revive();
        break;
      case 'alarm':
        at(e.p, (g) => sfx.alarm(Math.max(0.25, g)), 80);
        break;
      case 'zap':
        at(e.a, (g) => sfx.taser(g));
        break;
      case 'soap':
        at(e.p, (g) => sfx.soap(g));
        break;
      case 'unbox':
        at(e.p, (g) => sfx.unbox(g));
        break;
      case 'phase':
        sfx.bossPhase(0.9);
        break;
      case 'rdie':
        at(e.p, (g) => sfx.robotDown(e.rk, g), 60);
        break;
      case 'rhit':
      case 'windup': {
        const robot = robotAt(e.id);
        if (!robot) break;
        if (e.k === 'rhit') at(robot, (g) => sfx.robotAttack(e.rk, g));
        else at(robot, (g) => sfx.windup(Math.max(0.3, g)));
        break;
      }
      default:
        break;
    }
  }
}

const isCooker = (s: MallLayout['solids'][number]) =>
  s.kind === 'kazan' || s.kind === 'tandoor' || s.kind === 'grill';
