import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../rng';
import {
  APPEARANCE_COLORS,
  APPEARANCE_OPTIONS,
  clampHeight,
  DEFAULT_APPEARANCE,
  HEIGHT_MAX,
  HEIGHT_MIN,
  HEX_COLOR,
  randomAppearance,
  repairAppearance,
  type Appearance,
} from './appearance';

/** True if every field of `a` is one the lists allow: the same rules the server checks. */
function isValid(a: Appearance): boolean {
  for (const [field, options] of Object.entries(APPEARANCE_OPTIONS)) {
    if (!(options as readonly string[]).includes(a[field as keyof Appearance] as string)) {
      return false;
    }
  }
  for (const field of APPEARANCE_COLORS) if (!HEX_COLOR.test(a[field])) return false;
  return a.height >= HEIGHT_MIN && a.height <= HEIGHT_MAX;
}

describe('appearance data', () => {
  it('the default character is valid', () => {
    expect(isValid(DEFAULT_APPEARANCE)).toBe(true);
  });

  it('every option list is non-empty and has no duplicates', () => {
    for (const options of Object.values(APPEARANCE_OPTIONS)) {
      expect(options.length).toBeGreaterThan(0);
      expect(new Set(options).size).toBe(options.length);
    }
  });

  it('optional accessories start with "none" (randomAppearance relies on it)', () => {
    for (const field of ['hat', 'eyewear', 'neck', 'bag'] as const) {
      expect(APPEARANCE_OPTIONS[field][0]).toBe('none');
    }
  });

  it('skin tones are valid colors too', () => {
    for (const tone of APPEARANCE_OPTIONS.skin) expect(tone).toMatch(HEX_COLOR);
  });

  it('HEX_COLOR only lets exact lowercase #rrggbb through', () => {
    expect(HEX_COLOR.test('#4dabff')).toBe(true);
    for (const bad of [
      '#4DABFF', // uppercase: the server wants one spelling per color
      '#4dabf', // too short
      '#4dabff0', // too long
      '4dabff',
      'red',
      '#4dabff;background:url(x)',
      '#4dabff\n',
      ' #4dabff',
    ]) {
      expect(HEX_COLOR.test(bad)).toBe(false);
    }
  });
});

describe('clampHeight', () => {
  it('keeps the slider range and two decimals', () => {
    expect(clampHeight(1)).toBe(1);
    expect(clampHeight(0.5)).toBe(HEIGHT_MIN);
    expect(clampHeight(5)).toBe(HEIGHT_MAX);
    expect(clampHeight(1.0049)).toBe(1);
    expect(clampHeight(0.987)).toBe(0.99);
  });
});

describe('repairAppearance (forgiving: for localStorage)', () => {
  it('turns anything that is not an object into a copy of the fallback', () => {
    for (const raw of [null, undefined, 42, 'bulky', true]) {
      const result = repairAppearance(raw);
      expect(result).toEqual(DEFAULT_APPEARANCE);
      expect(result).not.toBe(DEFAULT_APPEARANCE); // a copy: changing it can't change the default
    }
  });

  it('keeps every good field and replaces only the bad ones', () => {
    const saved = {
      ...DEFAULT_APPEARANCE,
      body: 'bulky',
      hair: 'jetpack-hair', // a style that doesn't exist (or no longer)
      shirtColor: '#ff6b6b',
      pantsColor: 'url(javascript:alert(1))',
      hat: 'doppi',
    };
    const result = repairAppearance(saved);
    expect(result.body).toBe('bulky');
    expect(result.hair).toBe(DEFAULT_APPEARANCE.hair);
    expect(result.shirtColor).toBe('#ff6b6b');
    expect(result.pantsColor).toBe(DEFAULT_APPEARANCE.pantsColor);
    expect(result.hat).toBe('doppi');
    expect(isValid(result)).toBe(true);
  });

  it('accepts uppercase colors and stores them lowercase', () => {
    expect(repairAppearance({ hairColor: '#B5793B' }).hairColor).toBe('#b5793b');
  });

  it('clamps the height and ignores heights that are not real numbers', () => {
    expect(repairAppearance({ height: 3 }).height).toBe(HEIGHT_MAX);
    expect(repairAppearance({ height: 0.95 }).height).toBe(0.95);
    for (const height of [Number.NaN, Infinity, -Infinity, '1.05', null]) {
      expect(repairAppearance({ height }).height).toBe(DEFAULT_APPEARANCE.height);
    }
  });

  it('uses the given fallback for missing fields (an older save keeps its new defaults)', () => {
    const fallback: Appearance = { ...DEFAULT_APPEARANCE, bag: 'satchel', eyes: 'pixel' };
    const result = repairAppearance({ eyes: 'wink' }, fallback);
    expect(result.eyes).toBe('wink');
    expect(result.bag).toBe('satchel');
  });

  it('never copies unknown keys, and a __proto__ key changes nothing', () => {
    const raw: unknown = JSON.parse(
      '{"body":"slim","isHost":true,"__proto__":{"body":"bulky","polluted":true}}',
    );
    const result = repairAppearance(raw) as Appearance & Record<string, unknown>;
    expect(result.body).toBe('slim');
    expect(Object.keys(result).sort()).toEqual(Object.keys(DEFAULT_APPEARANCE).sort());
    expect(result.isHost).toBeUndefined();
    expect(result.polluted).toBeUndefined();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('does not change the fallback object', () => {
    const fallback: Appearance = { ...DEFAULT_APPEARANCE };
    repairAppearance({ body: 'bulky', shirtColor: '#000000' }, fallback);
    expect(fallback).toEqual(DEFAULT_APPEARANCE);
  });

  it('leaves a valid appearance exactly as it was', () => {
    const random = mulberry32(5);
    for (let i = 0; i < 50; i++) {
      const a = randomAppearance(random);
      expect(repairAppearance(a)).toEqual(a);
    }
  });
});

describe('randomAppearance', () => {
  it('only makes valid characters', () => {
    const random = mulberry32(1);
    for (let i = 0; i < 500; i++) expect(isValid(randomAppearance(random))).toBe(true);
  });

  it('is the same for the same seed (tests and bots can repeat a character)', () => {
    expect(randomAppearance(mulberry32(99))).toEqual(randomAppearance(mulberry32(99)));
    expect(randomAppearance(mulberry32(99))).not.toEqual(randomAppearance(mulberry32(100)));
  });

  it('can reach every style of every field', () => {
    const random = mulberry32(2);
    const seen = new Map<string, Set<string>>();
    for (let i = 0; i < 2000; i++) {
      const a = randomAppearance(random);
      for (const field of Object.keys(APPEARANCE_OPTIONS)) {
        const set = seen.get(field) ?? new Set<string>();
        set.add(a[field as keyof Appearance] as string);
        seen.set(field, set);
      }
    }
    for (const [field, options] of Object.entries(APPEARANCE_OPTIONS)) {
      expect(seen.get(field)?.size, field).toBe(options.length);
    }
  });

  it('leaves accessories off about half of the time or more', () => {
    const random = mulberry32(3);
    let none = 0;
    const runs = 2000;
    for (let i = 0; i < runs; i++) if (randomAppearance(random).hat === 'none') none++;
    // "none" half of the time, plus its share of the other half: 1/2 + 1/2 · 1/5 = 60%.
    expect(none / runs).toBeGreaterThan(0.52);
    expect(none / runs).toBeLessThan(0.68);
  });

  it('spreads heights over the whole slider', () => {
    const random = mulberry32(4);
    const heights = Array.from({ length: 500 }, () => randomAppearance(random).height);
    expect(Math.min(...heights)).toBeLessThan(0.93);
    expect(Math.max(...heights)).toBeGreaterThan(1.07);
  });
});
