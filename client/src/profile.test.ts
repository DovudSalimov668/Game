import {
  APPEARANCE_COLORS,
  APPEARANCE_OPTIONS,
  DEFAULT_APPEARANCE,
  HEX_COLOR,
  PLAYER_COLORS,
  type Appearance,
} from '@overclock/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadProfile, saveProfile, type Profile } from './profile';

/** A stand-in for the browser's localStorage (the tests run in Node, which has none). */
class FakeStorage {
  readonly data = new Map<string, string>();
  blocked = false;
  getItem(key: string): string | null {
    if (this.blocked) throw new Error('SecurityError: storage is blocked');
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.blocked) throw new Error('QuotaExceededError');
    this.data.set(key, value);
  }
}

const KEY = 'overclock-mall.profile';

function isValid(a: Appearance): boolean {
  return (
    Object.entries(APPEARANCE_OPTIONS).every(([field, options]) =>
      (options as readonly string[]).includes(a[field as keyof Appearance] as string),
    ) && APPEARANCE_COLORS.every((field) => HEX_COLOR.test(a[field]))
  );
}

describe('profile (localStorage)', () => {
  let storage: FakeStorage;

  /** Pretends the page was opened with this query string, e.g. "?name=Dovud". */
  function openPage(search = ''): void {
    vi.stubGlobal('window', { localStorage: storage, location: { search } });
  }

  beforeEach(() => {
    storage = new FakeStorage();
    openPage();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('first visit: a guest name, a palette color and a random character in that color', () => {
    const profile = loadProfile();
    expect(profile.name).toMatch(/^Guest-\d{4}$/);
    expect(PLAYER_COLORS).toContain(profile.color);
    expect(isValid(profile.appearance)).toBe(true);
    expect(profile.appearance.shirtColor).toBe(profile.color);
    // Saved right away, so a reload keeps the same random character.
    expect(JSON.parse(storage.data.get(KEY)!)).toEqual(profile);
  });

  it('a returning player gets exactly what was saved', () => {
    const saved: Profile = {
      name: 'Dovud',
      color: PLAYER_COLORS[2]!,
      appearance: { ...DEFAULT_APPEARANCE, body: 'slim', hat: 'doppi', hairColor: '#b3392f' },
    };
    saveProfile(saved);
    expect(loadProfile()).toEqual(saved);
  });

  it('repairs a tampered save field by field, keeping what is still good', () => {
    storage.data.set(
      KEY,
      JSON.stringify({
        name: '<script>',
        color: 'javascript:alert(1)',
        appearance: { ...DEFAULT_APPEARANCE, body: 'bulky', eyes: 'lasers', pantsColor: 'red' },
      }),
    );
    const profile = loadProfile();
    expect(profile.name).toBe('script'); // sanitized like every name
    expect(PLAYER_COLORS).toContain(profile.color);
    expect(profile.appearance.body).toBe('bulky');
    expect(APPEARANCE_OPTIONS.eyes).toContain(profile.appearance.eyes);
    expect(profile.appearance.pantsColor).toMatch(HEX_COLOR);
    expect(isValid(profile.appearance)).toBe(true);
  });

  it('starts fresh when the save is not JSON or not an object', () => {
    for (const junk of ['{not json', 'null', '42', '"Dovud"', '[1,2,3]']) {
      storage.data.set(KEY, junk);
      const profile = loadProfile();
      expect(profile.name).toMatch(/^Guest-/);
      expect(isValid(profile.appearance)).toBe(true);
    }
  });

  it('still works when the browser blocks storage', () => {
    storage.blocked = true;
    const profile = loadProfile();
    expect(isValid(profile.appearance)).toBe(true);
    expect(() => saveProfile(profile)).not.toThrow();
  });

  it('?name= gives a tab its own name and its own saved character', () => {
    saveProfile({ name: 'Main', color: PLAYER_COLORS[0]!, appearance: { ...DEFAULT_APPEARANCE } });
    openPage('?name=Dovud');
    const tab = loadProfile();
    expect(tab.name).toBe('Dovud');
    expect(storage.data.has(`${KEY}.Dovud`)).toBe(true);
    // The other tab's save is untouched.
    expect(JSON.parse(storage.data.get(KEY)!).name).toBe('Main');
  });

  it('?name= is sanitized like any other name', () => {
    openPage('?name=%3Cimg%20src%3Dx%3EBob');
    expect(loadProfile().name).toBe('img src=xBob');
  });
});
