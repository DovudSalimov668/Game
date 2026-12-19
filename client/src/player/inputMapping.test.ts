import { describe, expect, it } from 'vitest';
import { MAX_MOUSE_DELTA, clampMouseDelta, moveInputFromKeys } from './inputMapping';

describe('moveInputFromKeys', () => {
  it('maps WASD and arrows to movement axes', () => {
    expect(moveInputFromKeys(new Set(['KeyW']), 0)).toMatchObject({ moveX: 0, moveZ: 1 });
    expect(moveInputFromKeys(new Set(['ArrowDown', 'KeyD']), 0)).toMatchObject({
      moveX: 1,
      moveZ: -1,
    });
  });

  it('cancels opposite keys', () => {
    expect(moveInputFromKeys(new Set(['KeyA', 'KeyD', 'KeyW', 'KeyS']), 0)).toMatchObject({
      moveX: 0,
      moveZ: 0,
    });
  });

  it('maps actions and passes the yaw through', () => {
    const input = moveInputFromKeys(new Set(['Space', 'ShiftRight', 'KeyC']), 1.5);
    expect(input).toEqual({
      moveX: 0,
      moveZ: 0,
      yaw: 1.5,
      jump: true,
      sprint: true,
      crouch: true,
    });
  });

  it('does not bind Ctrl to anything (Ctrl+W would close the tab)', () => {
    const input = moveInputFromKeys(new Set(['ControlLeft']), 0);
    expect(input.crouch).toBe(false);
  });
});

describe('clampMouseDelta', () => {
  it('passes normal movement and clamps spikes', () => {
    expect(clampMouseDelta(12)).toBe(12);
    expect(clampMouseDelta(-5000)).toBe(-MAX_MOUSE_DELTA);
    expect(clampMouseDelta(Number.NaN)).toBe(0);
  });
});
