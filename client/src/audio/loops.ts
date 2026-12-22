import { noiseBuffer, type Mixer } from './mixer';

/** Sounds that go on and on: their volume follows the distance every frame. */
export type LoopId =
  'air' | 'rumble' | 'servers' | 'kitchen' | 'elevator' | 'escalator' | 'drone' | 'vacuum';

interface Recipe {
  /** Oscillators: [shape, Hz, volume]. */
  readonly tones: readonly (readonly [OscillatorType, number, number])[];
  /** Noise through a filter: [filter, Hz, volume]. */
  readonly noise?: readonly [BiquadFilterType, number, number];
  readonly channel: 'effects' | 'music';
}

const RECIPES: Record<LoopId, Recipe> = {
  // Air conditioning: the sound of an empty mall.
  air: { tones: [['sine', 58, 0.05]], noise: ['lowpass', 260, 0.16], channel: 'music' },
  rumble: {
    tones: [
      ['sine', 38, 0.22],
      ['sine', 57, 0.08],
    ],
    noise: ['lowpass', 110, 0.3],
    channel: 'music',
  },
  servers: {
    tones: [
      ['triangle', 232, 0.03],
      ['sine', 466, 0.015],
    ],
    noise: ['bandpass', 1400, 0.12],
    channel: 'music',
  },
  kitchen: { tones: [], noise: ['bandpass', 3200, 0.1], channel: 'effects' },
  elevator: {
    tones: [
      ['triangle', 74, 0.16],
      ['sine', 148, 0.08],
    ],
    channel: 'effects',
  },
  escalator: {
    tones: [['triangle', 49, 0.06]],
    noise: ['bandpass', 420, 0.12],
    channel: 'effects',
  },
  drone: {
    tones: [
      ['sawtooth', 171, 0.05],
      ['sawtooth', 177, 0.05],
    ],
    noise: ['bandpass', 900, 0.04],
    channel: 'effects',
  },
  vacuum: {
    tones: [
      ['sawtooth', 118, 0.035],
      ['triangle', 236, 0.04],
    ],
    noise: ['bandpass', 1900, 0.07],
    channel: 'effects',
  },
};

interface Loop {
  readonly gain: GainNode;
  readonly pan: StereoPannerNode;
  readonly stop: () => void;
  silentSince: number | null;
}

/** Quiet loops are switched off after this many seconds, so they cost nothing. */
const LINGER = 2;

export class LoopBank {
  private readonly running = new Map<LoopId, Loop>();

  constructor(private readonly mixer: Mixer) {}

  /** Sets how loud a loop is right now. Starts it when needed, stops it when it's silent. */
  set(id: LoopId, level: number, pan = 0): void {
    const ctx = this.mixer.context;
    if (!ctx) return;
    let loop = this.running.get(id);
    const now = ctx.currentTime;
    if (level < 0.005) {
      if (!loop) return;
      loop.gain.gain.setTargetAtTime(0, now, 0.25);
      loop.silentSince ??= now;
      if (now - loop.silentSince > LINGER) {
        loop.stop();
        this.running.delete(id);
      }
      return;
    }
    if (!loop) {
      loop = this.start(ctx, RECIPES[id]);
      this.running.set(id, loop);
    }
    loop.silentSince = null;
    loop.gain.gain.setTargetAtTime(level, now, 0.12);
    loop.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), now, 0.08);
  }

  /** Back to the lobby. */
  silence(): void {
    for (const loop of this.running.values()) loop.stop();
    this.running.clear();
  }

  get active(): LoopId[] {
    return [...this.running.keys()];
  }

  private start(ctx: AudioContext, recipe: Recipe): Loop {
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const pan = ctx.createStereoPanner();
    gain.connect(pan).connect(this.mixer.bus(recipe.channel));
    const sources: AudioScheduledSourceNode[] = [];
    for (const [type, hz, volume] of recipe.tones) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = hz;
      const level = ctx.createGain();
      level.gain.value = volume;
      osc.connect(level).connect(gain);
      osc.start();
      sources.push(osc);
    }
    if (recipe.noise) {
      const [type, hz, volume] = recipe.noise;
      const source = ctx.createBufferSource();
      source.buffer = noiseBuffer(ctx);
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = hz;
      const level = ctx.createGain();
      level.gain.value = volume;
      source.connect(filter).connect(level).connect(gain);
      source.start();
      sources.push(source);
    }
    return {
      gain,
      pan,
      silentSince: null,
      stop: () => {
        for (const s of sources) s.stop();
        pan.disconnect();
      },
    };
  }
}
