import { describe, expect, it } from 'vitest';
import { pickVoice, syllables } from './announcer';
import { stepRange, StepTimer, surfaceAt } from './footsteps';
import { LoopBank } from './loops';
import { Mixer } from './mixer';
import { composeBar, MallMusic } from './music';
import { Sfx } from './sfx';
import { spatialMix } from './spatial';
import { areaOf, createRng, generateMall } from '@overclock/shared';

/** Just enough Web Audio to count sounds, with the browser's rule that a ramp can't end at 0. */
class FakeAudio {
  started = 0;
  stopped = 0;
  state = 'running';
  currentTime = 0;
  sampleRate = 8000;
  destination = {};
  private param() {
    return {
      value: 0,
      setValueAtTime() {},
      setTargetAtTime() {},
      linearRampToValueAtTime() {},
      exponentialRampToValueAtTime(target: number) {
        if (!(target > 0)) throw new RangeError('exponential ramp to 0');
      },
    };
  }
  private node() {
    const p = () => this.param();
    return {
      type: '',
      buffer: null,
      loop: false,
      onended: null as (() => void) | null,
      frequency: p(),
      detune: p(),
      gain: p(),
      pan: p(),
      Q: p(),
      threshold: p(),
      knee: p(),
      ratio: p(),
      attack: p(),
      release: p(),
      connect: (next: unknown) => next,
      disconnect() {},
      start: () => this.started++,
      stop: () => this.stopped++,
    };
  }
  createOscillator = () => this.node();
  createGain = () => this.node();
  createBiquadFilter = () => this.node();
  createBufferSource = () => this.node();
  createStereoPanner = () => this.node();
  createDynamicsCompressor = () => this.node();
  createBuffer = (_: number, length: number) => ({
    getChannelData: () => new Float32Array(length),
  });
}

function setup() {
  const audio = new FakeAudio();
  const mixer = new Mixer(() => audio as unknown as AudioContext);
  mixer.unlock();
  return { audio, mixer, sfx: new Sfx(mixer) };
}

describe('sound effects', () => {
  /** Every effect that takes a distance volume. */
  const distant = (sfx: Sfx, gain: number) => {
    for (const kind of ['laser', 'boom', 'tick', 'hum', 'clack']) sfx.shot(kind, gain);
    for (const kind of ['vacuum', 'mannequin', 'mech', 'janitor', 'drone']) {
      sfx.robotAttack(kind, gain);
      sfx.robotDown(kind, gain);
    }
    for (const s of ['tile', 'carpet', 'concrete', 'metal', 'wood'] as const) sfx.footstep(s, gain);
    sfx.explosion(gain);
    sfx.jingle(gain);
    sfx.gadget(gain);
    sfx.alarm(gain);
    sfx.taser(gain);
    sfx.windup(gain);
    sfx.unbox(gain);
    sfx.soap(gain);
    sfx.bossPhase(gain);
    sfx.spark(gain);
    sfx.elevatorDing(gain);
  };

  it('stay silent when they are too far away, instead of crashing', () => {
    const { audio, sfx } = setup();
    distant(sfx, 0);
    expect(audio.started).toBe(0);
    distant(sfx, 1);
    expect(audio.started).toBeGreaterThan(20);
  });

  it('make no sound before the first click, and never more than a sane number at once', () => {
    const audio = new FakeAudio();
    const sfx = new Sfx(new Mixer(() => audio as unknown as AudioContext));
    sfx.jackpot();
    expect(audio.started).toBe(0);
    const busy = setup();
    for (let i = 0; i < 200; i++) busy.sfx.explosion();
    expect(busy.audio.started).toBeLessThan(60);
  });

  it('are skipped entirely out of range', () => {
    const { audio, sfx } = setup();
    sfx.at({ x: 100, y: 0, z: 0 }, 45, (g) => sfx.explosion(g));
    expect(audio.started).toBe(0);
    sfx.at([3, 0, 0], 45, (g) => sfx.explosion(g));
    expect(audio.started).toBeGreaterThan(0);
  });
});

describe('positions', () => {
  const me = { x: 0, y: 0, z: 0, yaw: 0 }; // looking along -Z: +X is on the right

  it('come from the correct side, and turn with you', () => {
    expect(spatialMix(me, { x: 8, y: 0, z: 0 }, 40).pan).toBeGreaterThan(0.6);
    expect(spatialMix(me, { x: -8, y: 0, z: 0 }, 40).pan).toBeLessThan(-0.6);
    expect(Math.abs(spatialMix(me, { x: 0, y: 0, z: -8 }, 40).pan)).toBeLessThan(0.01);
    // Turned half around, right is left.
    expect(spatialMix({ ...me, yaw: Math.PI }, { x: 8, y: 0, z: 0 }, 40).pan).toBeLessThan(-0.6);
  });

  it('fade with distance and get dull through a floor', () => {
    const gains = [1, 10, 25, 39, 41].map((x) => spatialMix(me, { x, y: 0, z: 0 }, 40).gain);
    for (let i = 1; i < gains.length; i++) expect(gains[i]).toBeLessThan(gains[i - 1]!);
    expect(gains.at(-1)).toBe(0);
    const above = spatialMix(me, { x: 4, y: 5, z: 0 }, 40);
    expect(above.muffled).toBe(true);
    expect(above.gain).toBeLessThan(spatialMix(me, { x: Math.hypot(4, 5), y: 0, z: 0 }, 40).gain);
  });
});

describe('footsteps', () => {
  const layout = generateMall('overclock');
  const steps = (speed: number, seconds: number) => {
    const timer = new StepTimer();
    let count = 0;
    for (let t = 0; t < seconds; t += 1 / 60) if (timer.update(1 / 60, speed, true)) count++;
    return count;
  };

  it('follow the distance: none standing still, more when faster', () => {
    expect(steps(0, 5)).toBe(0);
    expect(steps(4.6, 5)).toBeGreaterThan(10);
    expect(steps(4.6, 5)).toBeLessThan(16);
    expect(steps(7, 5)).toBeGreaterThan(steps(4.6, 5));
  });

  it('are the same at any frame rate', () => {
    const at = (fps: number) => {
      const timer = new StepTimer();
      let n = 0;
      for (let i = 0; i < fps * 10; i++) if (timer.update(1 / fps, 4.6, true)) n++;
      return n;
    };
    expect(Math.abs(at(30) - at(144))).toBeLessThanOrEqual(1);
  });

  it('a jump is silent, the landing is not', () => {
    const timer = new StepTimer();
    timer.update(0.1, 4, true);
    expect(timer.update(0.5, 4, false)).toBeNull();
    expect(timer.update(0.5, 4, true)).toBe('land');
    expect(stepRange(2, true)).toBeLessThan(stepRange(4.6, false));
    expect(stepRange(7, false)).toBeGreaterThan(stepRange(4.6, false));
  });

  it('sound like the floor you walk on', () => {
    const middle = (r: { minX: number; maxX: number; minZ: number; maxZ: number }) =>
      [(r.minX + r.maxX) / 2, (r.minZ + r.maxZ) / 2] as const;
    const at = (r: Parameters<typeof middle>[0], y: number) => {
      const [x, z] = middle(r);
      return surfaceAt(layout, x, y, z);
    };
    expect(at(layout.elevators[0]!, 0)).toBe('metal');
    expect(at(areaOf(layout, 'parking'), -5)).toBe('concrete');
    expect(at(areaOf(layout, 'foodcourt'), 10)).toBe('wood');
    expect(at(areaOf(layout, 'serverroom'), -5)).toBe('metal');
    expect(surfaceAt(layout, 30, 0, 0)).toBe('tile');
    const arcade = layout.stores.find((s) => s.zone === 'arcade')!;
    expect(at(arcade, arcade.floor * 5)).toBe('carpet');
  });
});

describe('music and loops', () => {
  it('the composer stays in the bar and on real notes', () => {
    const rng = createRng(1);
    for (let bar = 0; bar < 64; bar++) {
      const notes = composeBar(rng, bar);
      expect(notes.some((n) => n.voice === 'bass')).toBe(true);
      for (const n of notes) {
        expect(n.beat).toBeGreaterThanOrEqual(0);
        expect(n.beat).toBeLessThan(4);
        expect(n.velocity).toBeGreaterThan(0);
        if (n.voice !== 'hat') expect(n.pitch).toBeGreaterThanOrEqual(36);
        expect(n.pitch).toBeLessThanOrEqual(96);
      }
    }
  });

  it('notes are scheduled ahead, once each, and not at all when nobody hears them', () => {
    const { audio, mixer } = setup();
    const music = new MallMusic(mixer);
    music.update(1, false);
    const first = audio.started;
    expect(first).toBeGreaterThan(3);
    for (let i = 0; i < 10; i++) music.update(1, false); // same moment: nothing new
    expect(audio.started).toBe(first);
    audio.currentTime = 4;
    music.update(1, false);
    expect(audio.started).toBeGreaterThan(first);
    const heard = audio.started;
    audio.currentTime = 9;
    music.update(0, false);
    expect(audio.started).toBe(heard);
  });

  it('loops start when you come near and stop when you leave', () => {
    const { audio, mixer } = setup();
    const loops = new LoopBank(mixer);
    loops.set('drone', 0);
    expect(audio.started).toBe(0);
    loops.set('drone', 0.5, -0.4);
    loops.set('drone', 0.6, -0.2);
    expect(audio.started).toBe(3); // two tones and the noise, once
    loops.set('drone', 0);
    audio.currentTime = 5;
    loops.set('drone', 0);
    expect(audio.stopped).toBe(3);
    expect(loops.active).toEqual([]);
  });
});

describe('the PA voice', () => {
  it('only ever uses a voice installed on this computer', () => {
    const online = { name: 'Google US English', lang: 'en-US', localService: false };
    const russian = { name: 'Irina', lang: 'ru-RU', localService: true };
    const local = { name: 'Zira', lang: 'en-US', localService: true };
    expect(pickVoice([online])).toBeNull();
    expect(pickVoice([online, russian])).toBeNull();
    expect(pickVoice([online, russian, local])).toBe(local);
    expect(pickVoice([])).toBeNull();
  });

  it('mumbles about as long as the sentence', () => {
    expect(syllables('1 minute until closing!')).toBeGreaterThan(5);
    expect(syllables('hm')).toBe(2);
    expect(syllables('a e i o u '.repeat(40))).toBe(14);
  });
});
