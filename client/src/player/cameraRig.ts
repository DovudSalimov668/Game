import { raycastBoxes, type CollisionWorld } from '@overclock/shared';
import type { PerspectiveCamera } from 'three';

const THIRD_PERSON = { back: 3.2, right: 0.65, up: 0.35, wallMargin: 0.25 };

/**
 * First-person / third-person (over-the-shoulder) camera, toggled with V.
 *
 * Third person needs one extra step: if a wall is between your head and the
 * spot behind your shoulder, the camera would end up inside the wall and you'd
 * see nothing. So we cast a ray from the head toward the desired camera spot
 * and stop the camera just before the first wall it hits.
 */
export class CameraRig {
  thirdPerson = false;

  /** Places `camera` given the eye position and look angles. */
  apply(
    camera: PerspectiveCamera,
    world: CollisionWorld,
    eyeX: number,
    eyeY: number,
    eyeZ: number,
    yaw: number,
    pitch: number,
  ): void {
    camera.rotation.set(pitch, yaw, 0);
    if (!this.thirdPerson) {
      camera.position.set(eyeX, eyeY, eyeZ);
      return;
    }
    // Direction the camera looks (same formula as the movement code's "forward").
    const cosPitch = Math.cos(pitch);
    const fx = -Math.sin(yaw) * cosPitch;
    const fy = Math.sin(pitch);
    const fz = -Math.cos(yaw) * cosPitch;
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    const { back, right, up, wallMargin } = THIRD_PERSON;
    const dx = -fx * back + rx * right;
    const dy = -fy * back + up;
    const dz = -fz * back + rz * right;
    const wanted = Math.hypot(dx, dy, dz);
    const free = raycastBoxes(world, eyeX, eyeY, eyeZ, dx, dy, dz, wanted);
    const distance = Math.max(0.15, free - wallMargin);
    const f = distance / wanted;
    camera.position.set(eyeX + dx * f, eyeY + dy * f, eyeZ + dz * f);
  }
}
