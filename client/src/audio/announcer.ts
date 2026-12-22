import type { Mixer } from './mixer';
import type { Sfx } from './sfx';

/**
 * Phase 9: the mall PA. First the chime, then a voice.
 *
 * The voice is the browser's own speech engine, but only with a voice that is
 * INSTALLED on this computer (`localService`). Browsers also offer online
 * voices; those would send every announcement, with your friends' names in it,
 * to somebody's server, and the game promises to work without the internet.
 * Without an installed English voice you get the classic mall speaker:
 * "mwah-mwah mwah".
 */
export class Announcer {
  voice = true;

  constructor(
    private readonly mixer: Mixer,
    private readonly sfx: Sfx,
    private readonly speech: SpeechSynthesis | null = browserSpeech(),
  ) {
    // Chrome loads its voices in the background: asking once starts that.
    this.speech?.getVoices();
  }

  say(text: string, urgent: boolean): void {
    this.sfx.announce(urgent);
    if (this.mixer.level('announcer') <= 0.01) return;
    const voice = this.voice ? pickVoice(this.speech?.getVoices() ?? []) : null;
    if (!voice || !this.speech) {
      this.sfx.mumble(syllables(text), 0.75);
      return;
    }
    const words = new SpeechSynthesisUtterance(text);
    words.voice = voice;
    words.lang = voice.lang;
    words.volume = Math.min(1, this.mixer.level('announcer'));
    words.rate = urgent ? 1.1 : 0.95;
    words.pitch = 0.9;
    // A new announcement interrupts the old one: it's more important.
    this.speech.cancel();
    setTimeout(() => this.speech?.speak(words), 650); // after the chime
  }

  stop(): void {
    this.speech?.cancel();
  }
}

/** An installed English voice, never an online one. */
export function pickVoice(
  voices: readonly Pick<SpeechSynthesisVoice, 'lang' | 'localService' | 'name'>[],
): SpeechSynthesisVoice | null {
  const local = voices.filter((v) => v.localService && /^en\b/i.test(v.lang));
  return ((local.find((v) => /^en-US/i.test(v.lang)) ?? local[0]) as SpeechSynthesisVoice) ?? null;
}

/** Roughly how many syllables a sentence has: groups of vowels, at most 14. */
export function syllables(text: string): number {
  return Math.max(2, Math.min(14, (text.match(/[aeiouy]+|\d/gi) ?? []).length));
}

function browserSpeech(): SpeechSynthesis | null {
  return typeof window !== 'undefined' && 'speechSynthesis' in window
    ? window.speechSynthesis
    : null;
}
