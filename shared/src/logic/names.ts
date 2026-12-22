import { CHAT_MAX_LENGTH, NAME_MAX_LENGTH } from '../constants';

/**
 * Cleans a player name typed by a user. Returns `null` if nothing usable is left.
 *
 * Lives in shared/ so the client can preview the exact name the server will
 * use. The SERVER still runs it itself, because a cheater can skip any check
 * that only runs in their own browser.
 *
 * What we remove and why:
 *  - control characters: invisible, can break logs and terminals
 *    (e.g. ANSI escape codes that recolor or clear the host's console),
 *  - zero-width and bidi-override characters: let people make names that look
 *    identical to someone else's, or that render backwards,
 *  - < > & " ' `: we never put names into innerHTML anyway, but stripping
 *    HTML-ish characters is cheap "defense in depth" in case someone later
 *    makes that mistake,
 *  - repeated whitespace.
 */
export function sanitizeName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;

  // Cheap guard: never run the regexes below on a megabyte of text.
  let text = raw.slice(0, 256);

  // NFKC folds look-alike forms (e.g. full-width letters) into normal ones.
  text = text.normalize('NFKC');
  // eslint-disable-next-line no-control-regex -- matching control chars is the whole point here
  text = text.replace(/[\u0000-\u001f\u007f-\u009f]/g, '');
  text = text.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '');
  text = text.replace(/[<>&"'`]/g, '');
  text = text.replace(/\s+/g, ' ').trim();

  // Array.from splits by code point, so an emoji is never cut in half.
  text = Array.from(text).slice(0, NAME_MAX_LENGTH).join('').trim();

  return text.length > 0 ? text : null;
}

/**
 * Cleans a chat message. Same idea as sanitizeName, but longer and it keeps
 * HTML-ish characters, because chat is only ever shown with textContent
 * (people should be able to type "x < y" or "<3").
 */
export function sanitizeChat(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let text = raw.slice(0, CHAT_MAX_LENGTH * 4).normalize('NFKC');
  // eslint-disable-next-line no-control-regex -- matching control chars is the whole point here
  text = text.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ');
  text = text.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '');
  text = text.replace(/\s+/g, ' ').trim();
  text = Array.from(text).slice(0, CHAT_MAX_LENGTH).join('').trim();
  return text.length > 0 ? text : null;
}

/** Valid mall seeds: 1-32 letters, digits, "-" or "_". Safe in URLs, logs and file names. */
export function isValidSeed(seed: string): boolean {
  return /^[A-Za-z0-9_-]{1,32}$/.test(seed);
}
