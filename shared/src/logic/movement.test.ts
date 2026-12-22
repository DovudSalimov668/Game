import { describe, expect, it } from 'vitest';
import { CollisionWorld, type Ramp } from '../physics/collisionWorld';
import { makeBox, type Box } from '../physics/geometry';
import {
  BUTTON,
  createMoveState,
  MOVEMENT,
  stepMovement,
  type MoveInput,
  type MoveState,
} from './movement';

const DT = 1 / MOVEMENT.STEP_HZ;
const FLOOR = makeBox(-50, -1, -50, 50, 0, 50);

function input(partial: Partial<MoveInput> = {}): MoveInput {
  return { moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0, ...partial };
}

function run(state: MoveState, world: CollisionWorld, seconds: number, inp: MoveInput): MoveState {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) stepMovement(state, inp, DT, world);
  return state;
}

describe('stepMovement', () => {
  it('falls and lands on the floor', () => {
    const world = new CollisionWorld([FLOOR]);
    const state = run(createMoveState(0, 3, 0), world, 2, input());
    expect(state.y).toBe(0);
    expect(state.grounded).toBe(true);
    expect(state.vy).toBe(0);
  });

  it('walks forward (yaw 0 = toward -Z) at walking speed', () => {
    const world = new CollisionWorld([FLOOR]);
    const state = run(createMoveState(0, 0, 0), world, 2, input({ moveZ: 1 }));
    expect(state.z).toBeLessThan(-8);
    expect(Math.abs(state.x)).toBeLessThan(1e-9);
    expect(Math.hypot(state.vx, state.vz)).toBeCloseTo(MOVEMENT.WALK_SPEED, 5);
  });

  it('does not walk faster diagonally', () => {
    const world = new CollisionWorld([FLOOR]);
    const state = run(createMoveState(0, 0, 0), world, 2, input({ moveZ: 1, moveX: 1 }));
    expect(Math.hypot(state.vx, state.vz)).toBeCloseTo(MOVEMENT.WALK_SPEED, 5);
  });

  it('stops at a wall and slides along it', () => {
    const wall = makeBox(-50, 0, -5.2, 50, 3, -5);
    const world = new CollisionWorld([FLOOR, wall]);
    // Walk diagonally into the wall: blocked in Z, still sliding in X.
    const state = run(createMoveState(0, 0, 0), world, 3, input({ moveZ: 1, moveX: 1 }));
    expect(state.z).toBeCloseTo(-5 + MOVEMENT.RADIUS, 5);
    expect(state.x).toBeGreaterThan(5);
  });

  it('cannot tunnel through a thin wall even when sprinting', () => {
    const wall = makeBox(-50, 0, -3.05, 50, 3, -3);
    const world = new CollisionWorld([FLOOR, wall]);
    const state = run(
      createMoveState(0, 0, 0),
      world,
      3,
      input({ moveZ: 1, buttons: BUTTON.SPRINT }),
    );
    expect(state.z).toBeGreaterThan(-3);
  });

  it('steps up onto low boxes but is blocked by high ones', () => {
    const low = makeBox(-50, 0, -4, 50, 0.3, -2);
    const world = new CollisionWorld([FLOOR, low]);
    const state = run(createMoveState(0, 0, 0), world, 0.8, input({ moveZ: 1 }));
    expect(state.y).toBeCloseTo(0.3, 5);

    const high = makeBox(-50, 0, -4, 50, 0.6, -2);
    const blocked = run(
      createMoveState(0, 0, 0),
      new CollisionWorld([FLOOR, high]),
      1,
      input({ moveZ: 1 }),
    );
    expect(blocked.y).toBe(0);
    expect(blocked.z).toBeCloseTo(-2 + MOVEMENT.RADIUS, 5);
  });

  it('jumps about 0.9 m high and lands again', () => {
    const world = new CollisionWorld([FLOOR]);
    const state = createMoveState(0, 0, 0);
    run(state, world, 0.1, input()); // settle on the floor
    let peak = 0;
    stepMovement(state, input({ buttons: BUTTON.JUMP }), DT, world);
    for (let i = 0; i < 120; i++) {
      stepMovement(state, input(), DT, world);
      peak = Math.max(peak, state.y);
    }
    expect(peak).toBeGreaterThan(0.8);
    expect(peak).toBeLessThan(1.05);
    expect(state.grounded).toBe(true);
    expect(state.y).toBe(0);
  });

  it('can jump onto a 0.6 m box', () => {
    const box = makeBox(-50, 0, -10, 50, 0.6, -2);
    const world = new CollisionWorld([FLOOR, box]);
    const state = createMoveState(0, 0, -1.2);
    run(state, world, 0.1, input());
    stepMovement(state, input({ moveZ: 1, buttons: BUTTON.JUMP }), DT, world);
    run(state, world, 1, input({ moveZ: 1 }));
    expect(state.y).toBeCloseTo(0.6, 5);
  });

  it('crouches under a low ceiling and cannot stand up there', () => {
    const ceiling = makeBox(-50, 1.4, -10, 50, 2, -3);
    const world = new CollisionWorld([FLOOR, ceiling]);
    // Standing: blocked by the low ceiling.
    const standing = run(createMoveState(0, 0, 0), world, 2, input({ moveZ: 1 }));
    expect(standing.z).toBeGreaterThan(-3);
    // Crouching: fits underneath.
    const crouched = run(
      createMoveState(0, 0, 0),
      world,
      2,
      input({ moveZ: 1, buttons: BUTTON.CROUCH }),
    );
    expect(crouched.z).toBeLessThan(-3.5);
    // Releasing crouch under the ceiling keeps you crouched.
    stepMovement(crouched, input(), DT, world);
    expect(crouched.crouching).toBe(true);
  });

  it('climbs a ramp to the upper floor and steps onto the slab', () => {
    // Ramp along -X from x=10 (y=0) to x=1.34 (y=5), like a west escalator.
    const ramp: Ramp = {
      minX: 1.34,
      maxX: 10,
      minZ: -0.7,
      maxZ: 0.7,
      lowY: 0,
      highY: 5,
      axis: 'x',
      ascending: -1,
    };
    const upperSlab = makeBox(-20, 4.7, -5, 1.34, 5, 5);
    const panels: Box[] = [
      makeBox(1.34, 0, -0.85, 10, 6, -0.7),
      makeBox(1.34, 0, 0.7, 10, 6, 0.85),
    ];
    const world = new CollisionWorld([FLOOR, upperSlab, ...panels], [ramp]);
    // Start on the ground in front of the low end, facing -X (yaw = PI/2).
    const state = createMoveState(12, 0, 0, Math.PI / 2);
    run(state, world, 6, input({ moveZ: 1, yaw: Math.PI / 2 }));
    expect(state.x).toBeLessThan(0);
    expect(state.y).toBeCloseTo(5, 5);
    expect(state.grounded).toBe(true);
  });

  it('walks down a ramp without bouncing into the air', () => {
    const ramp: Ramp = {
      minX: 0,
      maxX: 8.66,
      minZ: -0.7,
      maxZ: 0.7,
      lowY: 0,
      highY: 5,
      axis: 'x',
      ascending: 1,
    };
    const upperSlab = makeBox(8.66, 4.7, -5, 20, 5, 5);
    const world = new CollisionWorld([FLOOR, upperSlab], [ramp]);
    const state = createMoveState(12, 5, 0, Math.PI / 2); // facing -X, down the ramp
    run(state, world, 0.1, input({ yaw: Math.PI / 2 }));
    let airborneSteps = 0;
    for (let i = 0; i < 300; i++) {
      stepMovement(state, input({ moveZ: 1, yaw: Math.PI / 2, buttons: BUTTON.SPRINT }), DT, world);
      if (!state.grounded) airborneSteps++;
    }
    expect(state.y).toBe(0);
    expect(airborneSteps).toBe(0);
  });

  it('drains stamina while sprinting and regenerates afterwards', () => {
    const world = new CollisionWorld([FLOOR]);
    const state = run(
      createMoveState(0, 0, 0),
      world,
      3,
      input({ moveZ: 1, buttons: BUTTON.SPRINT }),
    );
    expect(state.stamina).toBeLessThan(MOVEMENT.STAMINA_MAX - 50);
    run(state, world, 10, input());
    expect(state.stamina).toBe(MOVEMENT.STAMINA_MAX);
  });

  it('stops sprinting when stamina runs out', () => {
    const world = new CollisionWorld([FLOOR]);
    const state = run(
      createMoveState(0, 0, 0),
      world,
      10,
      input({ moveZ: 1, buttons: BUTTON.SPRINT }),
    );
    expect(state.sprinting).toBe(false);
    expect(Math.hypot(state.vx, state.vz)).toBeCloseTo(MOVEMENT.WALK_SPEED, 1);
  });

  it('is deterministic: same inputs give exactly the same state', () => {
    const wall = makeBox(-3, 0, -6, 3, 2, -5);
    const world = new CollisionWorld([FLOOR, wall]);
    const inputs: MoveInput[] = Array.from({ length: 600 }, (_, i) =>
      input({
        moveZ: i % 90 < 60 ? 1 : -1,
        moveX: i % 50 < 25 ? 1 : 0,
        yaw: i * 0.01,
        buttons: (i % 120 === 0 ? BUTTON.JUMP : 0) | (i % 200 < 100 ? BUTTON.SPRINT : 0),
      }),
    );
    const a = createMoveState(0, 2, 0);
    const b = createMoveState(0, 2, 0);
    for (const inp of inputs) stepMovement(a, inp, DT, world);
    for (const inp of inputs) stepMovement(b, inp, DT, world);
    expect(a).toEqual(b);
  });

  it('ignores garbage input values', () => {
    const world = new CollisionWorld([FLOOR]);
    const state = createMoveState(0, 0, 0);
    stepMovement(
      state,
      input({ moveX: Number.NaN, moveZ: 99, yaw: Number.POSITIVE_INFINITY, pitch: 50 }),
      DT,
      world,
    );
    expect(Number.isFinite(state.x)).toBe(true);
    expect(Number.isFinite(state.z)).toBe(true);
    expect(state.pitch).toBeLessThanOrEqual(MOVEMENT.PITCH_LIMIT);
  });
});
