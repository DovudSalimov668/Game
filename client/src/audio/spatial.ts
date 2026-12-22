/** Phase 9: where a sound comes from, as pure math. */

export interface Listener {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface SpatialMix {
  /** 0 = too far away to hear, 1 = right here. */
  readonly gain: number;
  /** -1 = left ear, 1 = right ear. */
  readonly pan: number;
  /** Through a floor: only the low part of the sound arrives. */
  readonly muffled: boolean;
}

/**
 * How a sound at `p` arrives at the listener, if it can be heard up to
 * `range` metres away. Sounds from another floor are quieter and dull, so you
 * can tell "above me" from "next door".
 */
export function spatialMix(
  me: Readonly<Listener>,
  p: { readonly x: number; readonly y: number; readonly z: number },
  range: number,
): SpatialMix {
  const dx = p.x - me.x;
  const dy = p.y - me.y;
  const dz = p.z - me.z;
  const distance = Math.hypot(dx, dy, dz);
  const muffled = Math.abs(dy) > 3.6;
  const near = Math.max(0, 1 - distance / range);
  const gain = near ** 1.5 * (muffled ? 0.55 : 1);
  // Your right-hand side for this yaw (same convention as the movement code).
  const side = distance < 1e-6 ? 0 : (dx * Math.cos(me.yaw) - dz * Math.sin(me.yaw)) / distance;
  // Very close sounds are in both ears.
  const pan = side * Math.min(1, distance / 2.5) * 0.85;
  return { gain, pan, muffled };
}
