import { describe, expect, it } from 'vitest';
import { NAME_MAX_LENGTH } from '../constants';
import { isValidSeed, sanitizeChat, sanitizeName } from './names';

describe('sanitizeName', () => {
  it('keeps normal names', () => {
    expect(sanitizeName('Dovud')).toBe('Dovud');
    expect(sanitizeName('Довуд')).toBe('Довуд');
  });

  it('trims and collapses whitespace', () => {
    expect(sanitizeName('   Mall    Rat  ')).toBe('Mall Rat');
  });

  it('strips HTML-ish characters', () => {
    expect(sanitizeName('<script>alert(1)</script>')).toBe('scriptalert(1)/s');
    expect(sanitizeName('<img src=x onerror=alert(1)>')).not.toContain('<');
  });

  it('strips control, zero-width and bidi characters', () => {
    expect(sanitizeName('Bo\u0000b\u001b[31m')).toBe('Bob[31m');
    expect(sanitizeName('Zero\u200bWidth')).toBe('ZeroWidth');
    expect(sanitizeName('\u202eevil')).toBe('evil');
  });

  it(`cuts to ${NAME_MAX_LENGTH} characters without splitting emoji`, () => {
    const long = 'A'.repeat(15) + '🙂🙂';
    const result = sanitizeName(long);
    expect(Array.from(result ?? '')).toHaveLength(NAME_MAX_LENGTH);
    expect(result?.endsWith('🙂')).toBe(true);
  });

  it('rejects non-strings and names that end up empty', () => {
    expect(sanitizeName(42)).toBeNull();
    expect(sanitizeName(null)).toBeNull();
    expect(sanitizeName({ name: 'x' })).toBeNull();
    expect(sanitizeName('   ')).toBeNull();
    expect(sanitizeName('<>&')).toBeNull();
  });

  it('folds full-width look-alike letters', () => {
    expect(sanitizeName('Ｄｏｖｕｄ')).toBe('Dovud');
  });
});

describe('sanitizeChat', () => {
  it('keeps normal text including < and >', () => {
    expect(sanitizeChat('meet at ByteForge <3')).toBe('meet at ByteForge <3');
  });

  it('removes control characters and collapses whitespace', () => {
    expect(sanitizeChat('hi\u0000\n\n there\u202e')).toBe('hi there');
  });

  it('cuts long messages to 200 characters', () => {
    expect(sanitizeChat('a'.repeat(1000))).toHaveLength(200);
  });

  it('rejects empty and non-string messages', () => {
    expect(sanitizeChat('   ')).toBeNull();
    expect(sanitizeChat(12)).toBeNull();
  });
});

describe('isValidSeed', () => {
  it('accepts simple seeds and rejects everything else', () => {
    expect(isValidSeed('dushanbe-2026')).toBe(true);
    expect(isValidSeed('')).toBe(false);
    expect(isValidSeed('has space')).toBe(false);
    expect(isValidSeed('a'.repeat(33))).toBe(false);
  });
});
