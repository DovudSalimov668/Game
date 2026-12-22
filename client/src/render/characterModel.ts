import {
  AdditiveBlending,
  Color,
  CapsuleGeometry,
  ConeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  SphereGeometry,
  type BufferGeometry,
  type Material,
  type Object3D,
} from 'three';
import {
  EQUIP_SLOTS,
  MOVEMENT,
  weaponBehavior,
  type Appearance,
  type EquipSlot,
  type GearView,
} from '@overclock/shared';
import { createFaceMaterial, FACE_GEOMETRY, faceTexture, type FaceMood } from './characterFace';
import {
  BODY_PARTS,
  buildCharacterGeometry,
  disposeCharacterGeometry,
  RIG,
  type BodyPart,
  type CharacterGeometry,
} from './characterGeometry';
import { computePose, createPose } from './characterPose';
import { ITEM_MATERIAL, itemGeometry } from './worldItems';

/**
 * A player's character: the customized figure (Phase 7), the gear they wear
 * (Phase 5) and their animation.
 *
 * Three files share the work: characterGeometry.ts knows the shapes,
 * characterPose.ts the joint angles, characterFace.ts the face. This class owns
 * the scene objects and decides what's happening right now (walking, eating...).
 */
const SHARED = {
  shield: new CapsuleGeometry(0.5, 0.9, 4, 16),
  flame: new ConeGeometry(0.12, 0.5, 10).rotateX(Math.PI),
  emp: new SphereGeometry(0.48, 12, 9),
};
/** One material for every body part of every character: the colors are in the vertices. */
const BODY = new MeshLambertMaterial({ vertexColors: true, emissive: '#0b0c12' });
/** Quantum (tier 5) gear glows a warm orange. */
const QUANTUM = new MeshLambertMaterial({ vertexColors: true, emissive: '#7a4a00' });
const glow = (color: string, opacity: number, wireframe = false) =>
  new MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    blending: AdditiveBlending,
    depthWrite: false,
    wireframe,
  });
const PROTECT = glow('#7cf9ff', 0.18);
const FLAME = glow('#ffb347', 0.85);
const EMP = glow('#4dabff', 0.5, true);

/** How big each slot's model is (radius of its bounding sphere, m). */
const GEAR_SIZE = { head: 0.25, chest: 0.25, legs: 0.13, back: 0.3, gadget: 0.08 } as const;

/** Moves `value` toward `target`; `rate` is about how many times per second it gets there. */
const ease = (value: number, target: number, rate: number, dt: number) =>
  value + (target - value) * Math.min(1, dt * rate);

export class CharacterModel {
  readonly root = new Group();
  /** Scaled by the height slider. Gear and effects are inside, so they fit too. */
  private readonly figure = new Group();
  private readonly parts: Record<BodyPart, Mesh>;
  private readonly face: Mesh<BufferGeometry, MeshLambertMaterial>;
  private readonly shield: Mesh;
  private readonly flame: Mesh;
  private readonly empSpark: Mesh;

  private appearance: Appearance;
  private shape: CharacterGeometry;
  private shapeKey = '';
  private gearView: GearView = {};
  /** Gear meshes by slot ("legs" has two: one per leg). */
  private readonly gear = new Map<EquipSlot, Object3D[]>();
  /** RGB-Lit items get their own material whose glow cycles through the rainbow. */
  private rgbMaterial: MeshLambertMaterial | null = null;

  private readonly pose = createPose();
  private time = Math.random() * 10; // so a crowd doesn't breathe in sync
  private walkPhase = 0;
  private moving = 0;
  private crouchAmount = 0;
  private airAmount = 0;
  private eatAmount = 0;
  private fuseAmount = 0;
  private aimAmount = 0;
  private supportAmount = 0;
  private downAmount = 0;
  private swingT = 1;
  private hitAmount = 0;
  private nextBlink = 2 + Math.random() * 3;
  private mood: FaceMood = 'open';

  /** Eating or drinking: the right hand goes to the mouth (Phase 3). */
  using = false;
  /** Working at a Fusion Workbench (Phase 7). */
  fusing = false;
  /** Feet on the floor. False = jump pose (Phase 7). */
  grounded = true;
  /** Phase 5: which weapon slot is in the hand. */
  held: 0 | 1 = 0;
  /** Phase 5: knocked out (lies on the floor until the respawn). */
  dead = false;
  /** Phase 5: spawn protection shimmer. */
  protectedNow = false;
  /** Phase 5: hover pack firing. */
  hovering = false;
  /** Phase 5: hit by an EMP. */
  emp = false;

  constructor(appearance: Appearance) {
    this.appearance = appearance;
    this.shape = buildCharacterGeometry(appearance);
    const parts = {} as Record<BodyPart, Mesh>;
    for (const part of BODY_PARTS) parts[part] = new Mesh(this.shape[part], BODY);
    this.parts = parts;
    this.face = new Mesh(
      FACE_GEOMETRY,
      createFaceMaterial(faceTexture(appearance.eyes, appearance.mouth, 'open')),
    );

    // The skeleton: each part hangs from its parent's joint.
    this.root.rotation.order = 'YXZ'; // turn first, THEN tip over when knocked out
    this.root.add(this.figure);
    this.figure.add(parts.torso, parts.thighL, parts.thighR);
    parts.torso.add(parts.head, parts.upperArmL, parts.upperArmR);
    parts.head.position.y = RIG.HEAD_Y;
    parts.head.add(this.face);
    for (const side of ['L', 'R'] as const) {
      const forearm = parts[`forearm${side}`];
      const shin = parts[`shin${side}`];
      parts[`upperArm${side}`].add(forearm);
      parts[`thigh${side}`].add(shin);
      forearm.position.y = -RIG.UPPER_ARM;
      shin.position.y = -RIG.THIGH;
    }

    this.shield = this.effect(SHARED.shield, PROTECT, this.figure, 0, 0.9, 0);
    this.flame = this.effect(SHARED.flame, FLAME, parts.torso, 0, 0.02, 0.3);
    this.empSpark = this.effect(SHARED.emp, EMP, parts.torso, 0, 0.45, 0);
    this.refreshShape();
  }

  private effect(
    geometry: BufferGeometry,
    material: Material,
    parent: Object3D,
    x: number,
    y: number,
    z: number,
  ): Mesh {
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.visible = false;
    parent.add(mesh);
    return mesh;
  }

  // ------------------------------------------------------------- looks --

  /** New clothes, hair or body. Cheap when nothing changed. */
  setAppearance(appearance: Appearance): void {
    this.appearance = appearance;
    this.refreshShape();
  }

  /** The height slider's value: the name tag has to float above tall people too. */
  get height(): number {
    return this.appearance.height;
  }

  /** Swing (melee) or recoil (guns): plays once. */
  attack(): void {
    this.swingT = 0;
  }

  /** Flinch: plays once when damage arrives. */
  hit(): void {
    this.hitAmount = 1;
  }

  /** The visible gear changed. Cheap when nothing really did (compares a key). */
  setGear(gear: GearView): void {
    this.gearView = gear;
    this.refreshShape();
  }

  /**
   * Rebuilds the body and the gear on it if something visible changed. They go
   * together: a helmet takes off the hat, a hover pack takes off the backpack,
   * and a bulky chest moves the armor plate forward.
   */
  private refreshShape(): void {
    const key = JSON.stringify([this.appearance, this.gearView]);
    if (key === this.shapeKey) return;
    this.shapeKey = key;

    const old = this.shape;
    this.shape = buildCharacterGeometry(this.appearance, {
      helmet: this.gearView.head !== undefined,
      hideBag: this.gearView.back !== undefined,
    });
    for (const part of BODY_PARTS) this.parts[part].geometry = this.shape[part];
    disposeCharacterGeometry(old);

    const { shoulderX, hipX } = this.shape;
    this.parts.upperArmL.position.set(-shoulderX, RIG.SHOULDER_Y, 0);
    this.parts.upperArmR.position.set(shoulderX, RIG.SHOULDER_Y, 0);
    this.parts.thighL.position.x = -hipX;
    this.parts.thighR.position.x = hipX;
    this.figure.scale.setScalar(this.appearance.height);
    this.setMood(this.mood);

    for (const meshes of this.gear.values()) for (const m of meshes) m.removeFromParent();
    this.gear.clear();
    for (const slot of EQUIP_SLOTS) this.wear(slot);
    this.updateHeldVisibility();
  }

  private wear(slot: EquipSlot): void {
    const piece = this.gearView[slot];
    if (!piece) return;
    const material = this.materialFor(piece.tier, piece.rgb === true);
    const geometry = itemGeometry(piece.defId);
    const { torso, head, shinL, shinR, forearmR } = this.parts;
    const { chestDepth, shoulderX } = this.shape;
    const fit = (parent: Object3D, size: number, x: number, y: number, z: number) =>
      this.fitted(geometry, material, size, parent, x, y, z);
    const meshes: Object3D[] = [];
    switch (slot) {
      case 'head':
        meshes.push(fit(head, GEAR_SIZE.head, 0, 0.1, 0));
        break;
      case 'chest':
        meshes.push(fit(torso, GEAR_SIZE.chest, 0, 0.32, -chestDepth - 0.03));
        break;
      case 'legs':
        for (const shin of [shinL, shinR]) meshes.push(fit(shin, GEAR_SIZE.legs, 0, -0.16, -0.06));
        break;
      case 'back':
        meshes.push(fit(torso, GEAR_SIZE.back, 0, 0.36, chestDepth + 0.13));
        break;
      case 'gadget1':
      case 'gadget2': {
        const side = slot === 'gadget1' ? -1 : 1;
        meshes.push(fit(torso, GEAR_SIZE.gadget, side * (shoulderX - 0.06), 0.05, -0.1));
        break;
      }
      case 'weapon1':
      case 'weapon2': {
        // Built twice: in the hand, and slung on the back. `held` picks which shows.
        const hand = this.weaponMesh(geometry, material, 0.36);
        hand.position.set(0, -RIG.FOREARM - 0.12, 0);
        forearmR.add(hand);
        const slung = this.weaponMesh(geometry, material, 0.3);
        const side = slot === 'weapon1' ? -1 : 1;
        const bag = this.appearance.bag === 'backpack' ? 0.16 : 0.04;
        slung.position.set(side * 0.13, 0.36, chestDepth + bag);
        slung.rotation.z = side * -0.6;
        torso.add(slung);
        meshes.push(hand, slung);
        break;
      }
    }
    this.gear.set(slot, meshes);
  }

  private materialFor(tier: number, rgb: boolean): Material {
    if (rgb) {
      this.rgbMaterial ??= new MeshLambertMaterial({ vertexColors: true, emissive: '#ff0000' });
      return this.rgbMaterial;
    }
    return tier >= 5 ? QUANTUM : ITEM_MATERIAL;
  }

  /** A gear mesh scaled to `size` and centered at (x, y, z) on `parent`. */
  private fitted(
    geometry: BufferGeometry,
    material: Material,
    size: number,
    parent: Object3D,
    x: number,
    y: number,
    z: number,
  ): Mesh {
    const mesh = new Mesh(geometry, material);
    const sphere = geometry.boundingSphere!;
    const scale = size / Math.max(0.01, sphere.radius);
    mesh.scale.setScalar(scale);
    mesh.position.set(
      x - sphere.center.x * scale,
      y - sphere.center.y * scale,
      z - sphere.center.z * scale,
    );
    parent.add(mesh);
    return mesh;
  }

  /**
   * A weapon whose longest side points along the arm, so a rifle sticks out
   * forward when the arm is raised.
   */
  private weaponMesh(geometry: BufferGeometry, material: Material, size: number): Group {
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    const sx = box.max.x - box.min.x;
    const sy = box.max.y - box.min.y;
    const sz = box.max.z - box.min.z;
    const mesh = new Mesh(geometry, material);
    const longest = Math.max(sx, sy, sz, 0.01);
    const s = (size * 2) / longest;
    mesh.scale.setScalar(s);
    mesh.position.set(
      (-(box.max.x + box.min.x) / 2) * s,
      (-(box.max.y + box.min.y) / 2) * s,
      (-(box.max.z + box.min.z) / 2) * s,
    );
    const group = new Group();
    group.add(mesh);
    if (longest === sx) group.rotation.z = Math.PI / 2;
    else if (longest === sz) group.rotation.x = Math.PI / 2;
    return group;
  }

  /**
   * The weapon in the hand: the selected slot, or the other one if the
   * selected slot is empty (the same rule as the server). The rest hang on the back.
   */
  private activeWeaponSlot(): 'weapon1' | 'weapon2' | null {
    const has1 = this.gear.has('weapon1');
    const has2 = this.gear.has('weapon2');
    if (this.held === 0) return has1 ? 'weapon1' : has2 ? 'weapon2' : null;
    return has2 ? 'weapon2' : has1 ? 'weapon1' : null;
  }

  private updateHeldVisibility(): void {
    const active = this.activeWeaponSlot();
    for (const slot of ['weapon1', 'weapon2'] as const) {
      const meshes = this.gear.get(slot);
      if (!meshes) continue;
      // Busy hands (eating, fusing) put the weapon away for a moment.
      const inHand = slot === active && !this.using && !this.fusing;
      meshes[0]!.visible = inHand;
      meshes[1]!.visible = !inHand;
    }
  }

  // --------------------------------------------------------- animation --

  private setMood(mood: FaceMood): void {
    this.mood = mood;
    this.face.material.map = faceTexture(this.appearance.eyes, this.appearance.mouth, mood);
  }

  /** Blinks every few seconds for a tenth of a second; X eyes when knocked out. */
  private updateFace(): void {
    if (this.time > this.nextBlink + 0.12) this.nextBlink = this.time + 2 + Math.random() * 4;
    const mood = this.dead ? 'out' : this.time > this.nextBlink ? 'closed' : 'open';
    if (mood !== this.mood) this.setMood(mood);
  }

  /** Places the model and animates it. `speed` (m/s) drives the walk cycle. */
  update(
    x: number,
    y: number,
    z: number,
    yaw: number,
    pitch: number,
    crouching: boolean,
    speed: number,
    dt: number,
  ): void {
    this.time += dt;
    this.updateHeldVisibility();
    this.updateFace();

    // Fade every "amount" toward what's happening now; computePose() blends them.
    const weapon = this.activeWeaponSlot();
    const busy = this.using || this.fusing;
    const aiming = weapon !== null && !busy;
    const gun =
      weapon !== null && weaponBehavior(this.gearView[weapon]?.defId ?? '')?.mode !== 'melee';
    this.moving = ease(this.moving, Math.min(speed / MOVEMENT.WALK_SPEED, 1.6), 12, dt);
    this.crouchAmount = ease(this.crouchAmount, crouching ? 1 : 0, 12, dt);
    this.airAmount = ease(this.airAmount, this.grounded ? 0 : 1, 10, dt);
    this.eatAmount = ease(this.eatAmount, this.using ? 1 : 0, 10, dt);
    this.fuseAmount = ease(this.fuseAmount, this.fusing ? 1 : 0, 8, dt);
    this.aimAmount = ease(this.aimAmount, aiming ? 1 : 0, 10, dt);
    this.supportAmount = ease(this.supportAmount, gun ? 1 : 0, 10, dt);
    this.hitAmount = Math.max(0, this.hitAmount - dt * 4);
    this.swingT = Math.min(1, this.swingT + dt * 4);
    // Falling over takes a moment; after a respawn you simply stand again.
    this.downAmount = this.dead ? ease(this.downAmount, 1, 6, dt) : 0;
    // Legs swing faster the faster you go, so the feet don't slide.
    this.walkPhase = (this.walkPhase + dt * (1.5 + speed * 2.3)) % (Math.PI * 2);

    const pose = computePose(
      {
        time: this.time,
        walkPhase: this.walkPhase,
        moving: this.moving,
        crouch: this.crouchAmount,
        air: this.airAmount,
        eat: this.eatAmount,
        fuse: this.fuseAmount,
        aim: this.aimAmount,
        twoHanded: this.supportAmount,
        attack: Math.sin(this.swingT * Math.PI),
        hit: this.hitAmount,
        down: this.downAmount,
        pitch,
      },
      this.pose,
    );
    const p = this.parts;
    p.torso.position.y = pose.hipY;
    p.thighL.position.y = pose.hipY;
    p.thighR.position.y = pose.hipY;
    p.torso.rotation.set(pose.torsoX, 0, pose.torsoZ);
    p.head.rotation.set(pose.headX, 0, pose.headZ);
    p.upperArmL.rotation.set(pose.armLX, 0, pose.armLZ);
    p.upperArmR.rotation.set(pose.armRX, 0, pose.armRZ);
    p.forearmL.rotation.x = pose.elbowL;
    p.forearmR.rotation.x = pose.elbowR;
    p.thighL.rotation.x = pose.thighL;
    p.thighR.rotation.x = pose.thighR;
    p.shinL.rotation.x = pose.kneeL;
    p.shinR.rotation.x = pose.kneeR;

    // Knocked out: tip over backwards, and lie ON the floor instead of in it.
    this.root.position.set(x, y + this.downAmount * 0.17, z);
    this.root.rotation.set((this.downAmount * Math.PI) / 2, yaw, 0);
    this.updateEffects();
  }

  private updateEffects(): void {
    this.shield.visible = this.protectedNow && !this.dead;
    if (this.shield.visible) PROTECT.opacity = 0.12 + Math.sin(this.time * 8) * 0.06;
    this.flame.visible = this.hovering && !this.dead;
    if (this.flame.visible) this.flame.scale.y = 0.8 + Math.random() * 0.5;
    this.empSpark.visible = this.emp && !this.dead;
    if (this.empSpark.visible) this.empSpark.rotation.set(this.time * 7, this.time * 5, 0);
    if (this.rgbMaterial)
      this.rgbMaterial.emissive.copy(RAINBOW.setHSL((this.time * 0.4) % 1, 1, 0.35));
  }

  dispose(): void {
    // The body's geometry is ours alone; item shapes, face textures and the
    // shared materials belong to everyone.
    disposeCharacterGeometry(this.shape);
    this.face.material.dispose();
    this.rgbMaterial?.dispose();
  }
}

const RAINBOW = new Color();
