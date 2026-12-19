import { describe, expect, it } from 'vitest';
import { CollisionWorld, makeBox, type Box, type Ramp } from './collision';
import {
  MOVEMENT,
  NO_INPUT,
  createMoveState,
  isSprinting,
  playerBox,
  stepMovement,
  type MoveInput,
  type MoveState,
} from './movement';

/** A big flat floor whose top surface is y = 0. */
const FLOOR = makeBox(-100, -1, -100, 100, 0, 100);

function worldWith(boxes: Box[] = [], ramps: Ramp[] = []): CollisionWorld {
  return new CollisionWorld([FLOOR, ...boxes], ramps);
}

function input(overrides: Partial<MoveInput>): MoveInput {
  return { ...NO_INPUT, ...overrides };
}

/** Runs `seconds` of simulation at a fixed frame rate. */
function simulate(
  world: CollisionWorld,
  start: MoveState,
  move: MoveInput | ((t: number, s: MoveState) => MoveInput),
  seconds: number,
  fps = 60,
  onFrame?: (s: MoveState) => void,
): MoveState {
  let s = start;
  const frames = Math.round(seconds * fps);
  for (let i = 0; i < frames; i++) {
    const inp = typeof move === 'function' ? move(i / fps, s) : move;
    s = stepMovement(s, inp, 1 / fps, world);
    onFrame?.(s);
  }
  return s;
}

function grounded(x = 0, z = 0, y = 0): MoveState {
  return { ...createMoveState(x, y, z), onGround: true };
}

const FORWARD = input({ moveZ: 1 });

describe('stepMovement basics', () => {
  it('stands still on flat ground without drifting', () => {
    const s = simulate(worldWith(), grounded(), NO_INPUT, 5);
    expect(s.x).toBe(0);
    expect(s.y).toBe(0);
    expect(s.z).toBe(0);
    expect(s.onGround).toBe(true);
  });

  it('falls onto the ground and lands', () => {
    const s = simulate(worldWith(), createMoveState(0, 3, 0), NO_INPUT, 2);
    expect(s.y).toBeCloseTo(0, 6);
    expect(s.onGround).toBe(true);
    expect(s.vy).toBe(0);
  });

  it('walks forward (yaw 0 = toward -Z) at walking speed', () => {
    const s = simulate(worldWith(), grounded(), FORWARD, 2);
    expect(s.x).toBeCloseTo(0, 6);
    expect(s.z).toBeLessThan(-7.5);
    expect(Math.hypot(s.vx, s.vz)).toBeCloseTo(MOVEMENT.walkSpeed, 2);
  });

  it('turns with yaw: yaw = π/2 walks toward -X, strafe right walks toward +X', () => {
    const turned = simulate(worldWith(), grounded(), input({ moveZ: 1, yaw: Math.PI / 2 }), 1);
    expect(turned.x).toBeLessThan(-3);
    expect(Math.abs(turned.z)).toBeLessThan(1e-6);

    const strafe = simulate(worldWith(), grounded(), input({ moveX: 1 }), 1);
    expect(strafe.x).toBeGreaterThan(3);
  });

  it('is not faster diagonally', () => {
    const s = simulate(worldWith(), grounded(), input({ moveX: 1, moveZ: 1 }), 2);
    expect(Math.hypot(s.vx, s.vz)).toBeCloseTo(MOVEMENT.walkSpeed, 2);
  });

  it('crouch-walks slower', () => {
    const s = simulate(worldWith(), grounded(), input({ moveZ: 1, crouch: true }), 2);
    expect(s.crouching).toBe(true);
    expect(Math.hypot(s.vx, s.vz)).toBeCloseTo(MOVEMENT.crouchSpeed, 2);
  });

  it('never mutates the state it was given', () => {
    const start = grounded();
    const copy = { ...start };
    stepMovement(start, FORWARD, 1 / 60, worldWith());
    expect(start).toEqual(copy);
  });
});

describe('sprint and stamina', () => {
  const SPRINT = input({ moveZ: 1, sprint: true });

  it('sprints faster than walking and drains stamina', () => {
    const s = simulate(worldWith(), grounded(), SPRINT, 1);
    expect(Math.hypot(s.vx, s.vz)).toBeCloseTo(MOVEMENT.sprintSpeed, 1);
    expect(isSprinting(s)).toBe(true);
    expect(s.stamina).toBeCloseTo(MOVEMENT.staminaMax - MOVEMENT.sprintDrainPerSecond, 0);
  });

  it('becomes exhausted at zero stamina and cannot sprint until it recovers', () => {
    const drained = simulate(worldWith(), grounded(), SPRINT, 5);
    expect(drained.exhausted).toBe(true);
    expect(isSprinting(drained)).toBe(false);

    // Still holding sprint: no sprinting while exhausted, and stamina refills meanwhile.
    const tired = simulate(worldWith(), drained, SPRINT, 1);
    expect(tired.exhausted).toBe(true);
    expect(isSprinting(tired)).toBe(false);
    expect(tired.stamina).toBeGreaterThan(drained.stamina);
    expect(tired.stamina).toBeLessThan(MOVEMENT.staminaRecoverLevel);

    // Once stamina reaches the recover level, sprint unlocks again.
    const rested = simulate(worldWith(), tired, FORWARD, 1);
    expect(rested.stamina).toBeGreaterThanOrEqual(MOVEMENT.staminaRecoverLevel);
    expect(rested.exhausted).toBe(false);
  });

  it('does not sprint backward or while standing still', () => {
    const back = simulate(worldWith(), grounded(), input({ moveZ: -1, sprint: true }), 1);
    expect(Math.hypot(back.vx, back.vz)).toBeCloseTo(MOVEMENT.walkSpeed, 2);
    const still = simulate(worldWith(), grounded(), input({ sprint: true }), 1);
    expect(still.stamina).toBe(MOVEMENT.staminaMax);
  });
});

describe('walls', () => {
  // A wall at z = -3 (its near face), blocking forward movement.
  const wall = makeBox(-10, 0, -4, 10, 3, -3);

  it('stops at a wall exactly at its surface', () => {
    const s = simulate(worldWith([wall]), grounded(), FORWARD, 2);
    expect(s.z).toBeCloseTo(-3 + MOVEMENT.halfWidth, 4);
    expect(s.vz).toBe(0);
  });

  it('slides along a wall when walking into it at an angle', () => {
    const s = simulate(worldWith([wall]), grounded(), input({ moveZ: 1, moveX: 1 }), 2);
    expect(s.z).toBeCloseTo(-3 + MOVEMENT.halfWidth, 4);
    expect(s.x).toBeGreaterThan(3);
  });

  it('cannot tunnel through a thin wall, even at absurd speed', () => {
    const thin = makeBox(-10, 0, -2.05, 10, 3, -2);
    const fast: MoveState = { ...grounded(), vz: -500 };
    const s = stepMovement(fast, NO_INPUT, 1 / 60, worldWith([thin]));
    expect(s.z).toBeGreaterThanOrEqual(-2 + MOVEMENT.halfWidth - 1e-6);
  });

  it('never ends a step inside a wall', () => {
    const w = worldWith([wall, makeBox(2, 0, -10, 3, 3, 10)]);
    let s = grounded();
    for (let i = 0; i < 600; i++) {
      const yaw = (i / 600) * Math.PI * 6;
      s = stepMovement(s, input({ moveZ: 1, yaw, sprint: true }), 1 / 60, w);
      expect(w.overlapsAny(playerBox(s.x, s.y, s.z, MOVEMENT.standHeight))).toBe(false);
    }
  });
});

describe('jumping, steps and ceilings', () => {
  it('jumps about 0.96 m high', () => {
    let peak = 0;
    simulate(
      worldWith(),
      grounded(),
      (t) => input({ jump: t === 0 }),
      1.5,
      240,
      (s) => {
        peak = Math.max(peak, s.y);
      },
    );
    const expected = MOVEMENT.jumpSpeed ** 2 / (2 * MOVEMENT.gravity);
    expect(peak).toBeGreaterThan(expected - 0.03);
    expect(peak).toBeLessThan(expected + 0.01);
  });

  it('cannot jump again in mid-air', () => {
    let peak = 0;
    simulate(worldWith(), grounded(), input({ jump: true }), 0.4, 60, (s) => {
      peak = Math.max(peak, s.y);
    });
    expect(peak).toBeLessThan(1);
  });

  it('walks up a low step (0.3 m) automatically', () => {
    const step = makeBox(-5, 0, -20, 5, 0.3, -2);
    const s = simulate(worldWith([step]), grounded(), FORWARD, 2);
    expect(s.y).toBeCloseTo(0.3, 4);
    expect(s.z).toBeLessThan(-5);
    expect(s.onGround).toBe(true);
  });

  it('is blocked by a high step (0.6 m)', () => {
    const step = makeBox(-5, 0, -20, 5, 0.6, -2);
    const s = simulate(worldWith([step]), grounded(), FORWARD, 2);
    expect(s.y).toBeCloseTo(0, 6);
    expect(s.z).toBeCloseTo(-2 + MOVEMENT.halfWidth, 4);
  });

  it('sticks to the ground when walking down a small step', () => {
    const platform = makeBox(-5, 0, -1, 5, 0.3, 5);
    let airborneFrames = 0;
    const s = simulate(worldWith([platform]), grounded(0, 0, 0.3), FORWARD, 1, 60, (st) => {
      if (!st.onGround) airborneFrames++;
    });
    expect(s.y).toBeCloseTo(0, 6);
    expect(airborneFrames).toBe(0);
  });

  it('bumps its head on a low ceiling', () => {
    const ceiling = makeBox(-5, 2.2, -5, 5, 3, 5);
    let peak = 0;
    simulate(
      worldWith([ceiling]),
      grounded(),
      (t) => input({ jump: t === 0 }),
      1,
      120,
      (s) => {
        peak = Math.max(peak, s.y);
      },
    );
    expect(peak).toBeLessThanOrEqual(2.2 - MOVEMENT.standHeight + 1e-6);
  });
});

describe('crouching', () => {
  const lowCeiling = makeBox(-5, 1.5, -5, 5, 2, 5);

  it('cannot stand up under a low ceiling, and stands up once clear', () => {
    const w = worldWith([lowCeiling]);
    const crouched = simulate(w, grounded(), input({ crouch: true }), 0.2);
    expect(crouched.crouching).toBe(true);

    const stillCrouched = simulate(w, crouched, NO_INPUT, 0.5);
    expect(stillCrouched.crouching).toBe(true);

    // Crawl out from under the ceiling (toward -Z, past z = -5) without holding crouch.
    const out = simulate(w, stillCrouched, FORWARD, 3);
    expect(out.z).toBeLessThan(-5.3);
    expect(out.crouching).toBe(false);
  });

  it('can crouch under a gap that is too low to walk through standing', () => {
    const beam = makeBox(-5, 1.4, -4, 5, 2, -3);
    const standing = simulate(worldWith([beam]), grounded(), FORWARD, 2);
    expect(standing.z).toBeCloseTo(-3 + MOVEMENT.halfWidth, 4);
    const crouching = simulate(worldWith([beam]), grounded(), input({ moveZ: 1, crouch: true }), 3);
    expect(crouching.z).toBeLessThan(-4.3);
  });
});

describe('ramps (escalators)', () => {
  // 30° ramp rising toward -Z from z = -2 (y = 0) to z = -12.39 (y = 6), with a landing.
  const run = 6 / Math.tan(Math.PI / 6);
  const ramp: Ramp = {
    minX: -0.6,
    maxX: 0.6,
    minZ: -2 - run,
    maxZ: -2,
    axis: 'z',
    rise: -1,
    bottomY: 0,
    topY: 6,
  };
  const landing = makeBox(-10, 5.6, -40, 10, 6, -2 - run);
  const rails = [makeBox(-0.8, 0, -2 - run, -0.6, 7, -2), makeBox(0.6, 0, -2 - run, 0.8, 7, -2)];
  const w = worldWith([landing, ...rails], [ramp]);

  it('walks up the ramp onto the upper floor', () => {
    const s = simulate(w, grounded(), FORWARD, 4);
    expect(s.y).toBeCloseTo(6, 4);
    expect(s.z).toBeLessThan(-2 - run - 1);
    expect(s.onGround).toBe(true);
  });

  it('walks down the ramp while staying on it the whole way', () => {
    let airborneFrames = 0;
    const top = grounded(0, -2 - run - 2, 6);
    const s = simulate(w, top, input({ moveZ: 1, yaw: Math.PI }), 4, 60, (st) => {
      if (!st.onGround) airborneFrames++;
    });
    expect(s.y).toBeCloseTo(0, 4);
    expect(s.z).toBeGreaterThan(0);
    expect(airborneFrames).toBeLessThanOrEqual(2);
  });
});

describe('robustness', () => {
  it('is deterministic: same inputs, same result', () => {
    const w = worldWith([makeBox(-10, 0, -6, 10, 3, -5)]);
    const run = () =>
      simulate(
        w,
        grounded(),
        (t) => input({ moveZ: 1, moveX: Math.sin(t * 3), yaw: t, jump: t > 1 && t < 1.1 }),
        3,
      );
    expect(run()).toEqual(run());
  });

  it('gives nearly the same result at 30 and 144 FPS', () => {
    const at30 = simulate(worldWith(), grounded(), FORWARD, 2, 30);
    const at144 = simulate(worldWith(), grounded(), FORWARD, 2, 144);
    expect(Math.abs(at30.z - at144.z)).toBeLessThan(0.05);
  });

  it('clamps nonsense input from a modified client', () => {
    const cheat = input({ moveZ: 1000, moveX: Number.NaN, yaw: Number.POSITIVE_INFINITY });
    const s = simulate(worldWith(), grounded(), cheat, 2);
    expect(Math.hypot(s.vx, s.vz)).toBeLessThanOrEqual(MOVEMENT.walkSpeed + 1e-6);
    expect(Number.isFinite(s.x) && Number.isFinite(s.z)).toBe(true);
  });

  it('simulates at most maxStepTime per call (no teleport after a frozen tab)', () => {
    const s = stepMovement(grounded(), FORWARD, 10, worldWith());
    expect(Math.abs(s.z)).toBeLessThan(MOVEMENT.walkSpeed * MOVEMENT.maxStepTime);
    const bad = stepMovement(grounded(), FORWARD, Number.NaN, worldWith());
    expect(bad.z).toBe(0);
  });
});
