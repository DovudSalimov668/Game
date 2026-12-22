import type { Settings } from '../settings';

export type Channel = 'effects' | 'music' | 'announcer';
const CHANNELS: readonly Channel[] = ['effects', 'music', 'announcer'];

/**
 * Phase 9: the mixing desk. Every sound goes into one of three channels, each
 * with its own volume, then through a master volume and a limiter:
 *
 *   effects ──┐
 *   music ────┼─► master ─► limiter ─► speakers
 *   announcer ┘
 *
 * The limiter turns the volume down for a moment when a lot happens at once
 * (eight players, three explosions), where the sum would otherwise crackle.
 *
 * Browsers only allow sound after the player clicked or pressed something, so
 * the AudioContext is created on the first of those (see unlock()).
 */
export class Mixer {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private readonly buses = new Map<Channel, GainNode>();
  private unlocked = false;
  private volume: Settings['volume'] = { master: 1, effects: 1, music: 1, announcer: 1 };

  constructor(private readonly create: () => AudioContext | null = createContext) {}

  /** The player interacted with the page: sound is allowed from now on. */
  unlock(): void {
    this.unlocked = true;
    if (this.ctx?.state === 'suspended') void this.ctx.resume();
  }

  setVolume(volume: Settings['volume']): void {
    this.volume = volume;
    if (!this.ctx) return;
    // A short glide instead of a jump: jumps in volume are heard as clicks.
    const t = this.ctx.currentTime;
    this.master!.gain.setTargetAtTime(volume.master, t, 0.03);
    for (const channel of CHANNELS)
      this.buses.get(channel)!.gain.setTargetAtTime(volume[channel], t, 0.03);
  }

  /** How loud a channel is overall, 0 to 1 (for the PA voice, which bypasses the desk). */
  level(channel: Channel): number {
    return this.volume.master * this.volume[channel];
  }

  /** The audio context, or null while sound isn't possible. */
  get context(): AudioContext | null {
    if (this.ctx || !this.unlocked) return this.ctx;
    const ctx = this.create();
    if (!ctx) return null;
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume.master;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.15;
    this.master.connect(limiter).connect(ctx.destination);
    for (const channel of CHANNELS) {
      const bus = ctx.createGain();
      bus.gain.value = this.volume[channel];
      bus.connect(this.master);
      this.buses.set(channel, bus);
    }
    return ctx;
  }

  /** Where a sound of this channel connects to. Only valid when `context` isn't null. */
  bus(channel: Channel): AudioNode {
    return this.buses.get(channel)!;
  }
}

function createContext(): AudioContext | null {
  try {
    return new AudioContext();
  } catch {
    return null; // no sound card, or blocked: the game just stays silent
  }
}

/** Two seconds of white noise, made once and shared by all noisy sounds. */
const noiseCache = new WeakMap<AudioContext, AudioBuffer>();
export function noiseBuffer(ctx: AudioContext): AudioBuffer {
  let buffer = noiseCache.get(ctx);
  if (!buffer) {
    buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noiseCache.set(ctx, buffer);
  }
  return buffer;
}
