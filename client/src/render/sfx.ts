/**
 * Tiny procedural sound effects for the fusion reel (Phase 4) and combat
 * (Phase 5). No audio files: each sound is a few oscillator "beeps" or a burst
 * of noise built with the Web Audio API.
 * The full audio system (footsteps, PA announcements, music) is Phase 9.
 *
 * Browsers only allow sound after the user clicked something, so the
 * AudioContext is created on first use (always after a click here).
 */
export class Sfx {
  private ctx: AudioContext | null = null;
  volume = 0.25;

  private audio(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    this.ctx = new Ctor();
    return this.ctx;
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
    if (!ctx || this.volume <= 0 || gain <= 0.01) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(this.volume * 0.3 * gain, t + 0.01);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(amp).connect(ctx.destination);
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
    if (!ctx || this.volume <= 0 || gain <= 0.01) return;
    const t = ctx.currentTime + delay;
    const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = freq;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(this.volume * 0.5 * gain, t);
    source.connect(filter).connect(amp).connect(ctx.destination);
    source.start(t);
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
    const notes = urgent ? [880, 698, 880, 698] : [784, 988, 1175];
    notes.forEach((f, i) => this.beep(f, 0.3, i * 0.18, 'sine', 0.9));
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

  /** A tone that glides from one pitch to another. */
  private sweep(
    from: number,
    to: number,
    duration: number,
    type: OscillatorType,
    gain: number,
  ): void {
    const ctx = this.audio();
    if (!ctx || this.volume <= 0 || gain <= 0.01) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + duration);
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(this.volume * 0.3 * gain, t + 0.01);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(amp).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }
}
