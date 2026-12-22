import { BUTTON, MOVEMENT, type InputCommand } from '@overclock/shared';
import { describe, expect, it } from 'vitest';
import { Game } from './Game';

const SETTINGS = { seed: 'overclock', matchMinutes: 10, difficulty: 'normal' } as const;
const STEP = 1 / MOVEMENT.STEP_HZ;

function forward(seq: number, yaw: number): InputCommand {
  return { seq, moveX: 0, moveZ: 1, yaw, pitch: 0, buttons: 0 };
}

describe('Game', () => {
  it('spawns players on spawn points of the generated mall', () => {
    const game = new Game(SETTINGS, 0, () => 0);
    const spawn = game.addPlayer('p1');
    expect(game.layout.spawnPoints).toContainEqual(spawn);
  });

  it('spreads players over different spawn points', () => {
    const game = new Game(SETTINGS, 0, () => 0.5);
    const a = game.addPlayer('p1');
    const b = game.addPlayer('p2');
    expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeGreaterThan(10);
  });

  it('simulates queued inputs and acknowledges the last one', () => {
    const game = new Game(SETTINGS, 0, () => 0);
    const spawn = game.addPlayer('p1');
    game.queueInputs('p1', [forward(1, spawn.yaw), forward(2, spawn.yaw)]);
    game.tick(2 * STEP);
    const snap = game.snapshotFor('p1', 1000, 0);
    expect(snap.you?.ack).toBe(2);
    const moved = Math.hypot(snap.you!.state.x - spawn.x, snap.you!.state.z - spawn.z);
    expect(moved).toBeGreaterThan(0);
  });

  it('a speed hacker gets no extra steps: flooding inputs is capped by real time', () => {
    const game = new Game(SETTINGS, 0, () => 0);
    const spawn = game.addPlayer('cheater');
    // 600 inputs (10 seconds worth) arrive in one go...
    for (let seq = 1; seq <= 600; seq += 10) {
      game.queueInputs(
        'cheater',
        Array.from({ length: 10 }, (_, i) => forward(seq + i, spawn.yaw)),
      );
    }
    // ...but only one second of real time passes.
    for (let i = 0; i < 30; i++) game.tick(1 / 30);
    const snap = game.snapshotFor('cheater', 0, 0)!;
    const moved = Math.hypot(snap.you!.state.x - spawn.x, snap.you!.state.z - spawn.z);
    // One second of walking is at most WALK_SPEED metres (plus a little rounding).
    expect(moved).toBeLessThanOrEqual(MOVEMENT.WALK_SPEED + 0.01);
  });

  it('ignores replayed or out-of-order input numbers', () => {
    const game = new Game(SETTINGS, 0, () => 0);
    const spawn = game.addPlayer('p1');
    game.queueInputs('p1', [forward(5, spawn.yaw)]);
    game.queueInputs('p1', [forward(5, spawn.yaw), forward(3, spawn.yaw)]);
    game.tick(1);
    expect(game.snapshotFor('p1', 0, 0).you?.ack).toBe(5);
    expect(game.getPlayer('p1')?.queue.length).toBe(0);
  });

  it('jump input is processed exactly as the client would', () => {
    const game = new Game(SETTINGS, 0, () => 0);
    const spawn = game.addPlayer('p1');
    // Settle on the floor first.
    game.queueInputs(
      'p1',
      Array.from({ length: 10 }, (_, i) => ({ ...forward(i + 1, spawn.yaw), moveZ: 0 })),
    );
    game.tick(10 * STEP);
    game.queueInputs('p1', [{ ...forward(11, spawn.yaw), moveZ: 0, buttons: BUTTON.JUMP }]);
    game.tick(STEP);
    expect(game.getPlayer('p1')!.state.y).toBeGreaterThan(spawn.y);
  });

  it('only sends players within the interest radius', () => {
    const game = new Game(SETTINGS, 0, () => 0);
    game.addPlayer('a');
    game.addPlayer('b');
    const b = game.getPlayer('b')!;
    const a = game.getPlayer('a')!;
    b.state.x = a.state.x + 10;
    b.state.z = a.state.z;
    expect(game.snapshotFor('a', 0, 0).players.map((p) => p.id)).toEqual(['b']);
    b.state.x = a.state.x + 500;
    expect(game.snapshotFor('a', 0, 0).players).toEqual([]);
  });

  it('ends when the timer runs out', () => {
    const game = new Game({ ...SETTINGS, matchMinutes: 10 }, 1000);
    expect(game.isOver(1000 + 10 * 60_000 - 1)).toBe(false);
    expect(game.isOver(1000 + 10 * 60_000)).toBe(true);
  });
});
