import {
  buildCollisionWorld,
  CollisionWorld,
  elevatorCycleMs,
  elevatorState,
  generateMall,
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

describe('Predictor in an elevator (Phase 8)', () => {
  const layout = generateMall('overclock');
  const elevator = layout.elevators[0]!;
  const x = (elevator.minX + elevator.maxX) / 2;
  const z = (elevator.minZ + elevator.maxZ) / 2;
  const still: MoveInput = { moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 };
  const h = layout.floorHeight;

  /** A moment when the cabin just started to go up from the ground floor. */
  function departure(): number {
    for (let t = 1_000_000; t < 1_000_000 + elevatorCycleMs(elevator) * 2; t += 10) {
      const now = elevatorState(elevator, t, h);
      const before = elevatorState(elevator, t - 10, h);
      if (now.floor === null && before.floor === 0 && now.next === 1) return t;
    }
    throw new Error('the elevator never leaves the ground floor');
  }

  it('rides up without corrections while the server confirms late', () => {
    const start = departure() - 500;
    const client = buildCollisionWorld(layout);
    const serverWorld = buildCollisionWorld(layout);
    const p = new Predictor({ x, y: 0.001, z, yaw: 0 });
    const server = createMoveState(x, 0.001, z, 0);
    const LATE = 9; // about 150 ms of unconfirmed inputs
    let worst = 0;
    const steps = 60 * 4;
    for (let i = 0; i < steps; i++) {
      p.step(still, client, DT, start + i * DT * 1000);
      if (i < LATE) continue;
      const done = i - LATE;
      serverWorld.time = start + done * DT * 1000;
      stepMovement(server, still, DT, serverWorld);
      if (done % 3 === 0) {
        const d = p.reconcile({ ack: done + 1, state: { ...server } }, client, DT);
        worst = Math.max(worst, Math.abs(d.dy));
      }
    }
    expect(p.state.y).toBeCloseTo(h, 1);
    expect(worst).toBeLessThan(0.02);
  });

  it('stays smooth going down with 30 Hz server ticks and network jitter', () => {
    // From floor 1 down to the ground floor: the floor drops away under you.
    let start = 0;
    for (let t = 1_000_000; start === 0; t += 10) {
      const now = elevatorState(elevator, t, h);
      const before = elevatorState(elevator, t - 10, h);
      if (now.floor === null && before.floor === 1 && now.next === 0) start = t - 300;
    }
    const client = buildCollisionWorld(layout);
    const serverWorld = buildCollisionWorld(layout);
    const p = new Predictor({ x, y: h + 0.001, z, yaw: 0 });
    const server = createMoveState(x, h + 0.001, z, 0);
    let worst = 0;
    let highest = 0; // how far the feet ever were above or below the cabin floor
    let processed = 0;
    for (let i = 0; i < 60 * 4; i++) {
      const now = start + i * DT * 1000;
      p.step(still, client, DT, now);
      highest = Math.max(highest, Math.abs(p.state.y - elevatorState(elevator, now, h).y));
      if (i % 2 === 1 && i > 12) {
        // One server tick handles two inputs with ONE clock value, up to 25 ms off ours.
        const jitter = ((i * 7) % 50) - 25;
        serverWorld.time = start + (i - 9) * DT * 1000 + jitter;
        for (let k = 0; k < 2 && processed < i - 8; k++) {
          stepMovement(server, still, DT, serverWorld);
          processed++;
        }
        const d = p.reconcile({ ack: processed, state: { ...server } }, client, DT);
        worst = Math.max(worst, Math.abs(d.dy));
      }
    }
    expect(p.state.y).toBeCloseTo(0, 1);
    expect(worst).toBeLessThan(0.02);
    expect(highest).toBeLessThan(0.05);
  });

  it('a replay puts you back on the cabin floor, never under it', () => {
    const start = departure();
    const client = buildCollisionWorld(layout);
    const p = new Predictor({ x, y: 0.001, z, yaw: 0 });
    for (let i = 0; i < 90; i++) p.step(still, client, DT, start + i * DT * 1000);
    // The server is a whole tick behind (it saw our inputs with an older clock).
    const now = client.time;
    const late = createMoveState(x, elevatorState(elevator, now - 33, h).y, z, 0);
    late.grounded = true;
    p.reconcile({ ack: 90, state: late }, client, DT);
    expect(p.state.y).toBeCloseTo(elevatorState(elevator, now, h).y, 3);
    expect(client.time).toBe(now);
  });
});
