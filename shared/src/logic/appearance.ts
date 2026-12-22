/**
 * Phase 7: what a character looks like (spec 10.1).
 *
 * An appearance is a small, flat object: a few style ids from fixed lists and
 * a few "#rrggbb" colors. It's plain data, so the same object can be saved in
 * localStorage, sent over the network, validated on the server and turned into
 * a 3D model on every client.
 *
 * It is only cosmetic. The collision cylinder and the hit box are the same for
 * everyone (MOVEMENT in movement.ts), so nobody gets harder to hit by being
 * slim and short.
 */

export const BODY_TYPES = ['slim', 'normal', 'bulky'] as const;
export const HAIR_STYLES = [
  'bald',
  'short',
  'spiky',
  'long',
  'ponytail',
  'bun',
  'mohawk',
  'curly',
] as const;
export const EYE_STYLES = ['round', 'happy', 'sleepy', 'angry', 'wink', 'pixel'] as const;
export const MOUTH_STYLES = ['smile', 'grin', 'flat', 'open', 'tongue', 'mustache'] as const;
export const SHIRT_STYLES = ['tshirt', 'hoodie', 'jacket', 'overalls'] as const;
export const PANTS_STYLES = ['long', 'shorts', 'cargo'] as const;
export const SHOE_STYLES = ['sneakers', 'boots', 'sandals'] as const;
export const HAT_STYLES = ['none', 'cap', 'beanie', 'doppi', 'headphones'] as const;
export const EYEWEAR_STYLES = ['none', 'glasses', 'shades', 'vr'] as const;
export const NECK_STYLES = ['none', 'scarf', 'bowtie'] as const;
export const BAG_STYLES = ['none', 'backpack', 'satchel'] as const;

/** Skin is a palette, not a free color picker (spec 10.1). */
export const SKIN_TONES = [
  '#ffe0c4',
  '#f3c69c',
  '#e7b58a',
  '#c98f62',
  '#a26a42',
  '#7a4b2c',
  '#54321e',
  '#8fd3a8',
] as const;

/** Height slider: a multiplier on the model's size. */
export const HEIGHT_MIN = 0.9;
export const HEIGHT_MAX = 1.1;

export interface Appearance {
  body: (typeof BODY_TYPES)[number];
  /** HEIGHT_MIN..HEIGHT_MAX, two decimals. */
  height: number;
  skin: (typeof SKIN_TONES)[number];
  hair: (typeof HAIR_STYLES)[number];
  hairColor: string;
  eyes: (typeof EYE_STYLES)[number];
  mouth: (typeof MOUTH_STYLES)[number];
  shirt: (typeof SHIRT_STYLES)[number];
  shirtColor: string;
  pants: (typeof PANTS_STYLES)[number];
  pantsColor: string;
  shoes: (typeof SHOE_STYLES)[number];
  shoesColor: string;
  hat: (typeof HAT_STYLES)[number];
  hatColor: string;
  eyewear: (typeof EYEWEAR_STYLES)[number];
  neck: (typeof NECK_STYLES)[number];
  bag: (typeof BAG_STYLES)[number];
  /** Color of the glasses frame, the scarf or bow tie, and the bag. */
  extraColor: string;
}

/** Every "pick one of these" field with its options. One list for the UI, the checks and the tests. */
export const APPEARANCE_OPTIONS = {
  body: BODY_TYPES,
  skin: SKIN_TONES,
  hair: HAIR_STYLES,
  eyes: EYE_STYLES,
  mouth: MOUTH_STYLES,
  shirt: SHIRT_STYLES,
  pants: PANTS_STYLES,
  shoes: SHOE_STYLES,
  hat: HAT_STYLES,
  eyewear: EYEWEAR_STYLES,
  neck: NECK_STYLES,
  bag: BAG_STYLES,
} as const;
export type AppearanceOption = keyof typeof APPEARANCE_OPTIONS;

/** Every free color field (color pickers). */
export const APPEARANCE_COLORS = [
  'hairColor',
  'shirtColor',
  'pantsColor',
  'shoesColor',
  'hatColor',
  'extraColor',
] as const;
export type AppearanceColor = (typeof APPEARANCE_COLORS)[number];

/**
 * Colors come from a free picker, so a fixed list can't check them. This
 * pattern can: exactly "#" and six lowercase hex digits. Nothing like
 * "red;background:url(...)" fits through.
 */
export const HEX_COLOR = /^#[0-9a-f]{6}$/;

export const DEFAULT_APPEARANCE: Readonly<Appearance> = {
  body: 'normal',
  height: 1,
  skin: '#e7b58a',
  hair: 'short',
  hairColor: '#3b2a20',
  eyes: 'round',
  mouth: 'smile',
  shirt: 'tshirt',
  shirtColor: '#4dabff',
  pants: 'long',
  pantsColor: '#2b3142',
  shoes: 'sneakers',
  shoesColor: '#f1f3f5',
  hat: 'none',
  hatColor: '#ff6b6b',
  eyewear: 'none',
  neck: 'none',
  bag: 'none',
  extraColor: '#ffd43b',
};

/** Keeps a height inside the slider's range, with two decimals. */
export function clampHeight(height: number): number {
  const inRange = Math.min(HEIGHT_MAX, Math.max(HEIGHT_MIN, height));
  return Math.round(inRange * 100) / 100;
}

/**
 * Repairs an appearance from an untrusted place that we want to be forgiving
 * about: localStorage, which may be old (saved before a style was added or
 * renamed) or edited by hand. Every bad field falls back to `fallback`; the
 * good ones are kept, so an update never wipes someone's character.
 *
 * The server does NOT use this. It refuses a bad message as a whole
 * (validation.ts), because an honest client never sends one.
 */
export function repairAppearance(
  raw: unknown,
  fallback: Readonly<Appearance> = DEFAULT_APPEARANCE,
): Appearance {
  const result: Appearance = { ...fallback };
  if (typeof raw !== 'object' || raw === null) return result;
  const input = raw as Record<string, unknown>;
  // One loop over the option lists instead of 12 near-identical ifs. The cast
  // is safe: a value is only written after it was found in that field's list.
  const out = result as unknown as Record<string, unknown>;
  for (const [field, options] of Object.entries(APPEARANCE_OPTIONS)) {
    const value = input[field];
    if (typeof value === 'string' && (options as readonly string[]).includes(value)) {
      out[field] = value;
    }
  }
  for (const field of APPEARANCE_COLORS) {
    const value = input[field];
    if (typeof value === 'string' && HEX_COLOR.test(value.toLowerCase())) {
      out[field] = value.toLowerCase();
    }
  }
  if (typeof input.height === 'number' && Number.isFinite(input.height)) {
    result.height = clampHeight(input.height);
  }
  return result;
}

/** Colors that look good together: random characters pick from these, not from all 16 million. */
const HAIR_COLORS = ['#17120f', '#3b2a20', '#6b4226', '#b5793b', '#e8c872', '#b3392f', '#8d95a5'];
const DYED_HAIR = ['#4dabff', '#f783ac', '#51cf66', '#cc5de8'];
const CLOTH_COLORS = [
  '#4dabff',
  '#ff6b6b',
  '#ffd43b',
  '#51cf66',
  '#cc5de8',
  '#ff922b',
  '#22d3ee',
  '#f783ac',
  '#f1f3f5',
  '#343a46',
];
const PANTS_COLORS = ['#2b3142', '#3b5a8c', '#5b4a3a', '#4a5240', '#1d1f27', '#8a8f9c'];
const SHOE_COLORS = ['#f1f3f5', '#1d1f27', '#ff6b6b', '#4dabff', '#7a5230'];

/**
 * A random character (the "Randomize" button, first visit, bots). `random`
 * returns floats in [0, 1): Math.random in the browser, a seeded one in tests.
 */
export function randomAppearance(random: () => number): Appearance {
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
  /** Accessories are optional extras: "none" about half of the time. */
  const maybe = <T>(items: readonly T[]): T => (random() < 0.5 ? items[0]! : pick(items));
  return {
    body: pick(BODY_TYPES),
    height: clampHeight(HEIGHT_MIN + random() * (HEIGHT_MAX - HEIGHT_MIN)),
    skin: pick(SKIN_TONES),
    hair: pick(HAIR_STYLES),
    hairColor: random() < 0.2 ? pick(DYED_HAIR) : pick(HAIR_COLORS),
    eyes: pick(EYE_STYLES),
    mouth: pick(MOUTH_STYLES),
    shirt: pick(SHIRT_STYLES),
    shirtColor: pick(CLOTH_COLORS),
    pants: pick(PANTS_STYLES),
    pantsColor: pick(PANTS_COLORS),
    shoes: pick(SHOE_STYLES),
    shoesColor: pick(SHOE_COLORS),
    hat: maybe(HAT_STYLES),
    hatColor: pick(CLOTH_COLORS),
    eyewear: maybe(EYEWEAR_STYLES),
    neck: maybe(NECK_STYLES),
    bag: maybe(BAG_STYLES),
    extraColor: pick(CLOTH_COLORS),
  };
}
