/**
 * Player movement: one pure function that turns (state, input, time) into a new state.
 *
 * "Pure" means no hidden inputs: no clock, no Math.random, no globals. Given the same
 * arguments it always returns the same result. That property is the foundation of the
 * Phase 2 netcode:
 *   - the CLIENT runs it immediately for its own player (prediction: no input lag)
 *   - the SERVER runs it on the same inputs and gets the same answer (authority)
 *   - if they ever disagree, the client rewinds to the server state and replays its inputs
 *
 * Conventions:
 *   - Y is up. yaw = 0 looks toward -Z; positive yaw turns left (counter-clockwise from above),
 *     matching Three.js camera rotation.
 *   - The player's collider is an axis-aligned box: `halfWidth` around (x, z), from the feet
 *     at y up to y + height. A box instead of a capsule keeps the math simple and exact
 *     against the mall's axis-aligned walls.
 */
import type { Box, CollisionWorld } from './collision';

export const MOVEMENT = {
  halfWidth: 0.3,
  standHeight: 1.75,
  crouchHeight: 1.2,
  standEyeHeight: 1.6,
  crouchEyeHeight: 1.05,

  walkSpeed: 4.6,
  sprintSpeed: 7.2,
  crouchSpeed: 2.3,
  /** How quickly velocity reaches the target speed (per second). Higher feels snappier. */
  groundAccel: 14,
  airAccel: 2.5,

  gravity: 24,
  /** Initial upward speed of a jump: peak height = jumpSpeed² / (2·gravity) ≈ 0.96 m. */
  jumpSpeed: 6.8,
  terminalVelocity: 50,

  /** Ledges up to this height are climbed automatically (curbs, the escalator's top plate). */
  stepHeight: 0.45,
  /** When walking down slopes and small steps, stick to the ground within this distance. */
  snapDown: 0.45,

  staminaMax: 100,
  sprintDrainPerSecond: 22,
  staminaRegenPerSecond: 16,
  /** Running out of stamina locks sprinting until it refills to this level. */
  staminaRecoverLevel: 30,

  /**
   * Long frames are split into physics substeps of at most this length. Small steps keep
   * collisions accurate; a fixed upper bound keeps results nearly identical at 30 or 144 FPS.
   */
  maxSubstep: 1 / 60,
  /** Longest time one call may simulate. Protects against huge jumps after a frozen tab. */
  maxStepTime: 0.25,
} as const;

/** What the player wants to do this step. Built from keyboard/mouse on the client. */
export interface MoveInput {
  /** Strafe: -1 = left, 1 = right. */
  moveX: number;
  /** -1 = backward, 1 = forward. */
  moveZ: number;
  /** View direction in radians (see conventions above). */
  yaw: number;
  jump: boolean;
  sprint: boolean;
  crouch: boolean;
}

export interface MoveState {
  /** Feet position. */
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  onGround: boolean;
  crouching: boolean;
  stamina: number;
  /** True after stamina hit zero, until it refills to `staminaRecoverLevel`. */
  exhausted: boolean;
}

export const NO_INPUT: Readonly<MoveInput> = {
  moveX: 0,
  moveZ: 0,
  yaw: 0,
  jump: false,
  sprint: false,
  crouch: false,
};

export function createMoveState(x: number, y: number, z: number): MoveState {
  return {
    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    onGround: false,
    crouching: false,
    stamina: MOVEMENT.staminaMax,
    exhausted: false,
  };
}

export function playerHeight(state: Pick<MoveState, 'crouching'>): number {
  return state.crouching ? MOVEMENT.crouchHeight : MOVEMENT.standHeight;
}

export function playerEyeHeight(state: Pick<MoveState, 'crouching'>): number {
  return state.crouching ? MOVEMENT.crouchEyeHeight : MOVEMENT.standEyeHeight;
}

/** The player's collision box at a given feet position and height. */
export function playerBox(x: number, y: number, z: number, height: number): Box {
  const hw = MOVEMENT.halfWidth;
  return { minX: x - hw, minY: y, minZ: z - hw, maxX: x + hw, maxY: y + height, maxZ: z + hw };
}

/** True when the player's current horizontal speed counts as sprinting (used by the HUD). */
export function isSprinting(state: MoveState): boolean {
  return Math.hypot(state.vx, state.vz) > MOVEMENT.walkSpeed + 0.2;
}

/**
 * Advances the player by `dt` seconds. Returns a NEW state object and never mutates the
 * input. (Prediction in Phase 2 keeps old states around, so they must not change.)
 */
export function stepMovement(
  state: Readonly<MoveState>,
  input: Readonly<MoveInput>,
  dt: number,
  world: CollisionWorld,
): MoveState {
  const next: MoveState = { ...state };
  const safeInput = sanitizeInput(input);
  let remaining = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), MOVEMENT.maxStepTime) : 0;
  while (remaining > 1e-9) {
    const h = Math.min(remaining, MOVEMENT.maxSubstep);
    substep(next, safeInput, h, world);
    remaining -= h;
  }
  return next;
}

/**
 * Inputs will come over the network in Phase 2, so the movement code itself refuses
 * nonsense: axes are clamped to [-1, 1] and non-finite numbers become 0. That way a modded
 * client can't send moveZ = 1000 to run 1000× faster.
 */
function sanitizeInput(input: Readonly<MoveInput>): MoveInput {
  const axis = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(-1, v)) : 0);
  return {
    moveX: axis(input.moveX),
    moveZ: axis(input.moveZ),
    yaw: Number.isFinite(input.yaw) ? input.yaw : 0,
    jump: input.jump === true,
    sprint: input.sprint === true,
    crouch: input.crouch === true,
  };
}

function substep(s: MoveState, input: MoveInput, h: number, world: CollisionWorld): void {
  const M = MOVEMENT;
  const wasOnGround = s.onGround;

  // --- Crouch: shrinking is always allowed; standing up needs headroom. ---
  if (input.crouch) {
    s.crouching = true;
  } else if (s.crouching) {
    const standing = playerBox(s.x, s.y, s.z, M.standHeight);
    if (!world.overlapsAny(standing)) s.crouching = false;
  }
  const height = playerHeight(s);

  // --- Wish direction: rotate the local input (strafe, forward) by the view yaw. ---
  let mx = input.moveX;
  let mz = input.moveZ;
  const inputLength = Math.hypot(mx, mz);
  if (inputLength > 1) {
    // Diagonal (W+D) would otherwise be √2 ≈ 41% faster than straight.
    mx /= inputLength;
    mz /= inputLength;
  }
  const sinYaw = Math.sin(input.yaw);
  const cosYaw = Math.cos(input.yaw);
  // forward = (-sin, -cos), right = (cos, -sin)
  const wishX = -sinYaw * mz + cosYaw * mx;
  const wishZ = -cosYaw * mz - sinYaw * mx;
  const moving = inputLength > 0.01;

  // --- Sprint and stamina ---
  const sprinting = input.sprint && moving && input.moveZ > 0.1 && !s.crouching && !s.exhausted;
  if (sprinting) {
    s.stamina = Math.max(0, s.stamina - M.sprintDrainPerSecond * h);
    if (s.stamina <= 0) s.exhausted = true;
  } else {
    s.stamina = Math.min(M.staminaMax, s.stamina + M.staminaRegenPerSecond * h);
    if (s.exhausted && s.stamina >= M.staminaRecoverLevel) s.exhausted = false;
  }

  // --- Horizontal velocity ---
  // Exponential approach: v = target + (v - target)·e^(-k·h). Unlike `v += (target - v)·k·h`
  // this is exact for any step length, so 30 FPS and 144 FPS feel the same.
  const speed = s.crouching ? M.crouchSpeed : sprinting ? M.sprintSpeed : M.walkSpeed;
  if (wasOnGround || moving) {
    const blend = Math.exp(-(wasOnGround ? M.groundAccel : M.airAccel) * h);
    s.vx = wishX * speed + (s.vx - wishX * speed) * blend;
    s.vz = wishZ * speed + (s.vz - wishZ * speed) * blend;
  }
  // In the air with no input, horizontal momentum is kept (no invisible air brakes).

  // --- Vertical velocity ---
  if (input.jump && wasOnGround) {
    s.vy = M.jumpSpeed;
  }
  s.vy = Math.max(s.vy - M.gravity * h, -M.terminalVelocity);

  // --- Move with collisions ---
  const dx = s.vx * h;
  const dy = s.vy * h;
  const dz = s.vz * h;
  let result = collide(world, s.x, s.y, s.z, height, dx, dy, dz);

  if (wasOnGround && (result.hitX || result.hitZ)) {
    // Blocked while walking: maybe it's a low ledge we can step onto.
    const stepped = tryStepUp(world, s, height, dx, dz);
    if (stepped && horizontalDistance(stepped, s) > horizontalDistance(result, s) + 1e-6) {
      result = stepped;
    }
  }

  s.x = result.x;
  s.y = result.y;
  s.z = result.z;
  let onGround = result.landed;
  if (result.hitX) s.vx = 0;
  if (result.hitZ) s.vz = 0;
  if (result.hitCeiling && s.vy > 0) s.vy = 0;

  // --- Ramps (escalators) ---
  if (s.vy <= 0) {
    // Walking down a ramp: follow it (snap down). Falling onto it: catch the crossing.
    const below = wasOnGround ? M.snapDown : 0.05;
    const above = Math.max(M.stepHeight, Math.abs(dy) + 0.05);
    const rampY = world.rampHeightUnder(s.x, s.z, s.y - below, s.y + above);
    if (rampY !== null && (rampY >= s.y || !onGround)) {
      s.y = rampY;
      onGround = true;
    }
  }

  // --- Stick to the ground when walking down small steps ---
  if (!onGround && wasOnGround && s.vy <= 0) {
    const probe = collide(world, s.x, s.y, s.z, height, 0, -M.snapDown, 0);
    if (probe.landed) {
      s.y = probe.y;
      onGround = true;
    }
  }

  if (onGround) s.vy = 0;
  s.onGround = onGround;
}

interface CollideResult {
  x: number;
  y: number;
  z: number;
  hitX: boolean;
  hitZ: boolean;
  /** Moving down and stopped by something below: standing on it. */
  landed: boolean;
  hitCeiling: boolean;
}

/** Tolerance for "touching": surfaces this close count as in contact, not overlapping. */
const EPS = 1e-5;
/** Reused between calls to avoid creating garbage every physics step. */
const candidates: Box[] = [];

/**
 * Moves the player box by (dx, dy, dz) one axis at a time (Y, then X, then Z), shortening
 * each axis's movement so the box stops exactly at the first obstacle. Because the movement
 * is clipped rather than checked after the fact, even a very fast player can't tunnel
 * through a thin wall.
 *
 * Moving axes separately is also what makes you slide along walls: if X is blocked, the Z
 * part of your movement still happens.
 */
function collide(
  world: CollisionWorld,
  x: number,
  y: number,
  z: number,
  height: number,
  dx: number,
  dy: number,
  dz: number,
): CollideResult {
  const hw = MOVEMENT.halfWidth;
  world.queryBoxes(
    Math.min(x, x + dx) - hw,
    Math.min(z, z + dz) - hw,
    Math.max(x, x + dx) + hw,
    Math.max(z, z + dz) + hw,
    candidates,
  );

  let minX = x - hw;
  let maxX = x + hw;
  const minZ = z - hw;
  const maxZ = z + hw;
  let minY = y;
  let maxY = y + height;

  // Y axis: only boxes overlapping our footprint can be under or above us.
  let cy = dy;
  for (const b of candidates) {
    if (minX < b.maxX - EPS && maxX > b.minX + EPS && minZ < b.maxZ - EPS && maxZ > b.minZ + EPS) {
      if (cy < 0 && minY >= b.maxY - EPS) cy = Math.max(cy, b.maxY - minY);
      else if (cy > 0 && maxY <= b.minY + EPS) cy = Math.min(cy, b.minY - maxY);
    }
  }
  minY += cy;
  maxY += cy;

  // X axis
  let cx = dx;
  for (const b of candidates) {
    if (minY < b.maxY - EPS && maxY > b.minY + EPS && minZ < b.maxZ - EPS && maxZ > b.minZ + EPS) {
      if (cx > 0 && maxX <= b.minX + EPS) cx = Math.min(cx, b.minX - maxX);
      else if (cx < 0 && minX >= b.maxX - EPS) cx = Math.max(cx, b.maxX - minX);
    }
  }
  minX += cx;
  maxX += cx;

  // Z axis
  let cz = dz;
  for (const b of candidates) {
    if (minY < b.maxY - EPS && maxY > b.minY + EPS && minX < b.maxX - EPS && maxX > b.minX + EPS) {
      if (cz > 0 && maxZ <= b.minZ + EPS) cz = Math.min(cz, b.minZ - maxZ);
      else if (cz < 0 && minZ >= b.maxZ - EPS) cz = Math.max(cz, b.maxZ - minZ);
    }
  }

  return {
    x: x + cx,
    y: y + cy,
    z: z + cz,
    hitX: cx !== dx,
    hitZ: cz !== dz,
    landed: dy < 0 && cy > dy,
    hitCeiling: dy > 0 && cy < dy,
  };
}

/**
 * The classic "step up" trick: lift the player by stepHeight, move horizontally, then drop
 * back down. If that gets further than the plain move and ends standing on something, the
 * obstacle was a low ledge we can walk onto.
 */
function tryStepUp(
  world: CollisionWorld,
  s: MoveState,
  height: number,
  dx: number,
  dz: number,
): CollideResult | null {
  const up = collide(world, s.x, s.y, s.z, height, 0, MOVEMENT.stepHeight, 0);
  const raised = up.y - s.y;
  if (raised <= 1e-4) return null; // no headroom to step
  const across = collide(world, up.x, up.y, up.z, height, dx, 0, dz);
  const down = collide(world, across.x, across.y, across.z, height, 0, -(raised + 0.01), 0);
  if (!down.landed) return null;
  return { ...down, hitX: across.hitX, hitZ: across.hitZ, landed: true, hitCeiling: false };
}

function horizontalDistance(a: { x: number; z: number }, b: { x: number; z: number }): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}
