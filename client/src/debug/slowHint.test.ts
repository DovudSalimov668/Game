import { describe, expect, it } from 'vitest';
import { SlowHint } from './slowHint';

/** Plays `seconds` at a frame rate and counts the hints. */
function play(hint: SlowHint, seconds: number, fps: number): number {
  let hints = 0;
  for (let t = 0; t < seconds; t += 1 / fps) if (hint.update(1 / fps, fps)) hints++;
  return hints;
}

describe('low FPS hint', () => {
  it('comes once, after it was slow for a while', () => {
    const hint = new SlowHint();
    expect(play(hint, 12, 20)).toBe(0); // still starting up
    expect(play(hint, 60, 20)).toBe(1);
    expect(play(hint, 60, 20)).toBe(0);
  });

  it('never comes when only a moment is slow', () => {
    const hint = new SlowHint();
    for (let i = 0; i < 10; i++) {
      expect(play(hint, 10, 60)).toBe(0);
      expect(play(hint, 4, 15)).toBe(0);
    }
  });
});
