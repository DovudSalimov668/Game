import { afterEach, describe, expect, it, vi } from 'vitest';
import { Sfx } from './sfx';

/** Just enough Web Audio to record notes, with the browser's rule that a ramp can't end at 0. */
class FakeAudio {
  static started = 0;
  currentTime = 0;
  sampleRate = 8000;
  destination = {};
  private param() {
    return {
      value: 0,
      setValueAtTime() {},
      exponentialRampToValueAtTime(target: number) {
        if (target <= 0) throw new RangeError('exponential ramp to 0');
      },
    };
  }
  private node() {
    const node = {
      type: '',
      buffer: null,
      frequency: this.param(),
      gain: this.param(),
      connect: (next: unknown) => next,
      start: () => FakeAudio.started++,
      stop() {},
    };
    return node;
  }
  createOscillator = () => this.node();
  createGain = () => this.node();
  createBiquadFilter = () => this.node();
  createBufferSource = () => this.node();
  createBuffer = (_: number, length: number) => ({
    getChannelData: () => new Float32Array(length),
  });
}

describe('sound effects', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** Every effect that takes a distance volume. */
  const distant = (sfx: Sfx, gain: number) => {
    for (const kind of ['laser', 'boom', 'tick', 'hum', 'clack']) sfx.shot(kind, gain);
    for (const kind of ['vacuum', 'mannequin', 'mech', 'janitor', 'drone']) {
      sfx.robotAttack(kind, gain);
      sfx.robotDown(kind, gain);
    }
    sfx.explosion(gain);
    sfx.jingle(gain);
    sfx.gadget(gain);
    sfx.alarm(gain);
    sfx.taser(gain);
    sfx.windup(gain);
    sfx.unbox(gain);
    sfx.soap(gain);
    sfx.bossPhase(gain);
  };

  it('stay silent when they are too far away, instead of crashing', () => {
    vi.stubGlobal('window', { AudioContext: FakeAudio });
    const sfx = new Sfx();
    FakeAudio.started = 0;
    distant(sfx, 0);
    expect(FakeAudio.started).toBe(0);
    distant(sfx, 1);
    expect(FakeAudio.started).toBeGreaterThan(20);
  });
});
