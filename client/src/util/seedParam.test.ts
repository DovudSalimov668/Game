import { seedFromString } from '@overclock/shared';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SEED_TEXT, parseSeedParam } from './seedParam';

describe('parseSeedParam', () => {
  it('falls back to the default seed', () => {
    expect(parseSeedParam('')).toEqual({
      seed: seedFromString(DEFAULT_SEED_TEXT),
      label: DEFAULT_SEED_TEXT,
    });
    expect(parseSeedParam('?seed=')).toEqual(parseSeedParam(''));
    expect(parseSeedParam('?seed=%20%20')).toEqual(parseSeedParam(''));
  });

  it('uses numbers as-is', () => {
    expect(parseSeedParam('?seed=12345')).toEqual({ seed: 12345, label: '12345' });
    expect(parseSeedParam('?seed=4294967295').seed).toBe(4294967295);
  });

  it('hashes text seeds (and too-large numbers)', () => {
    expect(parseSeedParam('?seed=pizza-night')).toEqual({
      seed: seedFromString('pizza-night'),
      label: 'pizza-night',
    });
    expect(parseSeedParam('?seed=4294967296').seed).toBe(seedFromString('4294967296'));
  });

  it('sanitizes what will be displayed', () => {
    const { label } = parseSeedParam('?seed=%3Cscript%3Ealert(1)%3C%2Fscript%3Emall');
    expect(label).not.toContain('<');
    expect(label.length).toBeLessThanOrEqual(32);
  });
});
