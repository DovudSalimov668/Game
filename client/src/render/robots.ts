import { Color, Group, type Camera } from 'three';
import {
  isBoss,
  ROBOT_DEFS,
  ROBOT_KINDS,
  ROBOT_STATE,
  type RobotKind,
  type RobotTuple,
} from '@overclock/shared';
import { lerpAngle } from '../net/interpolation';
import { NameTag } from './nameTag';
import { buildRobot, MANNEQUIN_POSES, stateColor, type RobotParts } from './robotModels';

/**
 * Phase 6: draws the robots the server tells us about.
 *
 * Like other players, robots are drawn 100 ms in the past and blended between
 * the two snapshots around that moment (entity interpolation), so they glide
 * smoothly even though positions arrive only 20 times a second. On top of the
 * position the client animates everything that doesn't need the server:
 * spinning brushes and rotors, the Mech's walk cycle, attack swings, and the
 * status light color.
 */

interface Sample {
  t: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

interface ClientRobot {
  readonly id: number;
  readonly kind: RobotKind;
  readonly parts: RobotParts;
  readonly samples: Sample[];
  lastSeen: number;
  hp: number;
  maxHp: number;
  state: number;
  extra: number;
  tag: NameTag | null;
  /** Show the health bar until this time (performance.now ms). */
  tagUntil: number;
  attackAt: number;
  windupAt: number;
  /** The Janitor: when it last threw soap. */
  soapAt: number;
  walk: number;
  speed: number;
  lastX: number;
  lastZ: number;
  appliedPose: number;
}

/** Robots not in a snapshot for this long have left your area. */
const FORGET_MS = 1500;
const TAG_HEIGHT: Record<RobotKind, number> = {
  vacuum: 0.55,
  drone: 0.55,
  mannequin: 2.2,
  mech: 3.4,
  janitor: 3.7,
};
const ROBOT_TAG_COLOR = '#ff8787';
const scratch: Sample = { t: 0, x: 0, y: 0, z: 0, yaw: 0 };
const flash = new Color();

export interface BossInfo {
  name: string;
  hp: number;
  maxHp: number;
  hunting: boolean;
}

export class RobotsView {
  readonly root = new Group();
  private readonly robots = new Map<number, ClientRobot>();

  /** Feeds one snapshot's robots in. */
  push(t: number, tuples: readonly RobotTuple[]): void {
    const now = performance.now();
    for (const tuple of tuples) {
      const [id, kindIndex, x, y, z, yaw, hp, maxHp, state, extra] = tuple;
      const kind = ROBOT_KINDS[kindIndex];
      if (!kind) continue;
      let r = this.robots.get(id);
      if (!r) {
        const parts = buildRobot(kind);
        this.root.add(parts.root);
        r = {
          id,
          kind,
          parts,
          samples: [],
          lastSeen: now,
          hp,
          maxHp,
          state,
          extra,
          tag: null,
          tagUntil: 0,
          attackAt: 0,
          windupAt: 0,
          soapAt: 0,
          walk: 0,
          speed: 0,
          lastX: x,
          lastZ: z,
          appliedPose: -1,
        };
        this.robots.set(id, r);
      }
      const last = r.samples[r.samples.length - 1];
      if (!last || t > last.t) {
        r.samples.push({ t, x, y, z, yaw });
        while (r.samples.length > 2 && r.samples[0]!.t < t - 1000) r.samples.shift();
      }
      if (hp < r.hp) r.tagUntil = now + 5000;
      r.hp = hp;
      r.maxHp = maxHp;
      r.state = state;
      r.extra = extra;
      r.lastSeen = now;
    }
  }

  /** A robot swung / bit / slammed (fx from the server). */
  attack(id: number): void {
    const r = this.robots.get(id);
    if (r) r.attackAt = performance.now();
  }

  /** A boss is about to charge. */
  windup(id: number): void {
    const r = this.robots.get(id);
    if (r) r.windupAt = performance.now();
  }

  /** The Janitor threw soap: its nozzle arm swings up. */
  threwSoap(id: number): void {
    const r = this.robots.get(id);
    if (r) r.soapAt = performance.now();
  }

  /** Where a robot is drawn right now (for positional sounds). */
  positionOf(id: number): [number, number, number] | null {
    const r = this.robots.get(id);
    if (!r) return null;
    const p = r.parts.root.position;
    return [p.x, p.y, p.z];
  }

  get count(): number {
    return this.robots.size;
  }

  /** For the ?debug hooks and the F3 overlay. */
  list(): {
    id: number;
    kind: RobotKind;
    x: number;
    y: number;
    z: number;
    state: number;
    hp: number;
  }[] {
    return [...this.robots.values()].map((r) => {
      const s = r.samples[r.samples.length - 1]!;
      return { id: r.id, kind: r.kind, x: s.x, y: s.y, z: s.z, state: r.state, hp: r.hp };
    });
  }

  /** The nearest boss that's after someone or hurt: the HUD shows its health bar. */
  boss(x: number, y: number, z: number): BossInfo | null {
    for (const r of this.robots.values()) {
      if (!isBoss(r.kind)) continue;
      const s = r.samples[r.samples.length - 1]!;
      if (Math.hypot(s.x - x, s.y - y, s.z - z) > 35) continue;
      const hunting =
        r.state === ROBOT_STATE.chase ||
        r.state === ROBOT_STATE.attack ||
        r.state === ROBOT_STATE.windup ||
        r.state === ROBOT_STATE.charge;
      if (!hunting && r.hp >= r.maxHp) continue;
      const def = ROBOT_DEFS[r.kind];
      // The Janitor's name shows its phase: "The Janitor Unit · Wet Floor".
      const phase = def.phases?.[r.extra - 1]?.name;
      const name = phase ? `${def.name} · ${phase}` : def.name;
      return { name, hp: r.hp, maxHp: r.maxHp, hunting };
    }
    return null;
  }

  /** Positions and animates every robot for this frame. */
  update(renderTime: number, dt: number, camera: Camera): void {
    const now = performance.now();
    const cam = camera.position;
    for (const [id, r] of this.robots) {
      if (now - r.lastSeen > FORGET_MS) {
        this.remove(id, r);
        continue;
      }
      const s = sample(r.samples, renderTime, scratch);
      if (!s) continue;
      const parts = r.parts;
      parts.root.position.set(s.x, s.y, s.z);
      parts.root.rotation.y = s.yaw;
      // How fast it's moving (for wheels, rotors and the Mech's stride).
      const moved = Math.hypot(s.x - r.lastX, s.z - r.lastZ);
      r.lastX = s.x;
      r.lastZ = s.z;
      const speed = dt > 0 ? moved / dt : 0;
      r.speed += (speed - r.speed) * Math.min(1, dt * 8);
      r.walk += moved;
      this.animate(r, dt, now);

      // Health bar: for a few seconds after it gets hurt.
      const showTag = r.hp < r.maxHp && now < r.tagUntil;
      if (showTag && !r.tag) {
        r.tag = new NameTag();
        this.root.add(r.tag.sprite);
      }
      if (r.tag) {
        r.tag.sprite.visible = showTag;
        if (showTag) {
          r.tag.set(ROBOT_DEFS[r.kind].name, ROBOT_TAG_COLOR, r.hp, r.maxHp);
          const ty = s.y + TAG_HEIGHT[r.kind];
          r.tag.place(s.x, ty, s.z, Math.hypot(cam.x - s.x, cam.y - ty, cam.z - s.z));
        }
      }
    }
  }

  private animate(r: ClientRobot, dt: number, now: number): void {
    const p = r.parts;
    const color = stateColor(r.state);
    const stunned = r.state === ROBOT_STATE.stunned;
    // Stunned robots flicker.
    if (stunned && Math.floor(now / 90) % 2 === 0) p.light.color.set('#0a0f1a');
    else p.light.color.copy(color);
    const sinceAttack = (now - r.attackAt) / 1000;
    switch (r.kind) {
      case 'vacuum': {
        const spin = stunned ? 0 : 6 + r.speed * 6;
        for (const brush of p.spinners) brush.rotation.y += spin * dt;
        // Bite: a quick lunge forward.
        const lunge = sinceAttack < 0.2 ? Math.sin((sinceAttack / 0.2) * Math.PI) * 0.12 : 0;
        p.body.position.z = -lunge;
        p.body.rotation.x = r.speed > 0.5 ? -0.04 : 0;
        break;
      }
      case 'drone': {
        const spin = stunned ? 4 : 40;
        for (const rotor of p.spinners) rotor.rotation.y += spin * dt;
        // Lean into the movement a little.
        const lean = Math.min(0.25, r.speed * 0.05);
        p.body.rotation.x += (-lean - p.body.rotation.x) * Math.min(1, dt * 5);
        p.body.rotation.z = stunned ? Math.sin(now / 60) * 0.3 : 0;
        if (p.spot) {
          const hunting = color !== stateColor(ROBOT_STATE.idle);
          p.spot.color.copy(hunting ? color : flash.set('#fff3c4'));
          p.spot.opacity = stunned ? 0 : hunting ? 0.16 : 0.08;
        }
        break;
      }
      case 'mannequin': {
        // Snap to the server's pose (no blending: it never "moves" while you watch).
        const pose = r.extra % MANNEQUIN_POSES.length;
        if (pose !== r.appliedPose) {
          for (const joint of Object.values(p.joints)) joint.rotation.set(0, 0, 0);
          for (const [name, [x, y, z]] of Object.entries(MANNEQUIN_POSES[pose]!)) {
            p.joints[name]?.rotation.set(x, y, z);
          }
          r.appliedPose = pose;
        }
        // Grab: both arms snap forward for a moment.
        if (sinceAttack < 0.35) {
          p.joints.shoulderL?.rotation.set(1.5, 0, -0.1);
          p.joints.shoulderR?.rotation.set(1.5, 0, 0.1);
          r.appliedPose = -1;
        }
        break;
      }
      case 'mech': {
        const j = p.joints;
        const stride = Math.sin(r.walk * 1.6) * Math.min(1, r.speed / 1.5);
        const charging = r.state === ROBOT_STATE.charge;
        const winding = r.state === ROBOT_STATE.windup;
        j.hipL!.rotation.x = stride * 0.5;
        j.hipR!.rotation.x = -stride * 0.5;
        j.kneeL!.rotation.x = -Math.max(0, stride) * 0.6;
        j.kneeR!.rotation.x = -Math.max(0, -stride) * 0.6;
        j.hips!.position.y = 1.55 - Math.abs(stride) * 0.06 - (winding ? 0.25 : 0);
        j.torso!.rotation.x = charging ? -0.35 : winding ? 0.15 : 0;
        // Slam: both fists up, then down hard.
        let arms = -stride * 0.4;
        if (sinceAttack < 0.5) {
          const t = sinceAttack / 0.5;
          arms = t < 0.4 ? (t / 0.4) * 2.6 : 2.6 * (1 - (t - 0.4) / 0.6) - 0.3;
        } else if (winding) arms = 0.8;
        else if (charging) arms = -0.6;
        j.shoulderL!.rotation.x = arms;
        j.shoulderR!.rotation.x = winding || charging || sinceAttack < 0.5 ? arms : -arms;
        // Light bar: red/blue flashing while it's after someone, fast white blink when winding up.
        const hunting = r.state >= ROBOT_STATE.alert && r.state !== ROBOT_STATE.return && !stunned;
        if (winding) p.light.color.set(Math.floor(now / 80) % 2 ? '#ffffff' : '#ff2020');
        else if (hunting) p.light.color.set(Math.floor(now / 250) % 2 ? '#ff2a2a' : '#2a6bff');
        break;
      }
      case 'janitor': {
        const j = p.joints;
        const winding = r.state === ROBOT_STATE.windup;
        const charging = r.state === ROBOT_STATE.charge;
        // The angrier (phase 1-3), the faster its brushes.
        const spin = stunned ? 1 : (charging ? 26 : 5 + r.speed * 3) * (0.7 + r.extra * 0.3);
        for (const brush of p.spinners) brush.rotation.y += spin * dt;
        const shake = winding
          ? Math.sin(now / 18) * 0.05
          : r.extra >= 3
            ? Math.sin(now / 40) * 0.015
            : 0;
        p.body.position.x = shake;
        j.torso!.rotation.x = charging ? -0.35 : winding ? 0.22 : Math.sin(now / 900) * 0.03;
        j.head!.rotation.y = stunned ? now / 200 : Math.sin(now / 1300) * 0.25;
        // Mop sweep: a wide swing across the front.
        let swing = 0.35;
        let across = 0;
        if (sinceAttack < 0.6) {
          const t = sinceAttack / 0.6;
          swing = 1.25;
          across = Math.cos(t * Math.PI) * 1.15;
        } else if (charging) swing = 1.1;
        j.mop!.rotation.x += (swing - j.mop!.rotation.x) * Math.min(1, dt * 14);
        j.mop!.rotation.y += (across - j.mop!.rotation.y) * Math.min(1, dt * 18);
        const sinceSoap = (now - r.soapAt) / 1000;
        const throwing = sinceSoap < 0.7 ? Math.sin((sinceSoap / 0.7) * Math.PI) * 2.3 : 0.15;
        j.nozzle!.rotation.x += (throwing - j.nozzle!.rotation.x) * Math.min(1, dt * 16);
        const hunting = r.state >= ROBOT_STATE.alert && r.state !== ROBOT_STATE.return && !stunned;
        if (winding) p.light.color.set(Math.floor(now / 80) % 2 ? '#ffffff' : '#ff7a00');
        else if (hunting)
          p.light.color.set(['#ffd23f', '#ff8c1a', '#ff2020'][r.extra - 1] ?? '#ffd23f');
        break;
      }
    }
  }

  private remove(id: number, r: ClientRobot): void {
    this.root.remove(r.parts.root);
    r.parts.dispose();
    if (r.tag) {
      this.root.remove(r.tag.sprite);
      r.tag.dispose();
    }
    this.robots.delete(id);
  }

  /** Called when a robot is destroyed: hide it right away (the explosion plays instead). */
  destroyedNear(x: number, y: number, z: number): void {
    for (const [id, r] of this.robots) {
      const s = r.samples[r.samples.length - 1]!;
      if (Math.hypot(s.x - x, s.z - z) < 1.2 && Math.abs(s.y - y) < 3) this.remove(id, r);
    }
  }

  clear(): void {
    for (const [id, r] of this.robots) this.remove(id, r);
  }

  dispose(): void {
    this.clear();
  }
}

function sample(samples: readonly Sample[], renderTime: number, out: Sample): Sample | null {
  const n = samples.length;
  if (n === 0) return null;
  const first = samples[0]!;
  const last = samples[n - 1]!;
  if (renderTime <= first.t) return Object.assign(out, first);
  if (renderTime >= last.t) return Object.assign(out, last);
  let i = n - 2;
  while (i > 0 && samples[i]!.t > renderTime) i--;
  const a = samples[i]!;
  const b = samples[i + 1]!;
  const f = (renderTime - a.t) / (b.t - a.t);
  out.t = renderTime;
  out.x = a.x + (b.x - a.x) * f;
  out.y = a.y + (b.y - a.y) * f;
  out.z = a.z + (b.z - a.z) * f;
  out.yaw = lerpAngle(a.yaw, b.yaw, f);
  return out;
}
