import {
  APPEARANCE_COLORS,
  APPEARANCE_OPTIONS,
  DEFAULT_APPEARANCE,
  mulberry32,
  PROTOCOL_VERSION,
  randomAppearance,
} from '@overclock/shared';
import { describe, expect, it } from 'vitest';
import {
  parseAdmin,
  parseAppearance,
  parseChat,
  parseDisassemble,
  parseDrop,
  parseEquip,
  parseSlot,
  parseUnequip,
  parseFuse,
  parseHello,
  parseInput,
  parseInteract,
  parseMallSeed,
  parsePickup,
  parsePort,
  parseProfile,
  parseSettings,
  parseReroll,
  parseUseItem,
} from './validation';

describe('parseHello', () => {
  it('accepts a valid hello and sanitizes the name', () => {
    const result = parseHello({ protocolVersion: PROTOCOL_VERSION, name: '  <b>Dovud</b> ' });
    expect(result).toEqual({
      ok: true,
      value: { protocolVersion: PROTOCOL_VERSION, name: 'bDovud/b' },
    });
  });

  it.each([
    ['null', null],
    ['a string', 'hello'],
    ['an array', [PROTOCOL_VERSION, 'Dovud']],
    ['a number', 7],
  ])('rejects %s', (_label, raw) => {
    expect(parseHello(raw).ok).toBe(false);
  });

  it('rejects a missing or non-integer protocol version', () => {
    expect(parseHello({ name: 'Dovud' }).ok).toBe(false);
    expect(parseHello({ protocolVersion: '1', name: 'Dovud' }).ok).toBe(false);
    expect(parseHello({ protocolVersion: 1.5, name: 'Dovud' }).ok).toBe(false);
  });

  it('rejects an old client with a helpful message', () => {
    const result = parseHello({ protocolVersion: PROTOCOL_VERSION + 1, name: 'Dovud' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/refresh/i);
  });

  it('rejects names that are empty after cleaning', () => {
    expect(parseHello({ protocolVersion: PROTOCOL_VERSION, name: '<<<>>>' }).ok).toBe(false);
    expect(parseHello({ protocolVersion: PROTOCOL_VERSION, name: 42 }).ok).toBe(false);
  });
});

describe('parsePort', () => {
  it('uses the fallback when PORT is not set', () => {
    expect(parsePort(undefined, 3000)).toBe(3000);
    expect(parsePort('  ', 3000)).toBe(3000);
  });

  it('parses a valid port', () => {
    expect(parsePort('8080', 3000)).toBe(8080);
  });

  it.each(['abc', '0', '70000', '30.5'])('throws on "%s"', (raw) => {
    expect(() => parsePort(raw, 3000)).toThrow(RangeError);
  });
});

describe('parseMallSeed', () => {
  it('uses the default seed when MALL_SEED is not set', () => {
    expect(parseMallSeed(undefined)).toBe('overclock');
    expect(parseMallSeed('   ')).toBe('overclock');
  });

  it('accepts simple seeds', () => {
    expect(parseMallSeed(' dushanbe-2026 ')).toBe('dushanbe-2026');
  });

  it.each(['has space', '<script>', 'a'.repeat(33), 'ünïcode'])('rejects "%s"', (raw) => {
    expect(() => parseMallSeed(raw)).toThrow(RangeError);
  });
});

describe('input, settings, chat and admin schemas', () => {
  const step = { seq: 1, moveX: 0, moveZ: 1, yaw: 0.5, pitch: 0, buttons: 0 };

  it('accepts a normal input batch', () => {
    expect(parseInput({ inputs: [step, { ...step, seq: 2 }] }).ok).toBe(true);
  });

  it.each([
    ['moveX out of range (speed hack)', { ...step, moveX: 50 }],
    ['NaN yaw', { ...step, yaw: Number.NaN }],
    ['Infinity', { ...step, moveZ: Number.POSITIVE_INFINITY }],
    ['negative seq', { ...step, seq: -1 }],
    ['fractional buttons', { ...step, buttons: 1.5 }],
    ['missing field', { seq: 1, moveX: 0 }],
  ])('rejects input with %s', (_label, bad) => {
    expect(parseInput({ inputs: [bad] }).ok).toBe(false);
  });

  it('rejects empty and oversized input batches', () => {
    expect(parseInput({ inputs: [] }).ok).toBe(false);
    expect(
      parseInput({ inputs: Array.from({ length: 17 }, (_, i) => ({ ...step, seq: i })) }).ok,
    ).toBe(false);
  });

  it('validates match settings', () => {
    expect(parseSettings({ seed: 'dushanbe', matchMinutes: 15, difficulty: 'hard' }).ok).toBe(true);
    expect(parseSettings({ seed: 'dushanbe', matchMinutes: 12, difficulty: 'hard' }).ok).toBe(
      false,
    );
    expect(parseSettings({ seed: '../etc', matchMinutes: 10, difficulty: 'easy' }).ok).toBe(false);
    expect(parseSettings({ seed: 'x', matchMinutes: 10, difficulty: 'nightmare' }).ok).toBe(false);
  });

  it('sanitizes chat and rejects empty messages', () => {
    const result = parseChat({ text: '  hi\u0000 there  ' });
    expect(result).toEqual({ ok: true, value: { text: 'hi there' } });
    expect(parseChat({ text: '   ' }).ok).toBe(false);
    expect(parseChat({ text: 42 }).ok).toBe(false);
  });

  it('only accepts known admin commands and palette colors', () => {
    expect(parseAdmin({ command: 'endMatch' }).ok).toBe(true);
    expect(parseAdmin({ command: 'kick', targetId: 'p2' }).ok).toBe(true);
    expect(parseAdmin({ command: 'giveAllLoot' }).ok).toBe(false);
    expect(parseProfile({ name: 'Dovud', color: '#4dabff' }).ok).toBe(true);
    expect(parseProfile({ name: 'Dovud', color: 'red; background:url(x)' }).ok).toBe(false);
  });
});

describe('item messages', () => {
  it('accepts well-formed pickups, drops and uses', () => {
    expect(parsePickup({ worldId: 17 }).ok).toBe(true);
    expect(parseDrop({ uid: 'i1a', count: 2 }).ok).toBe(true);
    expect(parseUseItem({ uid: 'i9' }).ok).toBe(true);
  });

  it('refuses forged or broken item messages', () => {
    for (const bad of [{ worldId: -1 }, { worldId: 1.5 }, { worldId: '3' }, {}, null]) {
      expect(parsePickup(bad).ok).toBe(false);
    }
    for (const bad of [
      { uid: 'i1', count: 0 },
      { uid: 'i1', count: -5 },
      { uid: 'i1', count: 2.5 },
      { uid: 'i1', count: 1e9 },
      { uid: '../etc/passwd', count: 1 },
      { uid: 'I1', count: 1 },
      { uid: 'i'.padEnd(40, 'a'), count: 1 },
    ]) {
      expect(parseDrop(bad).ok).toBe(false);
    }
    expect(parseUseItem({ uid: 42 }).ok).toBe(false);
  });

  it('validates the give/hurt cheats', () => {
    expect(parseAdmin({ command: 'give', defId: 'gpu', tier: 5, count: 2 }).ok).toBe(true);
    expect(parseAdmin({ command: 'give', defId: '<img>' }).ok).toBe(false);
    expect(parseAdmin({ command: 'give', defId: 'gpu', tier: 9 }).ok).toBe(false);
    expect(parseAdmin({ command: 'give', defId: 'gpu', count: 1000 }).ok).toBe(false);
    expect(parseAdmin({ command: 'hurt', amount: 30 }).ok).toBe(true);
    expect(parseAdmin({ command: 'hurt', amount: -30 }).ok).toBe(false);
  });

  it('validates the fusion messages (Phase 4)', () => {
    expect(parseFuse({ benchId: 0, uids: ['i1', 'i2'] }).ok).toBe(true);
    expect(parseFuse({ benchId: 0, uids: [] }).ok).toBe(false);
    expect(parseFuse({ benchId: 0, uids: Array.from({ length: 7 }, (_, i) => `i${i}`) }).ok).toBe(
      false,
    );
    expect(parseFuse({ benchId: -1, uids: ['i1', 'i2'] }).ok).toBe(false);
    expect(parseFuse({ benchId: 1.5, uids: ['i1', 'i2'] }).ok).toBe(false);
    expect(parseFuse({ benchId: 0, uids: 'i1,i2' }).ok).toBe(false);
    expect(parseFuse({ benchId: 0, uids: ['<script>', 'i2'] }).ok).toBe(false);
    expect(parseDisassemble({ benchId: 2, uid: 'i9' }).ok).toBe(true);
    expect(parseDisassemble({ benchId: 2, uid: 9 }).ok).toBe(false);
    expect(parseReroll({ benchId: 0, uid: 'i1', partUid: 'i2' }).ok).toBe(true);
    expect(parseReroll({ benchId: 0, uid: 'i1' }).ok).toBe(false);
    expect(parseAdmin({ command: 'luck' }).ok).toBe(true);
  });

  it('validates the combat messages (Phase 5)', () => {
    expect(parseEquip({ uid: 'i1', slot: 'weapon1' }).ok).toBe(true);
    expect(parseEquip({ uid: 'i1', slot: 'weapon3' }).ok).toBe(false);
    expect(parseEquip({ uid: 'i1', slot: '__proto__' }).ok).toBe(false);
    expect(parseEquip({ uid: '<b>', slot: 'head' }).ok).toBe(false);
    expect(parseUnequip({ slot: 'gadget2' }).ok).toBe(true);
    expect(parseUnequip({ slot: 2 }).ok).toBe(false);
    expect(parseSlot({ slot: 0 }).ok).toBe(true);
    expect(parseSlot({ slot: 1 }).ok).toBe(true);
    expect(parseSlot({ slot: 2 }).ok).toBe(false);
    expect(parseSlot({ slot: 0.5 }).ok).toBe(false);
    expect(parseSlot({ slot: '0' }).ok).toBe(false);
  });
});

describe('Phase 8 messages', () => {
  it('accepts a box id or the one secret door, and nothing else', () => {
    expect(parseInteract({ kind: 'box', id: 12 }).ok).toBe(true);
    expect(parseInteract({ kind: 'door', id: 0 }).ok).toBe(true);
    for (const raw of [
      { kind: 'box', id: -1 },
      { kind: 'box', id: 1.5 },
      { kind: 'box', id: '3' },
      { kind: 'box', id: 1e9 },
      { kind: 'door', id: 1 },
      { kind: 'vault', id: 0 },
      { kind: '__proto__', id: 0 },
      { id: 0 },
      null,
      'box',
      [],
    ]) {
      expect(parseInteract(raw).ok, JSON.stringify(raw)).toBe(false);
    }
  });

  it('/time takes 5 seconds to an hour', () => {
    expect(parseAdmin({ command: 'time', seconds: 65 }).ok).toBe(true);
    for (const seconds of [0, -5, 1e9, Number.NaN, '60'])
      expect(parseAdmin({ command: 'time', seconds }).ok).toBe(false);
  });
});

describe('characters (Phase 7)', () => {
  it('accepts the default character and random ones', () => {
    expect(parseAppearance(DEFAULT_APPEARANCE)).toEqual({ ok: true, value: DEFAULT_APPEARANCE });
    const random = mulberry32(11);
    for (let i = 0; i < 200; i++) {
      const a = randomAppearance(random);
      expect(parseAppearance(a)).toEqual({ ok: true, value: a });
    }
  });

  it('accepts every style of every field', () => {
    for (const [field, options] of Object.entries(APPEARANCE_OPTIONS)) {
      for (const value of options) {
        expect(parseAppearance({ ...DEFAULT_APPEARANCE, [field]: value }).ok, value).toBe(true);
      }
    }
  });

  it.each([
    ['an unknown style', { hair: 'flames' }],
    ['a style of another field', { hat: 'backpack' }],
    ['a skin tone not on the palette', { skin: '#00ff00' }],
    ['an uppercase color', { shirtColor: '#FF6B6B' }],
    ['a short color', { pantsColor: '#fff' }],
    ['a named color', { shoesColor: 'red' }],
    ['CSS hidden in a color', { hatColor: '#ffffff;background:url(//evil)' }],
    ['HTML in a color', { extraColor: '<img src=x onerror=alert(1)>' }],
    ['a very long color', { hairColor: '#' + 'a'.repeat(10_000) }],
    ['a color that is a number', { hairColor: 0xff0000 }],
    ['a giant', { height: 1.5 }],
    ['a tiny character', { height: 0.2 }],
    ['a height that is not a number', { height: '1' }],
    ['NaN height', { height: Number.NaN }],
    ['infinite height', { height: Infinity }],
  ])('refuses %s', (_label, patch) => {
    expect(parseAppearance({ ...DEFAULT_APPEARANCE, ...patch }).ok).toBe(false);
  });

  it('refuses a character with a missing field, and non-objects', () => {
    for (const field of [...Object.keys(APPEARANCE_OPTIONS), ...APPEARANCE_COLORS, 'height']) {
      const broken: Record<string, unknown> = { ...DEFAULT_APPEARANCE };
      delete broken[field];
      expect(parseAppearance(broken).ok, field).toBe(false);
    }
    for (const raw of [null, undefined, 'bulky', 7, [], [DEFAULT_APPEARANCE]]) {
      expect(parseAppearance(raw).ok).toBe(false);
    }
  });

  it('drops unknown keys, so nothing extra reaches the other players', () => {
    const result = parseAppearance({ ...DEFAULT_APPEARANCE, isHost: true, script: '<b>' });
    expect(result.ok && Object.keys(result.value).sort()).toEqual(
      Object.keys(DEFAULT_APPEARANCE).sort(),
    );
  });

  it('hello may carry a character; a broken one refuses the hello', () => {
    const hello = { protocolVersion: PROTOCOL_VERSION, name: 'Dovud' };
    const withLook = parseHello({ ...hello, appearance: DEFAULT_APPEARANCE });
    expect(withLook.ok && withLook.value.appearance).toEqual(DEFAULT_APPEARANCE);
    expect(parseHello(hello).ok).toBe(true);
    const broken = { ...DEFAULT_APPEARANCE, body: 'giant' };
    expect(parseHello({ ...hello, appearance: broken }).ok).toBe(false);
  });
});
