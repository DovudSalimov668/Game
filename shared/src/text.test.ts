import { describe, expect, it } from 'vitest';
import { sanitizeDisplayText } from './text';

describe('sanitizeDisplayText', () => {
  it('keeps normal names untouched', () => {
    expect(sanitizeDisplayText('Dovud', 16)).toBe('Dovud');
    expect(sanitizeDisplayText('Ali_99 the Great', 16)).toBe('Ali_99 the Great');
  });

  it('returns an empty string for non-strings', () => {
    expect(sanitizeDisplayText(42, 16)).toBe('');
    expect(sanitizeDisplayText(null, 16)).toBe('');
    expect(sanitizeDisplayText({ name: 'x' }, 16)).toBe('');
  });

  it('strips HTML tags and stray angle brackets', () => {
    expect(sanitizeDisplayText('<img src=x onerror=alert(1)>Bob', 16)).toBe('Bob');
    expect(sanitizeDisplayText('<b>Bold</b>', 16)).toBe('Bold');
    expect(sanitizeDisplayText('a < b > c', 16)).toBe('a b c');
  });

  it('removes control characters and collapses whitespace', () => {
    expect(sanitizeDisplayText('  Line\nBreak\t\tTab \u0000', 32)).toBe('Line Break Tab');
    expect(sanitizeDisplayText('\u001b[31mRED\u001b[0m', 16)).toBe('[31mRED[0m');
  });

  it('removes invisible format characters such as the right-to-left override', () => {
    expect(sanitizeDisplayText('evil\u202Eexe.txt', 32)).toBe('evilexe.txt');
    expect(sanitizeDisplayText('zero\u200Bwidth', 32)).toBe('zerowidth');
  });

  it('limits stacked combining marks (Zalgo text)', () => {
    const zalgo = 'Z' + '\u0301'.repeat(30) + 'a';
    const cleaned = sanitizeDisplayText(zalgo, 16);
    // NFKC may compose the first mark into the letter, so allow 1-3 code points before "a".
    expect(Array.from(cleaned).length).toBeLessThanOrEqual(4);
    expect(cleaned.endsWith('a')).toBe(true);
  });

  it('folds full-width look-alike letters to normal ones', () => {
    expect(sanitizeDisplayText('ＡＤＭＩＮ', 16)).toBe('ADMIN');
  });

  it('truncates by code points without splitting emoji', () => {
    expect(sanitizeDisplayText('abcdefghijklmnopqrstuvwxyz', 16)).toBe('abcdefghijklmnop');
    const result = sanitizeDisplayText('🔥🔥🔥', 2);
    expect(result).toBe('🔥🔥');
  });

  it('trims again after truncation so names never end in a space', () => {
    expect(sanitizeDisplayText('abcdefghijklmno pqrs', 16)).toBe('abcdefghijklmno');
  });
});
