/**
 * Cleans text that one player types and other players will see (names, chat, device labels).
 *
 * Defense in depth: the client never puts user text into innerHTML (ESLint enforces that),
 * so this function isn't our only XSS protection. It also removes tricks that are harmful
 * even when rendered as plain text:
 *   - control characters (newlines, NUL, terminal escape codes in server logs)
 *   - invisible "format" characters, including the right-to-left override U+202E, which can
 *     make "evil.exe" display as "exe.live" and is a classic spoofing trick
 *   - "Zalgo" text: dozens of stacked combining marks that draw over other UI
 *   - HTML tags, as the spec requires
 */
export function sanitizeDisplayText(input: unknown, maxLength: number): string {
  if (typeof input !== 'string') {
    return '';
  }

  const cleaned = input
    // NFKC folds look-alike forms (full-width letters, ligatures) into normal characters.
    .normalize('NFKC')
    // Whitespace first: newlines and tabs are control characters too, and deleting them
    // outright would glue words together ("Line\nBreak" -> "LineBreak").
    .replace(/\s+/g, ' ')
    // \p{Cc} = control chars, \p{Cf} = invisible format chars (zero-width, bidi overrides).
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    // Allow at most 2 stacked combining marks (enough for real accents, not for Zalgo).
    .replace(/(\p{M}{2})\p{M}+/gu, '$1')
    // Strip real tags (`<` directly followed by a letter or `/`, like browsers parse them),
    // then any leftover angle brackets, so "a < b" survives as text but "<img ...>" doesn't.
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/[<>]/g, '')
    .replace(/ {2,}/g, ' ')
    .trim();

  // Cut by code points, not UTF-16 units, so an emoji is never sliced in half.
  return Array.from(cleaned).slice(0, maxLength).join('').trim();
}
