import { describe, expect, it } from 'vitest';
import {
  ACTIONS,
  DEFAULT_BINDINGS,
  isBindable,
  keyName,
  rebind,
  repairBindings,
  type Bindings,
} from './bindings';

const unique = (b: Bindings) => new Set(Object.values(b)).size === ACTIONS.length;

describe('key bindings (Phase 9)', () => {
  it('start with one key per action', () => {
    expect(unique(DEFAULT_BINDINGS)).toBe(true);
    for (const a of ACTIONS) expect(isBindable(a.key), a.id).toBe(true);
  });

  it('swap when the key is taken, so no action loses its key', () => {
    const { bindings, swapped } = rebind(DEFAULT_BINDINGS, 'interact', 'KeyF');
    expect(swapped).toBe('fusion');
    expect(bindings.interact).toBe('KeyF');
    expect(bindings.fusion).toBe('KeyE');
    expect(unique(bindings)).toBe(true);
    expect(DEFAULT_BINDINGS.interact).toBe('KeyE'); // the old object is untouched
  });

  it('refuse keys the browser needs', () => {
    for (const code of ['Escape', 'ControlLeft', 'F5', 'MetaLeft', 'AltLeft', '', 'x', '__proto__'])
      expect(rebind(DEFAULT_BINDINGS, 'jump', code).bindings.jump, code).toBe('Space');
  });

  it('take mouse buttons too', () => {
    expect(rebind(DEFAULT_BINDINGS, 'ping', 'Mouse3').bindings.ping).toBe('Mouse3');
    expect(isBindable('Mouse9')).toBe(false);
  });

  it('repair a damaged save and keep the good parts', () => {
    const repaired = repairBindings({ interact: 'KeyU', jump: 42, fire: 'Escape', extra: 'KeyZ' });
    expect(repaired).toEqual({ ...DEFAULT_BINDINGS, interact: 'KeyU' });
    expect(repairBindings('nonsense')).toEqual(DEFAULT_BINDINGS);
    expect(repairBindings(JSON.parse('{"__proto__": {"jump": "KeyP"}}'))).toEqual(DEFAULT_BINDINGS);
  });

  it('never leave two actions on one key, whatever was saved', () => {
    const all = Object.fromEntries(ACTIONS.map((a) => [a.id, 'KeyE']));
    expect(unique(repairBindings(all))).toBe(true);
    expect(unique(repairBindings({ forward: 'KeyE', fusion: 'KeyW' }))).toBe(true);
  });

  it('have readable names', () => {
    expect(
      ['KeyE', 'Digit1', 'Space', 'Backquote', 'Mouse1', 'Numpad4', 'F7'].map(keyName),
    ).toEqual(['E', '1', 'Space', '` ~', 'Middle mouse', 'Num 4', 'F7']);
  });
});
