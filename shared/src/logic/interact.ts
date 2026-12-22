import type { MallLayout, SealedBox, SecretDoor } from '../mallgen/types';
import type { Box } from '../physics/geometry';

/**
 * Phase 8: things you hold E for: sealed boxes and the Server Room door.
 * The browser uses these rules to show the prompt; the SERVER uses them again
 * on every tick of the hold, so nobody can open a box from across the mall.
 */
export const INTERACT = {
  /** From the edge of the box or door to your middle, metres. */
  RANGE: 1.5,
  /** Extra distance the server allows (its copy of you lags a little). */
  SERVER_SLACK: 0.4,
  BOX_SECONDS: 2,
  DOOR_SECONDS: 2,
  /** Ripping a box open is loud: robots within this distance come to look. */
  BOX_NOISE: 26,
  DOOR_NOISE: 30,
  /** An opened box is refilled and sealed again after this long. */
  BOX_REFILL_SECONDS: 150,
  /** What a box holds, and its extra luck. */
  BOX_ITEMS: [2, 3],
  BOX_LUCK: 0.5,
  KEYCARD: 'server_keycard',
} as const;

export type InteractTarget =
  { readonly kind: 'box'; readonly id: number } | { readonly kind: 'door'; readonly id: 0 };

/** Distance on the floor plan from (x, z) to the edge of a box; Infinity on another floor. */
export function interactDistance(box: Box, x: number, y: number, z: number): number {
  if (y < box.minY - 1 || y > box.minY + 1.5) return Infinity;
  const dx = Math.max(box.minX - x, 0, x - box.maxX);
  const dz = Math.max(box.minZ - z, 0, z - box.maxZ);
  return Math.hypot(dx, dz);
}

export function interactBox(
  layout: MallLayout,
  target: InteractTarget,
): SealedBox | SecretDoor | null {
  return target.kind === 'door' ? layout.secretDoor : (layout.sealedBoxes[target.id] ?? null);
}

/** The closest closed box or door within reach, if any. */
export function nearestInteractable(
  layout: MallLayout,
  opened: ReadonlySet<number>,
  serverRoomOpen: boolean,
  x: number,
  y: number,
  z: number,
): InteractTarget | null {
  let best: InteractTarget | null = null;
  let bestDistance: number = INTERACT.RANGE;
  for (const box of layout.sealedBoxes) {
    if (opened.has(box.id)) continue;
    const d = interactDistance(box, x, y, z);
    if (d > bestDistance) continue;
    best = { kind: 'box', id: box.id };
    bestDistance = d;
  }
  if (!serverRoomOpen && interactDistance(layout.secretDoor, x, y, z) <= bestDistance) {
    best = { kind: 'door', id: 0 };
  }
  return best;
}
