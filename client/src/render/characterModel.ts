import {
  AdditiveBlending,
  BoxGeometry,
  CapsuleGeometry,
  Color,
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
import { EQUIP_SLOTS, MOVEMENT, type EquipSlot, type GearView } from '@overclock/shared';
import { ITEM_MATERIAL, itemGeometry } from './worldItems';

/**
 * Placeholder "toy figure" built from primitives. Phase 7 replaces it with the
 * fully customizable character; this one shows where a player is, which way
 * they face, that they're walking or crouching, and (Phase 5) the gear they
 * wear: helmet on the head, plate on the chest, the weapon in their hand, the
 * hover pack on their back.
 *
 * Geometries are created once and shared by every character (cheaper on
 * memory); each character only gets its own colored material.
 */
const SHARED = {
  body: new CapsuleGeometry(0.3, 0.55, 4, 12),
  head: new SphereGeometry(0.22, 16, 12),
  visor: new BoxGeometry(0.3, 0.09, 0.08),
  limb: new BoxGeometry(0.13, 0.55, 0.13),
  shield: new CapsuleGeometry(0.5, 0.9, 4, 16),
  flame: new ConeGeometry(0.12, 0.5, 10).rotateX(Math.PI),
};
/** Limb box shifted down by half its length: its origin is now the top end. */
const LIMB_FROM_TOP = SHARED.limb.clone().translate(0, -0.275, 0);
const SKIN = new MeshLambertMaterial({ color: '#e7b58a' });
const VISOR = new MeshLambertMaterial({ color: '#10131c', emissive: '#1b3a66' });
const PANTS = new MeshLambertMaterial({ color: '#2b3142' });
/** Quantum (tier 5) gear glows a warm orange. */
const QUANTUM = new MeshLambertMaterial({ vertexColors: true, emissive: '#7a4a00' });
const PROTECT = new MeshBasicMaterial({
  color: '#7cf9ff',
  transparent: true,
  opacity: 0.18,
  blending: AdditiveBlending,
  depthWrite: false,
});
const FLAME = new MeshBasicMaterial({
  color: '#ffb347',
  transparent: true,
  opacity: 0.85,
  blending: AdditiveBlending,
  depthWrite: false,
});
const EMP = new MeshBasicMaterial({
  color: '#4dabff',
  transparent: true,
  opacity: 0.5,
  blending: AdditiveBlending,
  depthWrite: false,
  wireframe: true,
});

/** Where each slot's model sits and how big it is (radius of its bounding sphere, m). */
const SLOT_FIT: Record<Exclude<EquipSlot, 'weapon1' | 'weapon2'>, { size: number }> = {
  head: { size: 0.26 },
  chest: { size: 0.3 },
  legs: { size: 0.15 },
  back: { size: 0.32 },
  gadget1: { size: 0.09 },
  gadget2: { size: 0.09 },
};

export class CharacterModel {
  readonly root = new Group();
  private readonly torso = new Group();
  private readonly head: Mesh;
  private readonly armL: Mesh;
  private readonly armR: Mesh;
  private readonly legL: Mesh;
  private readonly legR: Mesh;
  private readonly shirt: MeshLambertMaterial;
  private readonly shield: Mesh;
  private readonly flame: Mesh;
  private readonly empSpark: Mesh;
  /** Gear meshes by slot ("legs" has two: one per leg). */
  private readonly gear = new Map<EquipSlot, Object3D[]>();
  private gearKey = '';
  /** RGB-Lit items get their own material whose glow cycles through the rainbow. */
  private rgbMaterial: MeshLambertMaterial | null = null;
  private walkPhase = 0;
  private crouchAmount = 0;
  private eatAmount = 0;
  private aimAmount = 0;
  private swingT = 1;
  private downAmount = 0;
  private time = 0;
  /** Eating or drinking: the right arm lifts the food to the mouth (Phase 3). */
  using = false;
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

  constructor(color: string) {
    this.shirt = new MeshLambertMaterial({ color });

    // Legs hang from the hips (y = 0.8), so we move the geometry down and
    // rotate the mesh around its top: a swinging leg.
    this.legL = this.limb(PANTS, -0.12, 0.8);
    this.legR = this.limb(PANTS, 0.12, 0.8);
    this.root.add(this.legL, this.legR);

    this.torso.position.y = 0.8;
    this.root.add(this.torso);
    const body = new Mesh(SHARED.body, this.shirt);
    body.position.y = 0.45;
    this.torso.add(body);
    this.armL = this.limb(this.shirt, -0.38, 0.75);
    this.armR = this.limb(this.shirt, 0.38, 0.75);
    this.torso.add(this.armL, this.armR);

    this.head = new Mesh(SHARED.head, SKIN);
    this.head.position.y = 0.98;
    this.torso.add(this.head);
    // The dark visor marks the face, so you can see which way someone looks.
    // Models face -Z, the same "forward" as the camera at yaw 0.
    const visor = new Mesh(SHARED.visor, VISOR);
    visor.position.set(0, 0.03, -0.19);
    this.head.add(visor);

    this.shield = new Mesh(SHARED.shield, PROTECT);
    this.shield.position.y = 0.9;
    this.shield.visible = false;
    this.root.add(this.shield);
    this.flame = new Mesh(SHARED.flame, FLAME);
    this.flame.position.set(0, 0.25, 0.32);
    this.flame.visible = false;
    this.torso.add(this.flame);
    this.empSpark = new Mesh(SHARED.head, EMP);
    this.empSpark.scale.setScalar(2.2);
    this.empSpark.position.y = 0.6;
    this.empSpark.visible = false;
    this.torso.add(this.empSpark);
  }

  /** An arm or leg whose origin is its top end (shoulder/hip), so rotating it swings it. */
  private limb(material: MeshLambertMaterial, x: number, pivotY: number): Mesh {
    const mesh = new Mesh(LIMB_FROM_TOP, material);
    mesh.position.set(x, pivotY, 0);
    return mesh;
  }

  setColor(color: string): void {
    this.shirt.color.set(color);
  }

  /** Swing (melee) or recoil (guns): plays once. */
  attack(): void {
    this.swingT = 0;
  }

  /** Builds the visible gear. Cheap when nothing changed (compares a key). */
  setGear(gear: GearView): void {
    const key = JSON.stringify(gear);
    if (key === this.gearKey) return;
    this.gearKey = key;
    for (const meshes of this.gear.values()) for (const m of meshes) m.parent?.remove(m);
    this.gear.clear();
    for (const slot of EQUIP_SLOTS) {
      const piece = gear[slot];
      if (!piece) continue;
      const material = this.materialFor(piece.tier, piece.rgb === true);
      const geometry = itemGeometry(piece.defId);
      const meshes: Object3D[] = [];
      switch (slot) {
        case 'head':
          meshes.push(this.fitted(geometry, material, SLOT_FIT.head.size, this.head, 0, 0.14, 0));
          break;
        case 'chest':
          meshes.push(
            this.fitted(geometry, material, SLOT_FIT.chest.size, this.torso, 0, 0.5, -0.24),
          );
          break;
        case 'legs':
          meshes.push(
            this.fitted(geometry, material, SLOT_FIT.legs.size, this.legL, 0, -0.3, -0.08),
          );
          meshes.push(
            this.fitted(geometry, material, SLOT_FIT.legs.size, this.legR, 0, -0.3, -0.08),
          );
          break;
        case 'back':
          meshes.push(this.fitted(geometry, material, SLOT_FIT.back.size, this.torso, 0, 0.5, 0.3));
          break;
        case 'gadget1':
          meshes.push(
            this.fitted(geometry, material, SLOT_FIT.gadget1.size, this.torso, -0.3, 0.05, -0.12),
          );
          break;
        case 'gadget2':
          meshes.push(
            this.fitted(geometry, material, SLOT_FIT.gadget2.size, this.torso, 0.3, 0.05, -0.12),
          );
          break;
        case 'weapon1':
        case 'weapon2': {
          // Built twice: in the hand, and slung on the back. `held` picks which shows.
          const hand = this.weaponMesh(geometry, material, 0.36);
          hand.position.set(0, -0.6, 0);
          this.armR.add(hand);
          const slung = this.weaponMesh(geometry, material, 0.3);
          slung.position.set(slot === 'weapon1' ? -0.18 : 0.18, 0.55, 0.3);
          slung.rotation.z = slot === 'weapon1' ? 0.6 : -0.6;
          this.torso.add(slung);
          meshes.push(hand, slung);
          break;
        }
      }
      this.gear.set(slot, meshes);
    }
    this.updateHeldVisibility();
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
    mesh.scale.setScalar((size * 2) / longest);
    const cx = (box.max.x + box.min.x) / 2;
    const cy = (box.max.y + box.min.y) / 2;
    const cz = (box.max.z + box.min.z) / 2;
    const s = mesh.scale.x;
    mesh.position.set(-cx * s, -cy * s, -cz * s);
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
      meshes[0]!.visible = slot === active;
      meshes[1]!.visible = slot !== active;
    }
  }

  /** True when a weapon is in the right hand. */
  private get armed(): boolean {
    return this.activeWeaponSlot() !== null;
  }

  /**
   * Places the model. `speed` drives the walk cycle: limbs swing faster and
   * further the faster you move (a simple procedural animation).
   */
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
    this.root.position.set(x, y, z);
    this.root.rotation.y = yaw;
    this.updateHeldVisibility();

    this.crouchAmount += ((crouching ? 1 : 0) - this.crouchAmount) * Math.min(1, dt * 12);
    const standToCrouch = MOVEMENT.CROUCH_HEIGHT / MOVEMENT.STAND_HEIGHT;
    this.root.scale.y = 1 - (1 - standToCrouch) * this.crouchAmount;

    const moving = Math.min(speed / MOVEMENT.WALK_SPEED, 1.6);
    this.walkPhase += dt * (4 + speed * 1.6);
    const swing = Math.sin(this.walkPhase) * 0.7 * moving;
    this.legL.rotation.x = swing;
    this.legR.rotation.x = -swing;
    this.armL.rotation.x = -swing * 0.8;
    this.eatAmount += ((this.using ? 1 : 0) - this.eatAmount) * Math.min(1, dt * 10);
    this.aimAmount += ((this.armed && !this.using ? 1 : 0) - this.aimAmount) * Math.min(1, dt * 10);
    // Positive x-rotation swings the arm forward and up; a small wobble = chewing.
    const eatPose = 2.4 + Math.sin(this.walkPhase * 3) * 0.12;
    // Holding a weapon: the right arm points where you look.
    const aimPose = Math.PI / 2 + pitch;
    // Attack: a quick chop (melee) / kick back (guns), 0.25 s.
    this.swingT = Math.min(1, this.swingT + dt * 4);
    const attack = Math.sin(this.swingT * Math.PI) * 0.9;
    const walkArm = swing * 0.8 * (1 - this.eatAmount) * (1 - this.aimAmount);
    this.armR.rotation.x =
      walkArm + eatPose * this.eatAmount + aimPose * this.aimAmount * (1 - this.eatAmount) + attack;
    // Small bob while walking, a slow "breathing" bob while idle.
    this.torso.position.y =
      0.8 +
      Math.abs(Math.sin(this.walkPhase)) * 0.05 * moving +
      Math.sin(this.walkPhase * 0.3) * 0.01;
    this.head.rotation.x = pitch * 0.6;

    // Knocked out: tip over backwards and lie there until the respawn.
    this.downAmount += ((this.dead ? 1 : 0) - this.downAmount) * Math.min(1, dt * 6);
    this.root.rotation.x = (this.downAmount * Math.PI) / 2;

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
    // Geometries are shared by all characters; only our own materials go.
    this.shirt.dispose();
    this.rgbMaterial?.dispose();
  }
}

const RAINBOW = new Color();
