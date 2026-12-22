import { CollisionWorld, rampHeightAt, type Ramp } from '../physics/collisionWorld';
import { circleOverlapsRect, type Box, type Rect } from '../physics/geometry';

/**
 * Shared player movement and collision.
 *
 * This exact function runs in TWO places:
 *  - in your browser, every frame, so your own movement responds instantly
 *    ("client-side prediction", Phase 2),
 *  - on the server, which decides where you REALLY are (server authority).
 * If the two used different code, they would disagree, and the server would
 * keep yanking you back ("rubber-banding"). Same code = same answer.
 *
 * The player's body is an upright cylinder: a circle of PLAYER_RADIUS on the
 * ground plane, from the feet (`y`) up to `y + height`. The spec says capsule;
 * for a world made of boxes, a cylinder gives the same feel (smooth sliding
 * along walls and round corners) with simpler, cheaper math. Stepping onto low
 * things (stairs, the escalator top) is handled explicitly by STEP_HEIGHT.
 */

export const MOVEMENT = {
  /** Fixed simulation step. Always the same dt = same result on every machine. */
  STEP_HZ: 60,
  RADIUS: 0.35,
  STAND_HEIGHT: 1.75,
  CROUCH_HEIGHT: 1.15,
  /** Camera sits this far below the top of the head. */
  EYE_BELOW_TOP: 0.13,
  WALK_SPEED: 4.6,
  SPRINT_SPEED: 7.2,
  CROUCH_SPEED: 2.3,
  /** How fast you reach your target speed on the ground / in the air (m/s²). */
  GROUND_ACCEL: 45,
  AIR_ACCEL: 9,
  GRAVITY: 18,
  JUMP_SPEED: 5.8,
  MAX_FALL_SPEED: 40,
  /** Boxes whose top is at most this high above your feet are stepped onto, not blocked by. */
  STEP_HEIGHT: 0.4,
  /** While walking, stick to the ground/ramp if it is at most this far below you. */
  GROUND_SNAP: 0.45,
  STAMINA_MAX: 100,
  STAMINA_DRAIN_PER_S: 22,
  STAMINA_REGEN_PER_S: 18,
  /** Seconds after sprinting before stamina starts coming back. */
  STAMINA_REGEN_DELAY: 0.8,
  /** Stamina needed to START a sprint (stops sprint flickering at 0). */
  STAMINA_MIN_TO_SPRINT: 12,
  /** Looking straight up/down would flip the camera, so stop just short. */
  PITCH_LIMIT: Math.PI / 2 - 0.01,
  /** Phase 5: holding right mouse (aiming) slows you to 75%. */
  AIM_SPEED: 0.75,
  /**
   * Phase 5 hover/glide: holding Space in the air pulls your vertical speed
   * toward (lift - HOVER_OFFSET). A hover pack (lift 6-9) climbs; Solar Wings
   * (lift 2-3.5) only slow your fall to a glide.
   */
  HOVER_OFFSET: 4,
  HOVER_ACCEL: 30,
} as const;

/** Bit flags for held buttons. One small number instead of many booleans keeps messages tiny. */
export const BUTTON = {
  JUMP: 1 << 0,
  SPRINT: 1 << 1,
  CROUCH: 1 << 2,
  /** Phase 5: left mouse (attack). Sent with the movement step it belongs to. */
  FIRE: 1 << 3,
  /** Phase 5: right mouse (aim: less spread, slower walk, zoom). */
  AIM: 1 << 4,
} as const;

/** What the player wants this step (Section 5.2: { moveX, moveZ, yaw, pitch, buttons }). */
export interface MoveInput {
  /** Strafe: -1 = left, +1 = right. */
  moveX: number;
  /** -1 = backwards, +1 = forwards. */
  moveZ: number;
  /** Look direction around the vertical axis, radians. 0 = facing -Z. */
  yaw: number;
  /** Look up/down, radians. */
  pitch: number;
  /** Bitmask of BUTTON flags. */
  buttons: number;
}

export interface MoveState {
  /** Feet position. */
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  grounded: boolean;
  crouching: boolean;
  sprinting: boolean;
  stamina: number;
  /** Seconds since sprinting stopped (for the regen delay). */
  sinceSprint: number;
  /**
   * Set by the server from buffs and eating (Phase 3): Kompot = 1.3,
   * eating Plov = 0.45. Part of the state so prediction uses the same value.
   */
  speedMul: number;
  /** Stamina regen multiplier (Lagman = 1.2). */
  staminaRegenMul: number;
  /**
   * Phase 5: lift of your hover pack / wings, set by the server (0 = none, or
   * no energy left, or EMP'd). Part of the state so prediction matches.
   */
  thrust: number;
  /** True on steps where the hover pack was firing (the server drains energy). */
  hovering: boolean;
}

export function createMoveState(x: number, y: number, z: number, yaw = 0): MoveState {
  return {
    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw,
    pitch: 0,
    grounded: false,
    crouching: false,
    sprinting: false,
    stamina: MOVEMENT.STAMINA_MAX,
    sinceSprint: MOVEMENT.STAMINA_REGEN_DELAY,
    speedMul: 1,
    staminaRegenMul: 1,
    thrust: 0,
    hovering: false,
  };
}

export const EMPTY_INPUT: Readonly<MoveInput> = {
  moveX: 0,
  moveZ: 0,
  yaw: 0,
  pitch: 0,
  buttons: 0,
};

export function playerHeight(state: MoveState): number {
  return state.crouching ? MOVEMENT.CROUCH_HEIGHT : MOVEMENT.STAND_HEIGHT;
}

export function eyeHeight(state: MoveState): number {
  return playerHeight(state) - MOVEMENT.EYE_BELOW_TOP;
}

// Scratch arrays reused every call: allocating new arrays 60 times a second per
// player would create garbage, and garbage collection pauses cause stutters.
const scratchBoxes: Box[] = [];
const scratchRamps: Ramp[] = [];

/**
 * Advances `state` by `dt` seconds using `input`. Mutates `state` in place
 * (again: no garbage). Deterministic: same state + input + world = same result.
 */
export function stepMovement(
  state: MoveState,
  input: MoveInput,
  dt: number,
  world: CollisionWorld,
): void {
  const M = MOVEMENT;
  state.yaw = Number.isFinite(input.yaw) ? input.yaw : state.yaw;
  state.pitch = clamp(
    Number.isFinite(input.pitch) ? input.pitch : 0,
    -M.PITCH_LIMIT,
    M.PITCH_LIMIT,
  );

  // --- Crouch: going down is always allowed, standing up needs headroom. ---
  if (input.buttons & BUTTON.CROUCH) state.crouching = true;
  else if (state.crouching && hasHeadroom(state, M.STAND_HEIGHT, world)) state.crouching = false;
  const height = playerHeight(state);

  // --- Wish direction: turn the WASD input into a world-space direction. ---
  let moveX = clamp(finiteOr0(input.moveX), -1, 1);
  let moveZ = clamp(finiteOr0(input.moveZ), -1, 1);
  const inputLength = Math.hypot(moveX, moveZ);
  // Without this, holding W+D would be √2 ≈ 1.41x faster than W alone.
  if (inputLength > 1) {
    moveX /= inputLength;
    moveZ /= inputLength;
  }
  const sin = Math.sin(state.yaw);
  const cos = Math.cos(state.yaw);
  // forward = (-sin, -cos), right = (cos, -sin) for a camera with yaw rotation.
  const wishX = moveZ * -sin + moveX * cos;
  const wishZ = moveZ * -cos + moveX * -sin;

  // --- Sprint + stamina. ---
  const wantsSprint = (input.buttons & BUTTON.SPRINT) !== 0 && moveZ > 0.1 && !state.crouching;
  const canSprint = state.sprinting ? state.stamina > 0 : state.stamina >= M.STAMINA_MIN_TO_SPRINT;
  state.sprinting = wantsSprint && canSprint;
  if (state.sprinting) {
    state.stamina = Math.max(0, state.stamina - M.STAMINA_DRAIN_PER_S * dt);
    state.sinceSprint = 0;
  } else {
    state.sinceSprint += dt;
    if (state.sinceSprint >= M.STAMINA_REGEN_DELAY) {
      const regen = M.STAMINA_REGEN_PER_S * clamp(finiteOr1(state.staminaRegenMul), 0, 3);
      state.stamina = Math.min(M.STAMINA_MAX, state.stamina + regen * dt);
    }
  }

  // --- Accelerate horizontal velocity toward the target velocity. ---
  // Instant velocity changes feel robotic; a short acceleration feels physical.
  // Air acceleration is low, so you can steer a jump a little but not much.
  const baseSpeed = state.crouching
    ? M.CROUCH_SPEED
    : state.sprinting
      ? M.SPRINT_SPEED
      : M.WALK_SPEED;
  const aiming = (input.buttons & BUTTON.AIM) !== 0 ? M.AIM_SPEED : 1;
  const speed = baseSpeed * clamp(finiteOr1(state.speedMul), 0.1, 3) * aiming;
  const accel = state.grounded ? M.GROUND_ACCEL : M.AIR_ACCEL;
  const dvx = wishX * speed - state.vx;
  const dvz = wishZ * speed - state.vz;
  const dvLength = Math.hypot(dvx, dvz);
  const maxChange = accel * dt;
  if (dvLength <= maxChange) {
    state.vx += dvx;
    state.vz += dvz;
  } else {
    state.vx += (dvx / dvLength) * maxChange;
    state.vz += (dvz / dvLength) * maxChange;
  }

  // --- Jump and gravity. ---
  const wasGrounded = state.grounded;
  if (wasGrounded && input.buttons & BUTTON.JUMP) {
    state.vy = M.JUMP_SPEED;
    state.grounded = false;
  }
  // Gravity always pulls. While standing, the vertical pass below lands us back
  // on the floor in the same step, which is how we notice walking off a ledge.
  state.vy = Math.max(state.vy - M.GRAVITY * dt, -M.MAX_FALL_SPEED);

  // Hover pack / Solar Wings: hold Space while in the air. The target vertical
  // speed is lift - 4: a 7 m/s pack climbs at +3 m/s, 3 m/s wings sink slowly.
  const thrust = Math.max(0, finiteOr0(state.thrust));
  state.hovering = !wasGrounded && thrust > 0 && (input.buttons & BUTTON.JUMP) !== 0;
  if (state.hovering) {
    const target = Math.min(thrust - M.HOVER_OFFSET, 8);
    const maxChange = M.HOVER_ACCEL * dt;
    state.vy += clamp(target - state.vy, -maxChange, maxChange);
  }

  moveHorizontal(state, state.vx * dt, state.vz * dt, height, wasGrounded && state.vy <= 0, world);
  moveVertical(state, state.vy * dt, height, wasGrounded, world);
}

/**
 * Horizontal pass: move, then push the circle out of every wall it overlaps.
 * Pushing out along the shortest direction is what makes you slide along a
 * wall instead of sticking to it.
 */
function moveHorizontal(
  state: MoveState,
  dx: number,
  dz: number,
  height: number,
  canStep: boolean,
  world: CollisionWorld,
): void {
  const r = MOVEMENT.RADIUS;
  state.x += dx;
  state.z += dz;

  // A few iterations handle corners, where pushing out of one wall can push
  // you into the neighbouring one.
  for (let iteration = 0; iteration < 3; iteration++) {
    let pushed = false;
    const nearby = world.queryBoxes(aroundCircle(state.x, state.z, r + 0.01), scratchBoxes);
    for (const box of nearby) {
      // Is the box at the height of our body?
      if (box.minY >= state.y + height) continue; // above our head
      const stepLimit = canStep ? MOVEMENT.STEP_HEIGHT : 0.001;
      if (box.maxY <= state.y + stepLimit) continue; // below our feet, or low enough to step onto

      const nearestX = clamp(state.x, box.minX, box.maxX);
      const nearestZ = clamp(state.z, box.minZ, box.maxZ);
      let nx = state.x - nearestX;
      let nz = state.z - nearestZ;
      const distSq = nx * nx + nz * nz;
      if (distSq >= r * r) continue;

      let depth: number;
      if (distSq > 1e-12) {
        const dist = Math.sqrt(distSq);
        nx /= dist;
        nz /= dist;
        depth = r - dist;
      } else {
        // Center is inside the box (fast movement or spawning inside): leave
        // through the closest side.
        const left = state.x - box.minX;
        const right = box.maxX - state.x;
        const back = state.z - box.minZ;
        const front = box.maxZ - state.z;
        const smallest = Math.min(left, right, back, front);
        nx = smallest === left ? -1 : smallest === right ? 1 : 0;
        nz = nx !== 0 ? 0 : smallest === back ? -1 : 1;
        depth = smallest + r;
      }
      state.x += nx * depth;
      state.z += nz * depth;
      // Cancel the part of the velocity that points into the wall.
      const into = state.vx * nx + state.vz * nz;
      if (into < 0) {
        state.vx -= into * nx;
        state.vz -= into * nz;
      }
      pushed = true;
    }
    if (!pushed) break;
  }
}

/** Vertical pass: fall/rise, then land on floors and ramps or bump your head. */
function moveVertical(
  state: MoveState,
  dy: number,
  height: number,
  wasGrounded: boolean,
  world: CollisionWorld,
): void {
  const r = MOVEMENT.RADIUS - 1e-4; // a hair smaller, so sliding along a wall never "lands" on its top
  const previousY = state.y;
  let newY = previousY + dy;
  const nearby = world.queryBoxes(aroundCircle(state.x, state.z, r), scratchBoxes);

  if (dy > 0) {
    // Rising: hit the lowest ceiling above our head.
    for (const box of nearby) {
      if (!circleOverlapsRect(state.x, state.z, r, box)) continue;
      if (box.minY >= previousY + height - 1e-4 && box.minY < newY + height) {
        newY = box.minY - height;
        state.vy = 0;
      }
    }
    state.y = newY;
    state.grounded = false;
    return;
  }

  // Falling or standing: find the highest surface we touch on the way down.
  // While walking we also "snap" down a little, so walking down a ramp or off
  // a curb doesn't turn into a tiny fall every frame.
  const snap = wasGrounded ? MOVEMENT.GROUND_SNAP : 0;
  const lowestAccepted = Math.min(newY, previousY - snap);
  let ground = -Infinity;

  for (const box of nearby) {
    if (!circleOverlapsRect(state.x, state.z, r, box)) continue;
    // The top must be at or below where our feet were (plus the step tolerance,
    // which covers stepping onto low boxes)...
    const stepTolerance = wasGrounded ? MOVEMENT.STEP_HEIGHT : 1e-4;
    if (box.maxY > previousY + stepTolerance) continue;
    // ...and at or above where we are falling to.
    if (box.maxY < lowestAccepted) continue;
    ground = Math.max(ground, box.maxY);
  }

  for (const ramp of world.rampsAt(state.x, state.z, scratchRamps)) {
    const surface = rampHeightAt(ramp, state.x, state.z);
    const stepTolerance = wasGrounded ? MOVEMENT.STEP_HEIGHT : 0.3;
    if (surface > previousY + stepTolerance) continue;
    if (surface < lowestAccepted) continue;
    ground = Math.max(ground, surface);
  }

  if (ground > -Infinity) {
    state.y = ground;
    state.vy = 0;
    state.grounded = true;
  } else {
    state.y = newY;
    state.grounded = false;
  }
}

/** Can we be `targetHeight` tall here without our head inside a box? */
function hasHeadroom(state: MoveState, targetHeight: number, world: CollisionWorld): boolean {
  const r = MOVEMENT.RADIUS - 1e-4;
  for (const box of world.queryBoxes(aroundCircle(state.x, state.z, r), scratchBoxes)) {
    if (!circleOverlapsRect(state.x, state.z, r, box)) continue;
    if (box.maxY > state.y + 1e-3 && box.minY < state.y + targetHeight) return false;
  }
  return true;
}

function aroundCircle(x: number, z: number, r: number): Rect {
  return { minX: x - r, minZ: z - r, maxX: x + r, maxZ: z + r };
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function finiteOr0(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

function finiteOr1(value: number): number {
  return Number.isFinite(value) ? value : 1;
}
