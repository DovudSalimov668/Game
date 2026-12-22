import {
  createMoveState,
  stepMovement,
  type CollisionWorld,
  type InputCommand,
  type MoveInput,
  type MoveState,
  type OwnSnapshot,
  type SpawnPoint,
} from '@overclock/shared';

/**
 * Client-side prediction + server reconciliation for the LOCAL player.
 *
 * Without prediction, pressing W would do nothing until the server's answer
 * comes back: one round trip of lag on every movement. With prediction we run
 * the shared movement code immediately, and ALSO send the input to the server.
 *
 * The server is still the boss. Every snapshot tells us "I've processed your
 * inputs up to seq N, and you are HERE". We then:
 *   1. throw away the inputs the server has already processed (seq <= N),
 *   2. jump to the server's state,
 *   3. re-apply ("replay") the inputs the server hasn't seen yet.
 * If our prediction was right (it usually is: same code), nothing visibly
 * changes. If not (we bumped into another player, or we were cheating), we end
 * up where the server says.
 */
export class Predictor {
  state: MoveState;
  /** Feet position after the previous step, for render interpolation. */
  readonly prev = { x: 0, y: 0, z: 0 };
  /** Inputs the server hasn't confirmed, each with the server time it was made for. */
  private pending: { command: InputCommand; time: number }[] = [];
  private seq = 0;

  constructor(spawn: SpawnPoint) {
    this.state = createMoveState(spawn.x, spawn.y, spawn.z, spawn.yaw);
    this.reset(spawn);
  }

  reset(spawn: SpawnPoint): void {
    this.state = createMoveState(spawn.x, spawn.y, spawn.z, spawn.yaw);
    this.prev.x = spawn.x;
    this.prev.y = spawn.y;
    this.prev.z = spawn.z;
    this.pending = [];
  }

  /** Inputs sent but not yet confirmed by the server. */
  get pendingCount(): number {
    return this.pending.length;
  }

  /**
   * Predicts one step and returns the numbered command to send to the server.
   * `time` is the server time this step stands for: elevators are where the
   * clock says, so a replay has to look at them at the same moment again.
   */
  step(input: MoveInput, world: CollisionWorld, dt: number, time = 0): InputCommand {
    const command: InputCommand = { ...input, seq: ++this.seq };
    this.prev.x = this.state.x;
    this.prev.y = this.state.y;
    this.prev.z = this.state.z;
    world.time = time;
    stepMovement(this.state, command, dt, world);
    this.pending.push({ command, time });
    // Safety valve: if the server stops answering, don't grow forever.
    if (this.pending.length > 240) this.pending.shift();
    return command;
  }

  /**
   * Applies an authoritative snapshot. Returns how far the predicted position
   * moved because of it (0 when the prediction was right), so the renderer can
   * smooth the correction out instead of popping.
   */
  reconcile(
    own: Pick<OwnSnapshot, 'ack' | 'state'>,
    world: CollisionWorld,
    dt: number,
  ): { dx: number; dy: number; dz: number } {
    const before = { x: this.state.x, y: this.state.y, z: this.state.z };
    this.pending = this.pending.filter((p) => p.command.seq > own.ack);
    this.state = { ...own.state };
    const now = world.time;
    for (const { command, time } of this.pending) {
      world.time = time;
      stepMovement(this.state, command, dt, world);
    }
    // The snapshot is a few milliseconds old, and the elevator moved on since.
    world.time = now;
    const platform = this.state.grounded
      ? world.carry(this.state.x, this.state.y, this.state.z)
      : null;
    if (platform !== null) this.state.y = platform;
    const delta = {
      dx: this.state.x - before.x,
      dy: this.state.y - before.y,
      dz: this.state.z - before.z,
    };
    // Shift the interpolation start too, so the blend between steps stays consistent.
    this.prev.x += delta.dx;
    this.prev.y += delta.dy;
    this.prev.z += delta.dz;
    return delta;
  }
}
