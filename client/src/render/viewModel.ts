import {
  BoxGeometry,
  Group,
  Mesh,
  MeshLambertMaterial,
  type PerspectiveCamera,
  type Scene,
} from 'three';
import { FISTS_ID, weaponBehavior } from '@overclock/shared';
import { ITEM_MATERIAL, itemGeometry } from './worldItems';

const SKIN = new MeshLambertMaterial({ color: '#e7b58a' });
const FIST = new BoxGeometry(0.09, 0.09, 0.14);
/** Normal field of view, and while aiming (right mouse): a small zoom. */
const FOV = 75;
const AIM_FOV = 55;

/**
 * The weapon in front of your camera in first person (a "view model"), with a
 * little bob while walking, a kick when you shoot and a chop when you swing.
 *
 * It's a child of the camera, so it moves with your view for free. The camera
 * itself has to be in the scene for its children to be drawn.
 */
export class ViewModel {
  private readonly holder = new Group();
  private readonly pivot = new Group();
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

  /** Shows the weapon with this item id (or fists). */
  setWeapon(defId: string | null): void {
    const id = defId ?? FISTS_ID;
    if (id === this.current) return;
    this.current = id;
    this.pivot.clear();
    if (id === FISTS_ID) {
      const left = new Mesh(FIST, SKIN);
      left.position.set(-0.42, -0.02, 0);
      const right = new Mesh(FIST, SKIN);
      this.pivot.add(left, right);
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
  }

  /** Recoil (guns) or a chop (melee). */
  kick(): void {
    this.kickT = 0;
  }

  update(dt: number, speed: number, aiming: boolean, visible: boolean): void {
    this.holder.visible = visible;
    this.aimAmount += ((aiming ? 1 : 0) - this.aimAmount) * Math.min(1, dt * 12);
    const fov = FOV + (AIM_FOV - FOV) * this.aimAmount;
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
