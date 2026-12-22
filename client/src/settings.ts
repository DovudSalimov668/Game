import { repairBindings, type Bindings } from './player/bindings';

/**
 * Phase 9: everything a player can change in the settings screen, saved in
 * localStorage. These are private to this browser: the server never hears
 * about them, because none of them may change the rules of the game.
 */
export const PRESETS = ['low', 'medium', 'high'] as const;
export type PresetId = (typeof PRESETS)[number];

/** What a graphics preset means. */
export interface GraphicsQuality {
  /** Share of the screen's pixels in each direction. 0.7 = about half the pixels. */
  readonly resolution: number;
  /** Never render more than this many pixels per CSS pixel (sharp "retina" screens). */
  readonly maxPixelRatio: number;
  /** Smooth edges. Needs a new WebGL context, so it changes after a reload. */
  readonly antialias: boolean;
  /** Where the fog hides everything, metres. Nothing is drawn beyond it. */
  readonly drawDistance: number;
  /** none; round blobs under characters; real shadows from one light. */
  readonly shadows: 'none' | 'blob' | 'real';
  /** Multiplies how many particles an effect makes. */
  readonly particles: number;
  /** Shelves, their stock and ordinary loot are drawn up to this distance, metres. */
  readonly stockDistance: number;
}

export const QUALITY: Record<PresetId, GraphicsQuality> = {
  low: {
    resolution: 0.7,
    maxPixelRatio: 1,
    antialias: false,
    drawDistance: 60,
    shadows: 'none',
    particles: 0.35,
    stockDistance: 28,
  },
  medium: {
    resolution: 1,
    maxPixelRatio: 1.25,
    antialias: true,
    drawDistance: 105,
    shadows: 'blob',
    particles: 1,
    stockDistance: 55,
  },
  high: {
    resolution: 1,
    maxPixelRatio: 2,
    antialias: true,
    drawDistance: 120,
    shadows: 'real',
    particles: 1.6,
    stockDistance: 90,
  },
};

export interface Settings {
  preset: PresetId;
  /** Vertical field of view, degrees. */
  fov: number;
  /** Multiplies the mouse speed. */
  sensitivity: number;
  invertY: boolean;
  /** 0 to 1 each. `master` multiplies the others. */
  volume: { master: number; effects: number; music: number; announcer: number };
  /** Read the PA announcements aloud with a voice installed on this computer. */
  paVoice: boolean;
  /** The minimap turns with you instead of keeping north up. */
  rotateMap: boolean;
  showFps: boolean;
  /** Step-by-step tips. They switch themselves off when you've seen them all. */
  tips: boolean;
  bindings: Bindings;
}

export const LIMITS = {
  fov: [60, 100],
  sensitivity: [0.2, 3],
  volume: [0, 1],
} as const;

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  preset: 'medium',
  fov: 75,
  sensitivity: 1,
  invertY: false,
  volume: { master: 0.8, effects: 0.8, music: 0.4, announcer: 0.8 },
  paVoice: true,
  rotateMap: false,
  showFps: false,
  tips: true,
  bindings: repairBindings(null),
});

/** Turns anything (an old save, an edited one, garbage) into valid settings, field by field. */
export function repairSettings(saved: unknown): Settings {
  const raw = isObject(saved) ? saved : {};
  const volume = isObject(raw.volume) ? raw.volume : {};
  const d = DEFAULT_SETTINGS;
  const level = (key: keyof Settings['volume']) =>
    number(volume[key], LIMITS.volume, d.volume[key]);
  return {
    preset: PRESETS.find((p) => p === raw.preset) ?? d.preset,
    fov: Math.round(number(raw.fov, LIMITS.fov, d.fov)),
    sensitivity: number(raw.sensitivity, LIMITS.sensitivity, d.sensitivity),
    invertY: raw.invertY === true,
    volume: {
      master: level('master'),
      effects: level('effects'),
      music: level('music'),
      announcer: level('announcer'),
    },
    paVoice: raw.paVoice !== false,
    rotateMap: raw.rotateMap === true,
    showFps: raw.showFps === true,
    tips: raw.tips !== false,
    bindings: repairBindings(raw.bindings),
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function number(value: unknown, [min, max]: readonly [number, number], fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

const STORAGE_KEY = 'overclock-mall.settings';

/** The settings of this browser, and who wants to know when they change. */
export class SettingsStore {
  private current: Settings;
  private readonly listeners: ((settings: Settings) => void)[] = [];

  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null) {
    let saved: unknown = null;
    try {
      saved = JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null');
    } catch {
      // Damaged: use the defaults.
    }
    this.current = repairSettings(saved);
  }

  get value(): Readonly<Settings> {
    return this.current;
  }

  get quality(): GraphicsQuality {
    return QUALITY[this.current.preset];
  }

  /** Changes some settings, saves them and tells everyone. */
  update(change: Partial<Settings>): void {
    this.current = repairSettings({ ...this.current, ...change });
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.current));
    } catch {
      // Private window or full storage: the settings just won't be remembered.
    }
    for (const listener of this.listeners) listener(this.current);
  }

  /** Calls `listener` now and after every change. */
  watch(listener: (settings: Settings) => void): void {
    this.listeners.push(listener);
    listener(this.current);
  }
}

/** localStorage, or null when the browser blocks it (reading it can throw). */
export function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
