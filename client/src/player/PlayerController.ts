/**
 * The local player: movement state + first-person camera.
 *
 * Movement itself is the SHARED stepMovement() (the same code the server will run in
 * Phase 2). This class only feeds it input and places the camera, adding purely visual
 * polish on top: smoothed eye height (crouching, steps), a little head bob, and a wider
 * field of view while sprinting. None of the polish feeds back into the simulation.
 */
import {
  type CollisionWorld,
  MOVEMENT,
  createMoveState,
  isSprinting,
  playerEyeHeight,
  stepMovement,
  type MoveInput,
  type MoveState,
  type SpawnPoint,
} from '@overclock/shared';
import type * as THREE from 'three';

/** Radians of turn per pixel of mouse movement. */
export const MOUSE_SENSITIVITY = 0.0022;
const MAX_PITCH = (89 * Math.PI) / 180;
export const BASE_FOV = 75;
const SPRINT_FOV = 82;

export class PlayerController {
  state: MoveState;
  yaw = 0;
  pitch = 0;

  /** Smoothed camera height above the feet. */
  private eyeHeight = MOVEMENT.standEyeHeight;
  /** Smoothed world Y of the camera's base, so stepping up a ledge doesn't jolt the view. */
  private smoothY: number;
  private bobPhase = 0;
  private fov = BASE_FOV;

  constructor(
    private readonly world: CollisionWorld,
    spawn: SpawnPoint,
  ) {
    this.state = createMoveState(spawn.x, spawn.y, spawn.z);
    this.smoothY = spawn.y;
    this.respawn(spawn);
  }

  respawn(spawn: SpawnPoint): void {
    this.state = { ...createMoveState(spawn.x, spawn.y, spawn.z), onGround: true };
    this.yaw = spawn.yaw;
    this.pitch = 0;
    this.smoothY = spawn.y;
  }

  /** Applies mouse movement (in pixels) to the view direction. */
  look(dx: number, dy: number): void {
    this.yaw -= dx * MOUSE_SENSITIVITY;
    this.pitch -= dy * MOUSE_SENSITIVITY;
    this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch));
    // Keep yaw in [-π, π] so it never grows without bound over a long session.
    if (this.yaw > Math.PI) this.yaw -= Math.PI * 2;
    else if (this.yaw < -Math.PI) this.yaw += Math.PI * 2;
  }

  /** Advances the simulation by `dt` seconds with this frame's input. */
  step(input: MoveInput, dt: number): void {
    this.state = stepMovement(this.state, input, dt, this.world);
  }

  /** Places the camera at the player's eyes. Call once per rendered frame. */
  updateCamera(camera: THREE.PerspectiveCamera, dt: number): void {
    const s = this.state;
    // Frame-rate independent smoothing: `1 - e^(-k·dt)` is the fraction to close per frame.
    const eyeTarget = playerEyeHeight(s);
    this.eyeHeight += (eyeTarget - this.eyeHeight) * (1 - Math.exp(-14 * dt));

    // On the ground, ease the camera over steps and up/down ramps; in the air, follow exactly
    // (a lagging camera while jumping or falling feels floaty).
    if (s.onGround) {
      this.smoothY += (s.y - this.smoothY) * (1 - Math.exp(-20 * dt));
      // Never lag more than 30 cm behind, whatever the frame rate.
      this.smoothY = Math.max(s.y - 0.3, Math.min(s.y + 0.3, this.smoothY));
    } else {
      this.smoothY = s.y;
    }

    // Head bob: a few centimeters, only while walking on the ground.
    const speed = Math.hypot(s.vx, s.vz);
    let bob = 0;
    if (s.onGround && speed > 0.5) {
      this.bobPhase += dt * speed * 2.1;
      bob = Math.sin(this.bobPhase * 2) * 0.025 * Math.min(1, speed / MOVEMENT.walkSpeed);
    }

    camera.position.set(s.x, this.smoothY + this.eyeHeight + bob, s.z);
    // 'YXZ': turn left/right first, then look up/down. The default 'XYZ' would roll the
    // view sideways when looking up while turned.
    camera.rotation.order = 'YXZ';
    camera.rotation.set(this.pitch, this.yaw, 0);

    const fovTarget = isSprinting(s) ? SPRINT_FOV : BASE_FOV;
    this.fov += (fovTarget - this.fov) * (1 - Math.exp(-8 * dt));
    if (Math.abs(camera.fov - this.fov) > 0.01) {
      camera.fov = this.fov;
      camera.updateProjectionMatrix();
    }
  }
}
