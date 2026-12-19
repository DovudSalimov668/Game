/**
 * Reads the mall seed from the page URL: `?seed=pizza-night` or `?seed=12345`.
 * In Phase 2 the server picks the seed for everyone; until then the URL decides, and every
 * tab with the same seed builds the exact same mall.
 */
import { sanitizeDisplayText, seedFromString } from '@overclock/shared';

export const DEFAULT_SEED_TEXT = 'overclock';
const MAX_SEED_TEXT = 32;

export interface SeedChoice {
  /** 32-bit seed for generateMall. */
  seed: number;
  /** What to show the player. */
  label: string;
}

export function parseSeedParam(search: string): SeedChoice {
  const raw = new URLSearchParams(search).get('seed') ?? '';
  // The URL is user input like any other: clean it before it's ever displayed.
  const text = sanitizeDisplayText(raw, MAX_SEED_TEXT) || DEFAULT_SEED_TEXT;
  if (/^\d{1,10}$/.test(text) && Number(text) <= 0xffffffff) {
    return { seed: Number(text) >>> 0, label: text };
  }
  return { seed: seedFromString(text), label: text };
}
