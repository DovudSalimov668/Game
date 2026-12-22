import { noiseBuffer, type Mixer } from './mixer';
import type { Surface } from './footsteps';
import { spatialMix, type Listener } from './spatial';

/** Overall loudness of one effect before the mixer. */
const LOUDNESS = 0.4;
/** More sounds than this at once are only noise: new quiet ones are skipped. */
const MAX_VOICES = 48;

/**
 * Procedural sound effects. No audio files: each sound is a few oscillator
 * "beeps", glides and bursts of filtered noise, built with the Web Audio API.
 * Phase 9 added the mixer, positions (at()), footsteps and more.
 */
export class Sfx {
  /** Where you are: sounds in the world are mixed for these ears. */
  readonly listener: Listener = { x: 0, y: 0, z: 0, yaw: 0 };
  /** What the next sound connects to: the effects channel, or a panner inside at(). */
  private out: AudioNode | null = null;
  private voices = 0;

  constructor(private readonly mixer: Mixer) {}

  private audio(): AudioContext | null {
    return this.voices < MAX_VOICES ? this.mixer.context : null;
  }

  private get target(): AudioNode {
    return this.out ?? this.mixer.bus('effects');
  }

  /** Counts a playing sound until it ends. */
  private track(source: AudioScheduledSourceNode): void {
    this.voices++;
    source.onended = () => {
      this.voices--;
      source.disconnect();
    };
  }

  /**
   * Plays something at a place in the mall: quieter with distance, in the
   * correct ear, dull through a floor. `play` gets the volume to use.
   */
  at(
    p: { readonly x: number; readonly y: number; readonly z: number } | readonly number[],
    range: number,
    play: (gain: number) => void,
  ): void {
    const ctx = this.audio();
    if (!ctx) return;
    const point = 'x' in p ? p : { x: p[0]!, y: p[1]!, z: p[2]! };
    const mix = spatialMix(this.listener, point, range);
    if (mix.gain <= 0.01) return;
    const pan = ctx.createStereoPanner();
    pan.pan.value = mix.pan;
    let end: AudioNode = pan;
    if (mix.muffled) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 700;
      end = pan.connect(filter);
    }
    end.connect(this.mixer.bus('effects'));
    const before = this.out;
    this.out = pan;
    try {
      play(mix.gain);
    } finally {
      this.out = before;
    }
  }

  /** One short tone. `type` square = retro, sine = soft. */
  private beep(
    freq: number,
    duration: number,
    delay = 0,
    type: OscillatorType = 'square',
    gain = 1,
  ): void {
    const ctx = this.audio();
    // Too quiet to hear (far away). An exponential ramp to exactly 0 is an
    // error in Web Audio, and that would skip the rest of this tick's effects.
    if (!ctx || gain <= 0.01) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(LOUDNESS * 0.3 * gain, t + 0.01);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(amp).connect(this.target);
    this.track(osc);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  click(): void {
    this.beep(880, 0.04, 0, 'triangle', 0.6);
  }

  /** The reel turning. `pitch` rises as it slows down. */
  tick(pitch = 1): void {
    this.beep(320 * pitch, 0.03, 0, 'square', 0.35);
  }

  /** FUSE pressed: a rising zap. */
  start(): void {
    for (let i = 0; i < 4; i++) this.beep(200 + i * 120, 0.08, i * 0.05, 'sawtooth', 0.5);
  }

  /** The result: a chord that gets brighter with the tier. */
  reveal(tier: number): void {
    const root = 330 + tier * 55;
    [1, 1.25, 1.5].forEach((m, i) => this.beep(root * m, 0.35, i * 0.06, 'triangle'));
  }

  /** A jackpot: a little fanfare. */
  jackpot(): void {
    [523, 659, 784, 1047, 784, 1047].forEach((f, i) => this.beep(f, 0.22, i * 0.11, 'square', 0.8));
  }

  /** A short burst of filtered noise: explosions, shotguns, thuds. */
  private noise(duration: number, freq: number, gain = 1, delay = 0): void {
    const ctx = this.audio();
    if (!ctx || gain <= 0.01) return;
    const t = ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = freq;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(LOUDNESS * 0.5 * gain, t);
    amp.gain.linearRampToValueAtTime(0, t + duration);
    source.connect(filter).connect(amp).connect(this.target);
    this.track(source);
    // A random piece of the shared noise, so no two bursts are the same.
    source.start(t, Math.random() * 1.2, duration);
  }

  /** A weapon going off. `kind` comes from combat.json ("laser", "boom"...). `gain` fades with distance. */
  shot(kind: string, gain = 1): void {
    switch (kind) {
      case 'laser':
        this.sweep(1400, 300, 0.12, 'sawtooth', 0.45 * gain);
        break;
      case 'rail':
        this.sweep(2200, 120, 0.35, 'sawtooth', 0.6 * gain);
        this.noise(0.25, 3000, 0.4 * gain);
        break;
      case 'zap':
        this.sweep(900, 1800, 0.1, 'square', 0.4 * gain);
        break;
      case 'boom':
      case 'thump':
        this.noise(0.3, 900, 1 * gain);
        this.beep(70, 0.25, 0, 'sine', 0.8 * gain);
        break;
      case 'tick':
        this.noise(0.04, 5000, 0.35 * gain);
        break;
      case 'whoosh':
      case 'twang':
        this.sweep(300, 900, 0.18, 'triangle', 0.4 * gain);
        break;
      case 'whip':
        this.sweep(2000, 400, 0.12, 'triangle', 0.4 * gain);
        break;
      case 'hum':
        this.sweep(180, 420, 0.2, 'sawtooth', 0.35 * gain);
        break;
      default:
        // thud, clack: a dull hit
        this.noise(0.08, 600, 0.6 * gain);
    }
  }

  /** Something exploded near you. */
  explosion(gain = 1): void {
    this.noise(0.6, 700, 1.2 * gain);
    this.beep(55, 0.4, 0, 'sine', gain);
  }

  /** Your hit landed: a short high tick (a kill gets a double ding). */
  hit(kill: boolean): void {
    this.beep(1700, 0.04, 0, 'square', 0.35);
    if (kill) {
      this.beep(1100, 0.12, 0.06, 'triangle', 0.7);
      this.beep(1650, 0.18, 0.14, 'triangle', 0.7);
    }
  }

  /** You got hurt. */
  hurt(): void {
    this.beep(160, 0.12, 0, 'sawtooth', 0.5);
  }

  /** You were knocked out. */
  death(): void {
    [440, 330, 220, 110].forEach((f, i) => this.beep(f, 0.25, i * 0.14, 'triangle', 0.8));
  }

  /** Weapon overheated. */
  overheat(): void {
    this.sweep(900, 200, 0.5, 'square', 0.45);
    this.noise(0.5, 4000, 0.25);
  }

  /** Bricked: the weapon refused. */
  fizzle(): void {
    this.beep(120, 0.08, 0, 'square', 0.4);
    this.beep(90, 0.1, 0.09, 'square', 0.4);
  }

  /** Ad-Supported's jingle: annoying on purpose. */
  jingle(gain = 1): void {
    [784, 988, 1175, 1568, 1175].forEach((f, i) =>
      this.beep(f, 0.14, i * 0.1, 'square', 0.6 * gain),
    );
  }

  /** A gadget being used. */
  gadget(gain = 1): void {
    this.sweep(500, 1200, 0.15, 'triangle', 0.4 * gain);
  }

  /** Respawn / revive. */
  revive(): void {
    [392, 523, 659, 784].forEach((f, i) => this.beep(f, 0.15, i * 0.07, 'triangle', 0.6));
  }

  // ------------------------------------------------------- Phase 6: robots ---

  /** A security drone spotted someone: a two-tone siren. */
  alarm(gain = 1): void {
    for (let i = 0; i < 3; i++) {
      this.beep(880, 0.16, i * 0.32, 'square', 0.5 * gain);
      this.beep(660, 0.16, i * 0.32 + 0.16, 'square', 0.5 * gain);
    }
  }

  /** Taser crackle. */
  taser(gain = 1): void {
    this.noise(0.12, 6000, 0.5 * gain);
    this.sweep(1200, 2400, 0.08, 'square', 0.3 * gain);
  }

  /** A robot attacking: vacuum nibble, mannequin grab, a boss slam or mop sweep. */
  robotAttack(kind: string, gain = 1): void {
    if (kind === 'vacuum') this.beep(520, 0.05, 0, 'square', 0.4 * gain);
    else if (kind === 'mannequin') this.noise(0.1, 1200, 0.6 * gain);
    else if (kind === 'mech') {
      this.noise(0.4, 400, 1.2 * gain);
      this.beep(45, 0.35, 0, 'sine', gain);
    } else if (kind === 'janitor') {
      this.noise(0.35, 1400, 0.9 * gain);
      this.beep(70, 0.25, 0, 'sine', 0.8 * gain);
    }
  }

  /** The Mech winding up its charge: an engine revving. */
  windup(gain = 1): void {
    this.sweep(80, 320, 0.8, 'sawtooth', 0.6 * gain);
  }

  /** A robot breaking apart. */
  robotDown(kind: string, gain = 1): void {
    const boss = kind === 'mech' || kind === 'janitor';
    this.noise(boss ? 0.9 : 0.3, boss ? 600 : 2500, gain);
    this.sweep(boss ? 300 : 900, 60, 0.4, 'square', 0.4 * gain);
  }

  // -------------------------------------------------- Phase 8: Mall Mayhem ---

  /** The PA: "ding-dong" before an announcement. */
  announce(urgent: boolean): void {
    if (!this.audio()) return;
    const notes = urgent ? [880, 698, 880, 698] : [784, 988, 1175];
    this.through(this.mixer.bus('announcer'), () =>
      notes.forEach((f, i) => this.beep(f, 0.3, i * 0.18, 'sine', 0.9)),
    );
  }

  /** The PA without a voice: a few "mwah"s through a bad speaker. */
  mumble(count: number, delay: number): void {
    const ctx = this.audio();
    if (!ctx) return;
    const speaker = ctx.createBiquadFilter();
    speaker.type = 'bandpass';
    speaker.frequency.value = 900;
    speaker.Q.value = 1.4;
    speaker.connect(this.mixer.bus('announcer'));
    this.through(speaker, () => {
      let t = delay;
      for (let i = 0; i < count; i++) {
        const length = 0.1 + Math.random() * 0.12;
        const pitch = 150 + Math.random() * 55 - (i / count) * 30; // falls at the end
        this.beep(pitch, length, t, 'sawtooth', 1.6);
        this.beep(pitch * 2.02, length, t, 'square', 0.5);
        t += length + (Math.random() < 0.25 ? 0.14 : 0.03);
      }
    });
  }

  private through(node: AudioNode, play: () => void): void {
    const before = this.out;
    this.out = node;
    try {
      play();
    } finally {
      this.out = before;
    }
  }

  /** Wood cracking open. */
  unbox(gain = 1): void {
    this.noise(0.18, 1800, 0.9 * gain);
    this.noise(0.25, 700, 0.7 * gain, 0.09);
    this.beep(660, 0.12, 0.16, 'triangle', 0.5 * gain);
    this.beep(990, 0.18, 0.24, 'triangle', 0.5 * gain);
  }

  /** A wet blob flying. */
  soap(gain = 1): void {
    this.sweep(260, 760, 0.3, 'sine', 0.7 * gain);
  }

  /** The Janitor enters its next phase: a low alarm. */
  bossPhase(gain = 1): void {
    for (let i = 0; i < 3; i++) this.beep(196, 0.22, i * 0.28, 'sawtooth', 0.7 * gain);
    this.noise(0.8, 500, 0.6 * gain);
  }

  /** The hidden door sliding open. */
  secretDoor(): void {
    this.sweep(60, 180, 0.9, 'sawtooth', 0.5);
    [523, 784, 1047].forEach((f, i) => this.beep(f, 0.3, 0.7 + i * 0.12, 'triangle', 0.7));
  }

  /** The results screen. */
  fanfare(): void {
    [523, 523, 523, 698, 880, 784, 880, 1047].forEach((f, i) =>
      this.beep(f, i === 7 ? 0.6 : 0.18, i * 0.15, 'square', 0.7),
    );
  }

  // ------------------------------------------------------ Phase 9: polish ---

  /** A foot on the floor. `gain` includes how hard: sneaking is quiet, landing is loud. */
  footstep(surface: Surface, gain = 1): void {
    const v = 0.92 + Math.random() * 0.16; // no two steps are the same
    switch (surface) {
      case 'tile':
        this.noise(0.045, 2600 * v, 0.55 * gain);
        this.beep(175 * v, 0.05, 0, 'sine', 0.55 * gain);
        break;
      case 'carpet':
        this.noise(0.08, 420 * v, 0.7 * gain);
        break;
      case 'concrete':
        this.noise(0.06, 1300 * v, 0.7 * gain);
        this.beep(110 * v, 0.05, 0, 'sine', 0.45 * gain);
        break;
      case 'metal':
        this.noise(0.035, 3600 * v, 0.45 * gain);
        this.beep(410 * v, 0.1, 0, 'triangle', 0.35 * gain);
        this.beep(655 * v, 0.13, 0.004, 'sine', 0.2 * gain);
        break;
      case 'wood':
        this.noise(0.05, 850 * v, 0.6 * gain);
        this.beep(128 * v, 0.07, 0, 'sine', 0.85 * gain);
        break;
    }
  }

  /** You picked something up: brighter for rarer things. */
  pickup(tier: number): void {
    const base = 440 * 2 ** ((tier - 1) / 6);
    this.beep(base, 0.07, 0, 'triangle', 0.6);
    this.beep(base * 1.5, 0.11, 0.05, 'triangle', 0.6);
    if (tier >= 4) this.beep(base * 2.25, 0.25, 0.11, 'sine', 0.6);
  }

  /** One bite or one gulp. */
  bite(drink: boolean): void {
    if (drink) this.sweep(220, 420, 0.09, 'sine', 0.55);
    else {
      this.noise(0.05, 1500, 0.5);
      this.noise(0.05, 900, 0.4, 0.06);
    }
  }

  /** One crackle of a busy workbench. */
  spark(gain = 1): void {
    this.noise(0.02 + Math.random() * 0.03, 5200, 0.5 * gain);
    if (Math.random() < 0.25) this.sweep(1800, 700, 0.05, 'square', 0.18 * gain);
  }

  /** The elevator arrives. */
  elevatorDing(gain = 1): void {
    this.beep(1319, 0.5, 0, 'sine', 0.7 * gain);
    this.beep(1047, 0.7, 0.22, 'sine', 0.6 * gain);
  }

  /** Someone pinged something. */
  ping(): void {
    this.beep(1175, 0.09, 0, 'sine', 0.8);
    this.beep(1760, 0.18, 0.08, 'sine', 0.8);
  }

  /** Almost out of health: a heartbeat. */
  heartbeat(): void {
    this.beep(62, 0.12, 0, 'sine', 1.6);
    this.beep(54, 0.14, 0.17, 'sine', 1.2);
  }

  /** A tone that glides from one pitch to another. */
  private sweep(
    from: number,
    to: number,
    duration: number,
    type: OscillatorType,
    gain: number,
  ): void {
    const ctx = this.audio();
    if (!ctx || gain <= 0.01) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + duration);
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(LOUDNESS * 0.3 * gain, t + 0.01);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(amp).connect(this.target);
    this.track(osc);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }
}
