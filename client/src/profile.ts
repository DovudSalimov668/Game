import {
  PLAYER_COLORS,
  randomAppearance,
  repairAppearance,
  sanitizeName,
  type Appearance,
} from '@overclock/shared';

const STORAGE_KEY = 'overclock-mall.profile';

export interface Profile {
  name: string;
  color: string;
  appearance: Appearance;
}

/**
 * Tabs opened with `?name=Dovud` get their own saved profile. All tabs of one
 * browser share localStorage, so without this, two test tabs on one laptop
 * would keep overwriting each other's character.
 */
function storageKey(): string {
  const fromUrl = nameFromUrl();
  return fromUrl ? `${STORAGE_KEY}.${fromUrl}` : STORAGE_KEY;
}

function nameFromUrl(): string | null {
  return sanitizeName(new URLSearchParams(window.location.search).get('name'));
}

/**
 * Your name, color and character, remembered in localStorage between visits.
 * `?name=Dovud` in the URL overrides the saved name (handy for testing with
 * several tabs on one laptop: each tab gets its own name).
 *
 * localStorage can hold anything: an older version's profile, or something a
 * curious player typed in DevTools. So every field is checked on the way in,
 * and a bad one is replaced without losing the good ones.
 */
export function loadProfile(): Profile {
  let saved: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(storageKey()) ?? '{}');
    if (typeof parsed === 'object' && parsed !== null) saved = parsed as Record<string, unknown>;
  } catch {
    // Corrupt or blocked storage: start fresh.
  }
  const name =
    nameFromUrl() ?? sanitizeName(saved.name) ?? `Guest-${Math.floor(1000 + Math.random() * 9000)}`;
  const color =
    typeof saved.color === 'string' && (PLAYER_COLORS as readonly string[]).includes(saved.color)
      ? saved.color
      : PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)]!;
  // First visit: a random character (in your name color), so four new players
  // don't all look the same.
  const appearance = repairAppearance(saved.appearance, {
    ...randomAppearance(Math.random),
    shirtColor: color,
  });
  const profile = { name, color, appearance };
  saveProfile(profile);
  return profile;
}

export function saveProfile(profile: Profile): void {
  try {
    window.localStorage.setItem(storageKey(), JSON.stringify(profile));
  } catch {
    // Not important enough to crash over.
  }
}
