import {
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  NormalBlending,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  type Object3D,
} from 'three';
import { ROBOT_STATE, type RobotKind } from '@overclock/shared';

/**
 * Phase 6: the four rogue mall robots, built from simple shapes like the
 * player figures (no model files to download, and they're all original
 * designs). Each model has a few named moving parts the RobotsView animates:
 * wheels and brushes, rotors, joints, and a status light that is
 * cyan (calm), amber (looking for you) or red (after you).
 */

export const STATE_COLOR = {
  calm: new Color('#3fe0ff'),
  alert: new Color('#ffb02e'),
  hunt: new Color('#ff3b3b'),
  stunned: new Color('#5c7cff'),
};

export function stateColor(state: number): Color {
  if (state === ROBOT_STATE.stunned) return STATE_COLOR.stunned;
  if (state === ROBOT_STATE.alert) return STATE_COLOR.alert;
  if (
    state === ROBOT_STATE.chase ||
    state === ROBOT_STATE.attack ||
    state === ROBOT_STATE.windup ||
    state === ROBOT_STATE.charge
  )
    return STATE_COLOR.hunt;
  return STATE_COLOR.calm;
}

const lambert = (color: string, emissive = '#000000') =>
  new MeshLambertMaterial({ color, emissive });
const glow = (color: string, opacity = 1) =>
  new MeshBasicMaterial({
    color,
    transparent: opacity < 1,
    opacity,
    blending: opacity < 1 ? AdditiveBlending : NormalBlending,
    depthWrite: opacity >= 1,
  });

/** Materials shared by every robot of a kind (only the status light is per robot). */
const MAT = {
  vacuumShell: lambert('#2b2f3a'),
  vacuumTop: lambert('#3d4352'),
  bumper: lambert('#11131a'),
  brush: lambert('#9aa3b5'),
  droneBody: lambert('#e9edf3'),
  droneDark: lambert('#2a2f3b'),
  rotor: new MeshBasicMaterial({
    color: '#cfd8e6',
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
    side: DoubleSide,
  }),
  lens: lambert('#0b0e14', '#203050'),
  plastic: lambert('#efe7dc'),
  plasticJoint: lambert('#d9cfc1'),
  stand: lambert('#7d8597'),
  mechPaint: lambert('#2f4a7a'),
  mechDark: lambert('#1a2233'),
  mechMetal: lambert('#8a93a6'),
  mechGlass: lambert('#0d1b2a', '#12355c'),
  mechYellow: lambert('#ffc93c', '#3a2a00'),
};

const GEO = {
  vacuumBody: new CylinderGeometry(0.32, 0.32, 0.1, 24),
  vacuumTop: new CylinderGeometry(0.24, 0.27, 0.05, 24),
  vacuumRing: new TorusGeometry(0.2, 0.018, 6, 24).rotateX(Math.PI / 2),
  vacuumBumper: new BoxGeometry(0.42, 0.06, 0.06),
  brushArm: new BoxGeometry(0.16, 0.01, 0.02),
  droneBody: new BoxGeometry(0.42, 0.14, 0.42),
  droneArm: new BoxGeometry(0.6, 0.04, 0.05),
  rotor: new CylinderGeometry(0.17, 0.17, 0.01, 16),
  motor: new CylinderGeometry(0.04, 0.04, 0.06, 8),
  lens: new SphereGeometry(0.07, 12, 8),
  // Spotlight cone, tip at the origin, opening along -Y (rotated to point forward-down later).
  spot: new ConeGeometry(1.6, 4.6, 20, 1, true).translate(0, -2.3, 0),
  headEgg: new SphereGeometry(0.13, 16, 12).scale(1, 1.25, 1),
  neck: new CylinderGeometry(0.045, 0.05, 0.1, 8),
  chest: new CapsuleGeometry(0.17, 0.28, 4, 10),
  hips: new BoxGeometry(0.3, 0.16, 0.18),
  limbUpper: new CapsuleGeometry(0.055, 0.28, 3, 8).translate(0, -0.19, 0),
  limbLower: new CapsuleGeometry(0.045, 0.28, 3, 8).translate(0, -0.19, 0),
  legUpper: new CapsuleGeometry(0.07, 0.34, 3, 8).translate(0, -0.22, 0),
  legLower: new CapsuleGeometry(0.06, 0.34, 3, 8).translate(0, -0.22, 0),
  foot: new BoxGeometry(0.1, 0.06, 0.22),
  jointBall: new SphereGeometry(0.06, 8, 6),
  mechTorso: new BoxGeometry(1.5, 1.1, 1.0),
  mechHips: new BoxGeometry(1.0, 0.35, 0.7),
  mechThigh: new BoxGeometry(0.34, 0.75, 0.4).translate(0, -0.37, 0),
  mechShin: new BoxGeometry(0.3, 0.75, 0.36).translate(0, -0.37, 0),
  mechFoot: new BoxGeometry(0.45, 0.16, 0.7),
  mechShoulder: new BoxGeometry(0.5, 0.42, 0.62),
  mechArm: new BoxGeometry(0.28, 0.75, 0.3).translate(0, -0.37, 0),
  mechFist: new BoxGeometry(0.42, 0.42, 0.42),
  mechCockpit: new BoxGeometry(0.7, 0.35, 0.08),
  mechLightBar: new BoxGeometry(0.9, 0.1, 0.12),
  mechBadge: new BoxGeometry(0.9, 0.24, 0.02),
};

/** The parts a model shows and moves. */
export interface RobotParts {
  readonly root: Group;
  readonly body: Group;
  /** Per-robot status light material (color follows the state). */
  readonly light: MeshBasicMaterial;
  /** Spinning bits (brushes, rotors). */
  readonly spinners: Object3D[];
  /** Mannequin / Mech joints, by name. */
  readonly joints: Record<string, Object3D>;
  /** Drone spotlight cone material (opacity and color change). */
  readonly spot?: MeshBasicMaterial;
  readonly dispose: () => void;
}

export function buildRobot(kind: RobotKind): RobotParts {
  switch (kind) {
    case 'vacuum':
      return buildVacuum();
    case 'drone':
      return buildDrone();
    case 'mannequin':
      return buildMannequin();
    case 'mech':
      return buildMech();
    case 'janitor':
      return buildJanitor();
  }
}

function mesh(
  geo: ConstructorParameters<typeof Mesh>[0],
  mat: ConstructorParameters<typeof Mesh>[1],
): Mesh {
  const m = new Mesh(geo, mat);
  // Only used by the High preset's shadow light. See-through parts don't cast.
  m.castShadow = !Array.isArray(mat) && mat?.transparent !== true;
  m.receiveShadow = false;
  return m;
}

/** A round robot vacuum gone rogue: low disc, bumper, two spinning side brushes, a light ring. */
function buildVacuum(): RobotParts {
  const root = new Group();
  const body = new Group();
  root.add(body);
  const light = glow('#3fe0ff');
  const shell = mesh(GEO.vacuumBody, MAT.vacuumShell);
  shell.position.y = 0.08;
  const top = mesh(GEO.vacuumTop, MAT.vacuumTop);
  top.position.y = 0.155;
  const ring = mesh(GEO.vacuumRing, light);
  ring.position.y = 0.185;
  const bumper = mesh(GEO.vacuumBumper, MAT.bumper);
  bumper.position.set(0, 0.07, -0.28);
  body.add(shell, top, ring, bumper);
  const spinners: Object3D[] = [];
  for (const side of [-1, 1]) {
    const brush = new Group();
    brush.position.set(side * 0.22, 0.03, -0.2);
    for (let i = 0; i < 3; i++) {
      const arm = mesh(GEO.brushArm, MAT.brush);
      arm.position.x = 0.07;
      const pivot = new Group();
      pivot.rotation.y = (i * Math.PI * 2) / 3;
      pivot.add(arm);
      brush.add(pivot);
    }
    body.add(brush);
    spinners.push(brush);
  }
  return { root, body, light, spinners, joints: {}, dispose: () => light.dispose() };
}

/** A security quadcopter: white body, four rotors, a camera eye and a spotlight cone. */
function buildDrone(): RobotParts {
  const root = new Group();
  const body = new Group();
  root.add(body);
  const light = glow('#3fe0ff');
  body.add(mesh(GEO.droneBody, MAT.droneBody));
  const belly = mesh(GEO.droneBody, MAT.droneDark);
  belly.scale.set(0.8, 0.5, 0.8);
  belly.position.y = -0.09;
  body.add(belly);
  const spinners: Object3D[] = [];
  for (const angle of [Math.PI / 4, -Math.PI / 4]) {
    const arm = mesh(GEO.droneArm, MAT.droneDark);
    arm.rotation.y = angle;
    arm.scale.x = 1.4;
    body.add(arm);
  }
  for (const [x, z] of [
    [0.3, 0.3],
    [-0.3, 0.3],
    [0.3, -0.3],
    [-0.3, -0.3],
  ] as const) {
    const motor = mesh(GEO.motor, MAT.droneDark);
    motor.position.set(x, 0.05, z);
    const rotor = mesh(GEO.rotor, MAT.rotor);
    rotor.position.set(x, 0.09, z);
    body.add(motor, rotor);
    spinners.push(rotor);
  }
  const lens = mesh(GEO.lens, MAT.lens);
  lens.position.set(0, -0.08, -0.2);
  const led = mesh(new SphereGeometry(0.035, 8, 6), light);
  led.position.set(0, 0.09, -0.18);
  body.add(lens, led);
  // The spotlight: a see-through cone pointing forward and down (≈35°).
  const spot = new MeshBasicMaterial({
    color: '#fff3c4',
    transparent: true,
    opacity: 0.09,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
  });
  const cone = mesh(GEO.spot, spot);
  cone.position.set(0, -0.1, -0.2);
  cone.rotation.x = Math.PI / 2 - 0.62;
  cone.renderOrder = 5;
  body.add(cone);
  return {
    root,
    body,
    light,
    spinners,
    joints: {},
    spot,
    dispose: () => {
      light.dispose();
      spot.dispose();
      led.geometry.dispose();
    },
  };
}

/** A faceless store mannequin. Its joints are posed by the RobotsView. */
function buildMannequin(): RobotParts {
  const root = new Group();
  const body = new Group();
  root.add(body);
  // A very faint red glow in the head seam: you only notice it when it's close.
  const light = glow('#3fe0ff');
  const hips = new Group();
  hips.position.y = 0.95;
  body.add(hips);
  hips.add(mesh(GEO.hips, MAT.plastic));
  const torso = new Group();
  torso.position.y = 0.08;
  hips.add(torso);
  const chest = mesh(GEO.chest, MAT.plastic);
  chest.position.y = 0.3;
  torso.add(chest);
  const neck = mesh(GEO.neck, MAT.plasticJoint);
  neck.position.y = 0.6;
  const head = new Group();
  head.position.y = 0.66;
  const egg = mesh(GEO.headEgg, MAT.plastic);
  egg.position.y = 0.14;
  const seam = mesh(new TorusGeometry(0.105, 0.006, 4, 20).rotateX(Math.PI / 2), light);
  seam.position.y = 0.14;
  seam.scale.set(1, 1, 1.05);
  head.add(egg, seam);
  torso.add(neck, head);
  const joints: Record<string, Object3D> = { hips, torso, head };
  for (const side of [-1, 1] as const) {
    const name = side < 0 ? 'L' : 'R';
    const shoulder = new Group();
    shoulder.position.set(side * 0.22, 0.48, 0);
    const upper = mesh(GEO.limbUpper, MAT.plastic);
    const elbow = new Group();
    elbow.position.y = -0.38;
    elbow.add(mesh(GEO.jointBall, MAT.plasticJoint), mesh(GEO.limbLower, MAT.plastic));
    shoulder.add(mesh(GEO.jointBall, MAT.plasticJoint), upper, elbow);
    torso.add(shoulder);
    joints[`shoulder${name}`] = shoulder;
    joints[`elbow${name}`] = elbow;

    const hip = new Group();
    hip.position.set(side * 0.1, -0.06, 0);
    const thigh = mesh(GEO.legUpper, MAT.plastic);
    const knee = new Group();
    knee.position.y = -0.44;
    const shin = mesh(GEO.legLower, MAT.plastic);
    const foot = mesh(GEO.foot, MAT.plasticJoint);
    foot.position.set(0, -0.44, -0.05);
    knee.add(mesh(GEO.jointBall, MAT.plasticJoint), shin, foot);
    hip.add(thigh, knee);
    hips.add(hip);
    joints[`hip${name}`] = hip;
    joints[`knee${name}`] = knee;
  }
  return {
    root,
    body,
    light,
    spinners: [],
    joints,
    dispose: () => {
      light.dispose();
      seam.geometry.dispose();
    },
  };
}

/** The Mall Cop Mech: a 3 m security walker with a light bar and a big badge. */
function buildMech(): RobotParts {
  const root = new Group();
  const body = new Group();
  root.add(body);
  const light = glow('#3fe0ff');
  const hips = new Group();
  hips.position.y = 1.55;
  body.add(hips);
  hips.add(mesh(GEO.mechHips, MAT.mechDark));
  const torso = new Group();
  torso.position.y = 0.2;
  hips.add(torso);
  const chest = mesh(GEO.mechTorso, MAT.mechPaint);
  chest.position.y = 0.55;
  const cockpit = mesh(GEO.mechCockpit, MAT.mechGlass);
  cockpit.position.set(0, 0.85, -0.52);
  const bar = mesh(GEO.mechLightBar, light);
  bar.position.set(0, 1.15, -0.2);
  const badgeTex = badgeTexture();
  const badgeMat = new MeshBasicMaterial({ map: badgeTex, transparent: true });
  const badge = mesh(GEO.mechBadge, badgeMat);
  badge.position.set(0, 0.45, -0.51);
  const stripe = mesh(GEO.mechBadge, MAT.mechYellow);
  stripe.scale.set(1.6, 0.25, 1);
  stripe.position.set(0, 0.15, -0.51);
  torso.add(chest, cockpit, bar, badge, stripe);
  const joints: Record<string, Object3D> = { hips, torso };
  for (const side of [-1, 1] as const) {
    const name = side < 0 ? 'L' : 'R';
    const shoulder = new Group();
    shoulder.position.set(side * 0.98, 0.85, 0);
    shoulder.add(mesh(GEO.mechShoulder, MAT.mechDark));
    const arm = mesh(GEO.mechArm, MAT.mechMetal);
    arm.position.y = -0.1;
    const fist = mesh(GEO.mechFist, MAT.mechDark);
    fist.position.y = -0.95;
    shoulder.add(arm, fist);
    torso.add(shoulder);
    joints[`shoulder${name}`] = shoulder;

    const hip = new Group();
    hip.position.set(side * 0.36, -0.12, 0);
    const knee = new Group();
    knee.position.y = -0.74;
    const foot = mesh(GEO.mechFoot, MAT.mechDark);
    foot.position.set(0, -0.78, -0.08);
    knee.add(mesh(GEO.mechShin, MAT.mechMetal), foot);
    hip.add(mesh(GEO.mechThigh, MAT.mechPaint), knee);
    hips.add(hip);
    joints[`hip${name}`] = hip;
    joints[`knee${name}`] = knee;
  }
  return {
    root,
    body,
    light,
    spinners: [],
    joints,
    dispose: () => {
      light.dispose();
      badgeMat.dispose();
      badgeTex.dispose();
    },
  };
}

/**
 * The Janitor Unit (Phase 8): a floor-scrubbing machine that grew arms. A wide
 * base with two spinning brushes, a water tank for a chest, a bucket on its
 * back, one arm that is a mop and one with a soap nozzle, and a single eye.
 */
function buildJanitor(): RobotParts {
  const root = new Group();
  const body = new Group();
  root.add(body);
  const light = glow('#3fe0ff');
  const owned: { dispose(): void }[] = [light];
  const own = <T extends { dispose(): void }>(thing: T): T => {
    owned.push(thing);
    return thing;
  };
  const paint = own(new MeshLambertMaterial({ color: '#f2a33a' }));
  const teal = own(new MeshLambertMaterial({ color: '#2d7f8f' }));
  const dark = own(new MeshLambertMaterial({ color: '#22262f' }));
  const steel = own(new MeshLambertMaterial({ color: '#b9c0cc' }));
  const rope = own(new MeshLambertMaterial({ color: '#dfe6ea' }));
  const water = own(new MeshBasicMaterial({ color: '#7fe3ff', transparent: true, opacity: 0.55 }));
  const part = (
    parent: Object3D,
    geometry: ConstructorParameters<typeof Mesh>[0],
    material: ConstructorParameters<typeof Mesh>[1],
    x: number,
    y: number,
    z: number,
  ): Mesh => {
    const m = mesh(own(geometry as { dispose(): void } & typeof geometry), material);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  // The scrubber base.
  part(body, new BoxGeometry(1.9, 0.55, 1.7), paint, 0, 0.5, 0);
  part(body, new BoxGeometry(2.0, 0.14, 1.8), dark, 0, 0.27, 0);
  part(body, new BoxGeometry(1.5, 0.12, 0.04), MAT.mechYellow, 0, 0.62, -0.87);
  const spinners: Object3D[] = [];
  for (const side of [-1, 1]) {
    const brush = new Group();
    brush.position.set(side * 0.55, 0.12, -0.75);
    part(brush, new CylinderGeometry(0.5, 0.56, 0.16, 18), teal, 0, 0, 0);
    for (let i = 0; i < 6; i++) {
      const bristle = part(brush, new BoxGeometry(0.5, 0.05, 0.08), rope, 0, -0.06, 0);
      bristle.rotation.y = (i * Math.PI) / 3;
      bristle.position.set(
        Math.cos((i * Math.PI) / 3) * 0.32,
        -0.06,
        -Math.sin((i * Math.PI) / 3) * 0.32,
      );
    }
    body.add(brush);
    spinners.push(brush);
  }
  for (const x of [-0.9, 0.9]) {
    const wheel = part(body, new CylinderGeometry(0.3, 0.3, 0.2, 16), dark, x, 0.3, 0.55);
    wheel.rotation.z = Math.PI / 2;
  }

  // Upper body: a tank you can see the water in.
  const torso = new Group();
  torso.position.y = 0.8;
  body.add(torso);
  part(torso, new CylinderGeometry(0.3, 0.45, 0.3, 14), dark, 0, 0.1, 0);
  part(torso, new BoxGeometry(1.3, 1.0, 0.9), teal, 0, 0.75, 0);
  part(torso, new BoxGeometry(0.8, 0.6, 0.06), water, 0, 0.72, -0.46);
  part(torso, new BoxGeometry(0.92, 0.72, 0.04), dark, 0, 0.72, -0.44);
  part(torso, new BoxGeometry(1.4, 0.12, 1.0), paint, 0, 1.28, 0);
  // Bucket on its back.
  part(torso, new CylinderGeometry(0.36, 0.28, 0.55, 16), MAT.mechYellow, 0, 0.85, 0.68);

  // Head: a dome with one big eye that shows its mood, and a warning lamp.
  const head = new Group();
  head.position.y = 1.36;
  torso.add(head);
  part(head, new CylinderGeometry(0.18, 0.22, 0.14, 12), dark, 0, 0.05, 0);
  part(head, new SphereGeometry(0.42, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), steel, 0, 0.12, 0);
  part(head, new CylinderGeometry(0.43, 0.43, 0.16, 18), paint, 0, 0.1, 0);
  const eye = part(head, new CylinderGeometry(0.15, 0.15, 0.08, 18), light, 0, 0.27, -0.41);
  eye.rotation.x = Math.PI / 2 - 0.25;
  part(head, new CylinderGeometry(0.08, 0.1, 0.16, 10), light, 0, 0.6, 0.02);

  const joints: Record<string, Object3D> = { torso, head };
  // Right arm: the mop. Left arm: the soap nozzle.
  for (const side of [-1, 1] as const) {
    const shoulder = new Group();
    shoulder.position.set(side * 0.82, 1.05, 0);
    part(shoulder, new SphereGeometry(0.24, 12, 10), dark, 0, 0, 0);
    part(shoulder, new CylinderGeometry(0.12, 0.12, 0.75, 10), steel, 0, -0.42, 0);
    if (side === 1) {
      part(shoulder, new CylinderGeometry(0.05, 0.05, 2.1, 8), MAT.mechYellow, 0, -1.05, -0.05);
      part(shoulder, new BoxGeometry(0.9, 0.12, 0.2), dark, 0, -2.05, -0.05);
      for (let i = 0; i < 9; i++) {
        const strand = part(
          shoulder,
          new BoxGeometry(0.09, 0.42, 0.16),
          rope,
          -0.4 + i * 0.1,
          -2.28,
          -0.05,
        );
        strand.rotation.z = (i - 4) * 0.06;
      }
    } else {
      part(shoulder, new BoxGeometry(0.34, 0.36, 0.34), paint, 0, -0.95, 0);
      part(shoulder, new CylinderGeometry(0.1, 0.16, 0.4, 12), dark, 0, -1.3, 0);
      part(shoulder, new SphereGeometry(0.1, 10, 8), water, 0, -1.52, 0);
    }
    torso.add(shoulder);
    joints[side === 1 ? 'mop' : 'nozzle'] = shoulder;
  }
  return {
    root,
    body,
    light,
    spinners,
    joints,
    dispose: () => {
      for (const thing of owned) thing.dispose();
    },
  };
}

/** "MALL SECURITY" lettering, drawn once on a small canvas. */
function badgeTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#10182a';
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = '#ffc93c';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 248, 56);
  ctx.fillStyle = '#ffc93c';
  ctx.font = '800 30px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('MALL SECURITY', 128, 34);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/**
 * Mannequin poses (joint angles in radians). The server picks a new one each
 * time you look back at it, so it's never standing the way you left it.
 */
export const MANNEQUIN_POSES: readonly Record<string, [number, number, number]>[] = [
  // (x > 0 swings forward; z < 0 lifts the LEFT arm out, z > 0 the right; knees bend with x < 0.)
  // 0: display pose, hand on hip
  { shoulderL: [0, 0, -0.25], elbowL: [0.4, 0, 0], shoulderR: [0, 0, 0.9], elbowR: [0, 0, -1.8] },
  // 1: reaching toward you
  {
    shoulderL: [1.5, 0, 0.1],
    shoulderR: [1.4, 0, -0.1],
    elbowL: [0.1, 0, 0],
    elbowR: [0.2, 0, 0],
    hipL: [0.5, 0, 0],
    kneeL: [-0.6, 0, 0],
    hipR: [-0.3, 0, 0],
    head: [0.2, 0, 0],
  },
  // 2: mid-step, head tilted
  {
    hipL: [0.6, 0, 0],
    kneeL: [-0.4, 0, 0],
    hipR: [-0.4, 0, 0],
    kneeR: [-0.5, 0, 0],
    shoulderL: [-0.6, 0, 0.1],
    shoulderR: [0.6, 0, -0.1],
    head: [0, 0, 0.45],
  },
  // 3: crouched, about to pounce
  {
    hips: [-0.35, 0, 0],
    hipL: [1.1, 0, 0],
    kneeL: [-1.6, 0, 0],
    hipR: [0.9, 0, 0],
    kneeR: [-1.5, 0, 0],
    shoulderL: [0.8, 0, -0.3],
    shoulderR: [0.9, 0, 0.3],
    torso: [-0.3, 0, 0],
    head: [-0.4, 0, 0],
  },
  // 4: arms wide, head turned
  {
    shoulderL: [0, 0, -1.3],
    shoulderR: [0, 0, 1.3],
    elbowL: [0, 0, -0.4],
    elbowR: [0, 0, 0.4],
    head: [0, 0.9, 0],
  },
];
