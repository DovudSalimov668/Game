import { RIG } from './characterGeometry';

/**
 * Phase 7: procedural animation (spec 10.1). No animation files: every joint
 * angle is computed from a few numbers such as "how fast" and "how crouched".
 *
 * Each number is an AMOUNT from 0 to 1 that the character model fades in and
 * out. Because the poses are blended instead of switched, any mix works: you
 * can run, aim and get hit at the same time and nothing snaps.
 *
 * Pure math with no three.js, so the tests can check it without a browser.
 *
 * Signs: a positive x-angle swings a hanging limb FORWARD (and tilts the torso
 * or head back). Knees therefore bend with negative angles, elbows with positive.
 */
export interface PoseInput {
  /** Seconds, for idle breathing and busy hands. */
  time: number;
  /** Position in the walk cycle, in radians. */
  walkPhase: number;
  /** 0 = standing, 1 = walking, about 1.6 = sprinting. */
  moving: number;
  crouch: number;
  /** In the air (jumping, falling, hovering). */
  air: number;
  eat: number;
  fuse: number;
  aim: number;
  /** The left hand helps to hold the weapon (guns, not hammers). */
  twoHanded: number;
  /** One swing or recoil: 0 → 1 → 0. */
  attack: number;
  /** Just got hurt: 1, fading to 0. */
  hit: number;
  /** Knocked out. */
  down: number;
  /** Where you look: positive = up. */
  pitch: number;
  /** Phase 8: celebrating on the podium, arms in the air. */
  cheer: number;
}

export interface Pose {
  /** Height of the hips above the ground. */
  hipY: number;
  torsoX: number;
  torsoZ: number;
  headX: number;
  headZ: number;
  armLX: number;
  armLZ: number;
  armRX: number;
  armRZ: number;
  elbowL: number;
  elbowR: number;
  thighL: number;
  thighR: number;
  kneeL: number;
  kneeR: number;
}

export function createPose(): Pose {
  return {
    hipY: RIG.HIP,
    torsoX: 0,
    torsoZ: 0,
    headX: 0,
    headZ: 0,
    armLX: 0,
    armLZ: 0,
    armRX: 0,
    armRZ: 0,
    elbowL: 0,
    elbowR: 0,
    thighL: 0,
    thighR: 0,
    kneeL: 0,
    kneeR: 0,
  };
}

const mix = (from: number, to: number, amount: number) => from + (to - from) * amount;

/** How far below the hip joint the sole of this leg reaches. */
const reach = (thigh: number, knee: number) =>
  RIG.THIGH * Math.cos(thigh) + RIG.SHIN * Math.cos(thigh + knee);

/** Fills `out` (reused every frame, so animating creates no garbage) and returns it. */
export function computePose(p: PoseInput, out: Pose): Pose {
  const breath = Math.sin(p.time * 1.8);
  const stride = Math.sin(p.walkPhase);
  const lift = Math.cos(p.walkPhase);

  // --- Legs: opposite swings. The leg that travels forward bends its knee. ---
  const swing = stride * 0.62 * p.moving * (1 - p.crouch * 0.45);
  out.thighL = swing;
  out.thighR = -swing;
  out.kneeL = -(0.06 + Math.max(0, lift) * 0.95 * p.moving);
  out.kneeR = -(0.06 + Math.max(0, -lift) * 0.95 * p.moving);
  // Crouching: knees forward, heels under the body.
  out.thighL += 1.2 * p.crouch;
  out.thighR += 1.2 * p.crouch;
  out.kneeL -= 2.3 * p.crouch;
  out.kneeR -= 2.3 * p.crouch;
  // In the air: one leg tucked, the other trailing.
  out.thighL = mix(out.thighL, 0.75, p.air);
  out.kneeL = mix(out.kneeL, -1.05, p.air);
  out.thighR = mix(out.thighR, -0.15, p.air);
  out.kneeR = mix(out.kneeR, -0.55, p.air);

  // The hips sit as high as the longer leg reaches, so a foot is always ON the
  // floor. This one line gives the up-and-down bob of walking and the low hips
  // of a crouch for free.
  const standing = Math.max(reach(out.thighL, out.kneeL), reach(out.thighR, out.kneeR));
  out.hipY = mix(standing, RIG.HIP, p.air);

  // --- Torso and head. ---
  const run = Math.max(0, p.moving - 0.8);
  out.torsoX = breath * 0.012 - run * 0.22 - p.crouch * 0.42 - p.fuse * 0.16 + p.hit * 0.28;
  out.torsoZ = stride * 0.035 * p.moving + Math.sin(p.time * 0.7) * 0.01;
  // The head looks where you look, whatever the torso is doing.
  out.headX = p.pitch * 0.6 - out.torsoX * 0.8 - p.fuse * 0.35 + p.hit * 0.2;
  out.headZ = -out.torsoZ * 0.7;

  // --- Arms: against the legs, then busy poses on top. ---
  const elbow = 0.18 + 0.75 * Math.min(1, p.moving);
  out.armLX = -swing * 0.85;
  out.armRX = swing * 0.85;
  out.armLZ = -(0.07 + breath * 0.012);
  out.armRZ = 0.07 + breath * 0.012;
  out.elbowL = elbow;
  out.elbowR = elbow;

  // In the air: arms out for balance.
  out.armLX = mix(out.armLX, 0.35, p.air);
  out.armRX = mix(out.armRX, -0.2, p.air);
  out.armLZ = mix(out.armLZ, -0.75, p.air);
  out.armRZ = mix(out.armRZ, 0.75, p.air);

  // Weapon: the right arm points where you look (undoing the torso's lean).
  const aimX = Math.PI / 2 + p.pitch - out.torsoX;
  out.armRX = mix(out.armRX, aimX, p.aim);
  out.armRZ = mix(out.armRZ, -0.05, p.aim);
  out.elbowR = mix(out.elbowR, 0, p.aim);
  const support = p.aim * p.twoHanded;
  out.armLX = mix(out.armLX, aimX - 0.35, support);
  out.armLZ = mix(out.armLZ, 0.62, support);
  out.elbowL = mix(out.elbowL, 0.3, support);
  out.armRX += p.attack * 0.9;

  // Eating: the right hand goes to the mouth, with small chewing nods.
  const chew = Math.sin(p.time * 11);
  out.armRX = mix(out.armRX, 1.25 + chew * 0.05, p.eat);
  out.armRZ = mix(out.armRZ, -0.55, p.eat);
  out.elbowR = mix(out.elbowR, 1.55 + chew * 0.08, p.eat);
  out.headX += chew * 0.035 * p.eat;

  // Fusing: both hands work on the bench, taking turns.
  const work = Math.sin(p.time * 10);
  out.armLX = mix(out.armLX, 0.75 + work * 0.22, p.fuse);
  out.armRX = mix(out.armRX, 0.75 - work * 0.22, p.fuse);
  out.armLZ = mix(out.armLZ, 0.25, p.fuse);
  out.armRZ = mix(out.armRZ, -0.25, p.fuse);
  out.elbowL = mix(out.elbowL, 0.85 - work * 0.25, p.fuse);
  out.elbowR = mix(out.elbowR, 0.85 + work * 0.25, p.fuse);

  // Cheering: both arms up, waving, and a happy nod.
  const wave = Math.sin(p.time * 7);
  out.armLX = mix(out.armLX, 2.75 + wave * 0.12, p.cheer);
  out.armRX = mix(out.armRX, 2.75 - wave * 0.12, p.cheer);
  out.armLZ = mix(out.armLZ, -0.35 - wave * 0.12, p.cheer);
  out.armRZ = mix(out.armRZ, 0.35 - wave * 0.12, p.cheer);
  out.elbowL = mix(out.elbowL, 0.25, p.cheer);
  out.elbowR = mix(out.elbowR, 0.25, p.cheer);
  out.headX += Math.abs(wave) * 0.1 * p.cheer;

  // Hit: arms fly out for a moment.
  out.armLZ -= p.hit * 0.45;
  out.armRZ += p.hit * 0.45;

  // Knocked out: everything goes limp (the model tips the whole body over).
  if (p.down > 0) {
    const d = p.down;
    out.hipY = mix(out.hipY, RIG.HIP, d);
    out.torsoX = mix(out.torsoX, 0, d);
    out.torsoZ = mix(out.torsoZ, 0, d);
    out.headX = mix(out.headX, 0.15, d);
    out.headZ = mix(out.headZ, 0.4, d);
    out.armLX = mix(out.armLX, 0.1, d);
    out.armRX = mix(out.armRX, 0.1, d);
    out.armLZ = mix(out.armLZ, -1.2, d);
    out.armRZ = mix(out.armRZ, 1.5, d);
    out.elbowL = mix(out.elbowL, 0.5, d);
    out.elbowR = mix(out.elbowR, 0.2, d);
    out.thighL = mix(out.thighL, 0.1, d);
    out.thighR = mix(out.thighR, 0.45, d);
    out.kneeL = mix(out.kneeL, -0.1, d);
    out.kneeR = mix(out.kneeR, -0.8, d);
  }
  return out;
}
