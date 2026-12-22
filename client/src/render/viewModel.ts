import { Group, Mesh, MeshLambertMaterial, type PerspectiveCamera, type Scene } from 'three';
import { FISTS_ID, weaponBehavior, type Appearance } from '@overclock/shared';
import { armGeometry, handGeometry } from './handGeometry';
import { ITEM_MATERIAL, itemGeometry } from './worldItems';

const FISTS = { left: handGeometry(-1), right: handGeometry(1) };
const ARMS = { bare: armGeometry(false), sleeve: armGeometry(true) };
/** Aiming (right mouse) narrows the view to this share of it: a small zoom. */
const AIM_ZOOM = 0.73;

/**
 * The weapon in front of your camera in first person (a "view model"), with a
 * little bob while walking, a kick when you shoot and a chop when you swing.
 *
 * It's a child of the camera, so it moves with your view for free. The camera
 * itself has to be in the scene for its children to be drawn.
 */
export class ViewModel {
  /** Phase 9: vertical field of view from the settings, degrees. */
  fov = 75;
  private readonly holder = new Group();
  private readonly pivot = new Group();
  /** Phase 7: your own hands in your own skin tone and sleeves. */
  private readonly skin = new MeshLambertMaterial();
  private readonly sleeve = new MeshLambertMaterial();
  private longSleeves = false;
  private current = '';
  private kickT = 1;
  private melee = false;
  private bobPhase = 0;
  private aimAmount = 0;

  constructor(
    scene: Scene,
    private readonly camera: PerspectiveCamera,
  ) {
    if (!camera.parent) scene.add(camera);
    this.holder.add(this.pivot);
    camera.add(this.holder);
  }

  setAppearance(a: Appearance): void {
    this.skin.color.set(a.skin);
    const long = a.shirt === 'hoodie' || a.shirt === 'jacket';
    this.sleeve.color.set(long ? a.shirtColor : a.skin);
    this.longSleeves = long;
    this.current = ''; // rebuild the hands with the right arms
  }

  /** Shows the weapon with this item id (or fists). */
  setWeapon(defId: string | null): void {
    const id = defId ?? FISTS_ID;
    if (id === this.current) return;
    this.current = id;
    this.pivot.clear();
    if (id === FISTS_ID) {
      // Both hands up, turned a little inward, the arms coming from the sides.
      this.addHand('left', -0.46, 0.01, 0, 0.34);
      this.addHand('right', -0.04, 0.03, 0, -0.34);
      this.melee = true;
      return;
    }
    this.melee = weaponBehavior(id)?.mode === 'melee';
    const geometry = itemGeometry(id);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    const sx = box.max.x - box.min.x;
    const sy = box.max.y - box.min.y;
    const sz = box.max.z - box.min.z;
    const longest = Math.max(sx, sy, sz, 0.01);
    const mesh = new Mesh(geometry, ITEM_MATERIAL);
    const scale = 0.5 / longest;
    mesh.scale.setScalar(scale);
    mesh.position.set(
      -((box.max.x + box.min.x) / 2) * scale,
      -((box.max.y + box.min.y) / 2) * scale,
      -((box.max.z + box.min.z) / 2) * scale,
    );
    const turn = new Group();
    turn.add(mesh);
    // Point the long side forward (-Z, into the screen).
    if (longest === sx) turn.rotation.y = Math.PI / 2;
    else if (longest === sy) turn.rotation.x = -Math.PI / 2;
    this.pivot.add(turn);
    // Your right hand holds it: near the back end, just under the middle.
    const thickness = (longest === sy ? sx : sy) * scale;
    this.addHand('right', 0.004, -Math.min(0.055, thickness * 0.35 + 0.02), 0.13, -0.3, 0.32);
  }

  /** A hand with its forearm. `yaw` turns the arm outward, `pitch` lets it come from below. */
  private addHand(
    side: 'left' | 'right',
    x: number,
    y: number,
    z: number,
    yaw: number,
    pitch = 0.16,
  ): void {
    const hand = new Mesh(FISTS[side], this.skin);
    hand.position.set(x, y, z);
    hand.rotation.set(pitch, yaw, 0, 'YXZ');
    hand.add(new Mesh(this.longSleeves ? ARMS.sleeve : ARMS.bare, this.sleeve));
    this.pivot.add(hand);
  }

  /** Recoil (guns) or a chop (melee). */
  kick(): void {
    this.kickT = 0;
  }

  update(dt: number, speed: number, aiming: boolean, visible: boolean): void {
    this.holder.visible = visible;
    this.aimAmount += ((aiming ? 1 : 0) - this.aimAmount) * Math.min(1, dt * 12);
    const fov = this.fov * (1 + (AIM_ZOOM - 1) * this.aimAmount);
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    if (!visible) return;
    this.bobPhase += dt * (2 + speed * 1.6);
    const bob = Math.min(speed / 4.6, 1.5) * (1 - this.aimAmount * 0.8);
    this.kickT = Math.min(1, this.kickT + dt * (this.melee ? 4 : 10));
    const kick = Math.sin(this.kickT * Math.PI);
    // Hip position bottom-right; aiming pulls it to the middle.
    const x = 0.3 - 0.3 * this.aimAmount;
    const y = -0.27 + 0.07 * this.aimAmount;
    this.holder.position.set(
      x + Math.sin(this.bobPhase) * 0.015 * bob,
      y + Math.abs(Math.cos(this.bobPhase)) * 0.015 * bob,
      -0.55 + (this.melee ? 0 : kick * 0.06),
    );
    this.pivot.rotation.x = this.melee ? -kick * 1.1 : kick * 0.18;
    this.pivot.rotation.z = this.melee ? kick * 0.3 : 0;
  }
}
