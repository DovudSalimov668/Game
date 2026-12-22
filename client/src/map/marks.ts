import {
  getItemDef,
  LOOT_BAG_ID,
  MARK,
  rarityOf,
  ROBOT_DEFS,
  withRarity,
  type MarkPayload,
  type MarkTarget,
  type RobotKind,
} from '@overclock/shared';

/** Phase 9: working with pings: what you point at, what to call it, where to draw it. */

export interface Point {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Something that could be pinged. `radius`: how far from its middle still counts as a hit. */
export interface Pingable extends Point {
  readonly radius: number;
  readonly target: MarkTarget;
}

/**
 * What's under the crosshair? The first thing the line of sight passes close
 * enough to, before it hits a wall; otherwise the spot on that wall or floor.
 * Far things get a little extra room, because they're only a few pixels big.
 */
export function pickMarkTarget(
  eye: Point,
  look: Point,
  wallDistance: number,
  things: Iterable<Pingable>,
): MarkTarget | null {
  let best: MarkTarget | null = null;
  let bestScore = Infinity;
  for (const thing of things) {
    const dx = thing.x - eye.x;
    const dy = thing.y - eye.y;
    const dz = thing.z - eye.z;
    const along = dx * look.x + dy * look.y + dz * look.z;
    if (along < 0.3 || along > Math.min(wallDistance + 0.5, MARK.RANGE)) continue;
    const off = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - along * along));
    const allowed = thing.radius + along * 0.012;
    if (off > allowed) continue;
    // Close to the crosshair counts more than close to you.
    const score = off / allowed + along * 0.01;
    if (score < bestScore) {
      best = thing.target;
      bestScore = score;
    }
  }
  if (best) return best;
  if (wallDistance >= MARK.RANGE) return null;
  const d = Math.max(0, wallDistance - 0.05);
  return { kind: 'spot', x: eye.x + look.x * d, y: eye.y + look.y * d, z: eye.z + look.z * d };
}

/** "Quantum GPU", "Security Drone", "Akbar", "Look here". */
export function markText(mark: MarkPayload, nameOf: (id: string) => string): string {
  switch (mark.kind) {
    case 'item': {
      if (mark.what === LOOT_BAG_ID) return 'Loot bag';
      const name = getItemDef(mark.what ?? '')?.name ?? 'Item';
      return mark.tier && mark.tier > 1 ? withRarity(mark.tier, name) : name;
    }
    case 'robot':
      return ROBOT_DEFS[mark.what as RobotKind]?.name ?? 'Robot';
    case 'player':
      return nameOf(mark.what ?? '');
    case 'spot':
      return 'Look here';
  }
}

export function markColor(mark: MarkPayload, colorOf: (id: string) => string): string {
  if (mark.kind === 'item' && mark.tier) return rarityOf(mark.tier).color;
  if (mark.kind === 'robot') return '#ff6b6b';
  return colorOf(mark.by);
}

/**
 * Where a marker goes on the screen. `x` and `y` are the projected position
 * (-1..1, y up), `behind` is true when the point is behind the camera. Points
 * outside the view stick to the edge, in the right direction.
 */
export function placeOnScreen(
  x: number,
  y: number,
  behind: boolean,
  width: number,
  height: number,
  margin = 46,
): { left: number; top: number; edge: boolean } {
  // Behind you the projection is mirrored.
  let nx = behind ? -x : x;
  let ny = behind ? -y : y;
  const limitX = 1 - (margin * 2) / width;
  const limitY = 1 - (margin * 2) / height;
  const outside = behind || Math.abs(nx) > limitX || Math.abs(ny) > limitY;
  if (outside) {
    const scale = Math.max(Math.abs(nx) / limitX, Math.abs(ny) / limitY, 1e-6);
    nx /= scale;
    ny /= scale;
  }
  return { left: ((nx + 1) / 2) * width, top: ((1 - ny) / 2) * height, edge: outside };
}
