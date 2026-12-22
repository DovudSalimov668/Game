import { PLAYER_COLORS, sanitizeName } from '@overclock/shared';

const STORAGE_KEY = 'overclock-mall.profile';

export interface Profile {
  name: string;
  color: string;
}

/**
 * Your name and color, remembered in localStorage between visits.
 * `?name=Dovud` in the URL overrides the saved name (handy for testing with
 * several tabs on one laptop: each tab gets its own name).
 */
export function loadProfile(): Profile {
  let saved: Partial<Profile> = {};
  try {
    saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<Profile>;
  } catch {
    // Corrupt or blocked storage: start fresh.
  }
  const fromUrl = sanitizeName(new URLSearchParams(window.location.search).get('name'));
  const name =
    fromUrl ?? sanitizeName(saved.name) ?? `Guest-${Math.floor(1000 + Math.random() * 9000)}`;
  const color =
    typeof saved.color === 'string' && (PLAYER_COLORS as readonly string[]).includes(saved.color)
      ? saved.color
      : PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)]!;
  const profile = { name, color };
  if (!fromUrl) saveProfile(profile);
  return profile;
}

export function saveProfile(profile: Profile): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Not important enough to crash over.
  }
}
