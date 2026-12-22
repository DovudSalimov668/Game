import { createRng, type Rng } from '@overclock/shared';
import { noiseBuffer, type Mixer } from './mixer';

/**
 * Phase 9: mall music that never ends and never repeats exactly. No audio
 * files: a tiny composer writes one bar at a time (chords, a bass, a sparse
 * melody), and a tiny synthesizer plays it through "ceiling speakers".
 */
export interface Note {
  /** Position in the bar, in beats (0 to 4). */
  readonly beat: number;
  readonly beats: number;
  /** MIDI note number: 60 = middle C, 12 = one octave. */
  readonly pitch: number;
  readonly voice: 'keys' | 'bass' | 'bell' | 'hat';
  /** 0 to 1. */
  readonly velocity: number;
}

/** Chord changes of a hundred elevator songs: [root, type]. Four bars per line. */
const PROGRESSIONS: readonly (readonly (readonly [number, 'maj' | 'min' | 'dom'])[])[] = [
  [
    [0, 'maj'],
    [9, 'min'],
    [2, 'min'],
    [7, 'dom'],
  ],
  [
    [5, 'maj'],
    [4, 'min'],
    [2, 'min'],
    [7, 'dom'],
  ],
  [
    [0, 'maj'],
    [4, 'min'],
    [5, 'maj'],
    [7, 'dom'],
  ],
  [
    [9, 'min'],
    [2, 'min'],
    [7, 'dom'],
    [0, 'maj'],
  ],
];
/** Seventh chords: root, third, fifth, seventh, ninth, in half tones. */
const CHORD = { maj: [0, 4, 7, 11, 14], min: [0, 3, 7, 10, 14], dom: [0, 4, 7, 10, 14] } as const;
/** The five notes that never sound wrong over these chords (C major pentatonic). */
const SCALE = [0, 2, 4, 7, 9];

export function composeBar(rng: Rng, bar: number): Note[] {
  const notes: Note[] = [];
  const line = PROGRESSIONS[Math.floor(bar / 4) % PROGRESSIONS.length]!;
  const [root, type] = line[bar % 4]!;
  const chord = CHORD[type];
  // Two soft chords per bar, the second a little late ("swing").
  for (const [beat, beats] of [
    [0, 1.8],
    [rng.chance(0.5) ? 2 : 2.5, 1.4],
  ] as const) {
    for (const step of chord.slice(1)) {
      if (rng.chance(0.12)) continue; // a finger that didn't make it
      notes.push({
        beat: beat + rng.next() * 0.03,
        beats,
        pitch: 60 + ((root + step) % 12) + (step > 11 ? 12 : 0),
        voice: 'keys',
        velocity: 0.35 + rng.next() * 0.15,
      });
    }
  }
  for (const beat of [0, 2]) {
    const fifth = beat === 2 && rng.chance(0.6);
    notes.push({
      beat,
      beats: 1.6,
      pitch: 36 + root + (fifth ? 7 : 0),
      voice: 'bass',
      velocity: 0.7,
    });
  }
  // The melody plays every other bar and leaves gaps: background music shouldn't talk.
  if (bar % 2 === 0) {
    let step = Math.floor(rng.next() * SCALE.length);
    for (let beat = rng.chance(0.5) ? 0 : 1; beat < 4; beat += rng.chance(0.4) ? 0.5 : 1) {
      if (rng.chance(0.35)) continue;
      step = Math.max(0, Math.min(9, step + Math.floor(rng.next() * 3) - 1));
      const pitch = 72 + SCALE[step % 5]! + 12 * Math.floor(step / 5);
      notes.push({ beat, beats: 0.9, pitch, voice: 'bell', velocity: 0.3 + rng.next() * 0.2 });
    }
  }
  for (let beat = 1; beat < 4; beat += 2)
    notes.push({ beat, beats: 0.1, pitch: 0, voice: 'hat', velocity: 0.25 });
  return notes;
}

const frequency = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);

const CALM_BPM = 74;
/** The last minute: the same tune, but in a hurry. */
const URGENT_BPM = 112;
/** Notes are handed to the browser this far ahead, seconds. */
const LOOKAHEAD = 0.7;

export class MallMusic {
  private bar = 0;
  private barStart = 0;
  private queue: Note[] = [];
  private output: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private readonly rng = createRng(0x4d414c4c); // "MALL"
  urgent = false;

  constructor(private readonly mixer: Mixer) {}

  /**
   * Call every frame. `level` 0 to 1: how close you are to the ceiling
   * speakers; `muffled`: you hear it from another room.
   *
   * Why schedule ahead? Frames come at irregular times, and a note that starts
   * 20 ms late is audible. The audio clock is exact, so every note is handed
   * over early with its exact start time.
   */
  update(level: number, muffled: boolean): void {
    const ctx = this.mixer.context;
    if (!ctx) return;
    if (!this.output || !this.filter) {
      this.output = ctx.createGain();
      this.output.gain.value = 0;
      this.filter = ctx.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.filter.frequency.value = 2200;
      this.filter.connect(this.output).connect(this.mixer.bus('music'));
      this.barStart = ctx.currentTime + 0.2;
    }
    const now = ctx.currentTime;
    this.output.gain.setTargetAtTime(level, now, 0.6);
    this.filter.frequency.setTargetAtTime(muffled ? 500 : 2200, now, 0.4);
    // Nobody hears it: don't compute notes, but keep the clock moving.
    const beat = 60 / (this.urgent ? URGENT_BPM : CALM_BPM);
    if (this.barStart < now - 1) this.barStart = now; // the tab was asleep
    while (this.barStart < now + LOOKAHEAD) {
      this.queue = composeBar(this.rng, this.bar++);
      if (level > 0.01) for (const note of this.queue) this.play(ctx, note, beat);
      this.barStart += 4 * beat;
    }
  }

  private play(ctx: AudioContext, note: Note, beat: number): void {
    const t = Math.max(ctx.currentTime, this.barStart + note.beat * beat);
    const length = note.beats * beat;
    const amp = ctx.createGain();
    amp.connect(this.filter!);
    const peak = note.velocity * { keys: 0.09, bass: 0.22, bell: 0.13, hat: 0.05 }[note.voice];
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(peak, t + (note.voice === 'bass' ? 0.03 : 0.012));
    amp.gain.exponentialRampToValueAtTime(0.0001, t + length);
    if (note.voice === 'hat') {
      const source = ctx.createBufferSource();
      source.buffer = noiseBuffer(ctx);
      const high = ctx.createBiquadFilter();
      high.type = 'highpass';
      high.frequency.value = 6000;
      source.connect(high).connect(amp);
      source.start(t, Math.random(), length);
      return;
    }
    const osc = ctx.createOscillator();
    osc.type = note.voice === 'bell' ? 'sine' : 'triangle';
    osc.frequency.value = frequency(note.pitch);
    // A little out of tune, like old speakers.
    osc.detune.value = (note.pitch % 5) * 3 - 6;
    osc.connect(amp);
    osc.start(t);
    osc.stop(t + length + 0.05);
  }
}
