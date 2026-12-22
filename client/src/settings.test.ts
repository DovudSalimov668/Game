import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, PRESETS, QUALITY, repairSettings, SettingsStore } from './settings';

function fakeStorage(start: string | null = null) {
  let text = start;
  return { getItem: () => text, setItem: (_: string, value: string) => void (text = value) };
}

describe('settings (Phase 9)', () => {
  it('start with the defaults, and survive garbage', () => {
    for (const bad of [null, 7, 'x', [], { preset: 'ultra', fov: 'wide', volume: 3 }])
      expect(repairSettings(bad)).toEqual(DEFAULT_SETTINGS);
    expect(new SettingsStore(fakeStorage('{oops')).value).toEqual(DEFAULT_SETTINGS);
    expect(new SettingsStore(null).value).toEqual(DEFAULT_SETTINGS);
  });

  it('keep the good fields and clamp the numbers', () => {
    const s = repairSettings({ preset: 'low', fov: 900, sensitivity: -1, volume: { music: 0 } });
    expect(s).toMatchObject({ preset: 'low', fov: 100, sensitivity: 0.2 });
    expect(s.volume).toEqual({ ...DEFAULT_SETTINGS.volume, music: 0 });
    expect(repairSettings({ fov: Number.NaN }).fov).toBe(DEFAULT_SETTINGS.fov);
  });

  it('are saved, loaded again and announced', () => {
    const storage = fakeStorage();
    const store = new SettingsStore(storage);
    const heard = vi.fn();
    store.watch(heard);
    store.update({ preset: 'high', showFps: true });
    expect(heard).toHaveBeenCalledTimes(2); // once right away, once for the change
    expect(new SettingsStore(storage).value).toMatchObject({ preset: 'high', showFps: true });
    expect(store.quality).toBe(QUALITY.high);
  });

  it('each preset costs at least as much as the one below it', () => {
    const shadow = { none: 0, blob: 1, real: 2 };
    for (let i = 1; i < PRESETS.length; i++) {
      const a = QUALITY[PRESETS[i - 1]!];
      const b = QUALITY[PRESETS[i]!];
      expect(b.resolution * b.maxPixelRatio).toBeGreaterThan(a.resolution * a.maxPixelRatio);
      expect(b.drawDistance).toBeGreaterThan(a.drawDistance);
      expect(b.particles).toBeGreaterThan(a.particles);
      expect(shadow[b.shadows]).toBeGreaterThan(shadow[a.shadows]);
    }
  });
});
