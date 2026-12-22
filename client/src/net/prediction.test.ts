import {
  CollisionWorld,
  makeBox,
  MOVEMENT,
  stepMovement,
  createMoveState,
  type MoveInput,
} from '@overclock/shared';
import { describe, expect, it } from 'vitest';
import { Predictor } from './prediction';

const DT = 1 / MOVEMENT.STEP_HZ;
const world = new CollisionWorld([
  makeBox(-50, -1, -50, 50, 0, 50),
  makeBox(-50, 0, -20.5, 50, 3, -20),
]);
const spawn = { x: 0, y: 0, z: 0, yaw: 0 };
const forward: MoveInput = { moveX: 0, moveZ: 1, yaw: 0, pitch: 0, buttons: 0 };

/** A pretend server: runs the same shared movement for the inputs it received. */
function serverRun(inputs: { seq: number }[], all: MoveInput[]) {
  const state = createMoveState(spawn.x, spawn.y, spawn.z, spawn.yaw);
  for (let i = 0; i < inputs.length; i++) stepMovement(state, all[i]!, DT, world);
  return state;
}

describe('Predictor', () => {
  it('numbers commands and predicts movement immediately', () => {
    const p = new Predictor(spawn);
    const a = p.step(forward, world, DT);
    const b = p.step(forward, world, DT);
    expect([a.seq, b.seq]).toEqual([1, 2]);
    expect(p.state.z).toBeLessThan(0);
    expect(p.pendingCount).toBe(2);
  });

  it('a correct prediction produces no correction', () => {
    const p = new Predictor(spawn);
    const inputs: MoveInput[] = [];
    for (let i = 0; i < 20; i++) {
      inputs.push(forward);
      p.step(forward, world, DT);
    }
    // The server has processed the first 12 of the 20 inputs.
    const server = serverRun(
      inputs.slice(0, 12).map((_, i) => ({ seq: i + 1 })),
      inputs,
    );
    const delta = p.reconcile({ ack: 12, state: server }, world, DT);
    expect(Math.hypot(delta.dx, delta.dy, delta.dz)).toBeLessThan(1e-9);
    expect(p.pendingCount).toBe(8);
  });

  it('a wrong prediction is corrected to where the server says, plus replayed inputs', () => {
    const p = new Predictor(spawn);
    for (let i = 0; i < 20; i++) p.step(forward, world, DT);
    // The server says we were pushed 2 m sideways after input 10.
    const server = createMoveState(2, 0, -1, 0);
    server.grounded = true;
    const delta = p.reconcile({ ack: 10, state: server }, world, DT);
    expect(delta.dx).toBeCloseTo(2, 5);
    // The 10 unconfirmed inputs were replayed on top of the server's state.
    expect(p.state.z).toBeLessThan(-1);
  });
});
