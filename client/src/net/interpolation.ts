import type { PlayerSnapshot } from '@overclock/shared';

/** One remote player's state at one server time. */
export interface RemoteSample {
  t: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  crouching: boolean;
  /** Phase 7: feet on the floor (false = jump pose). */
  grounded: boolean;
  speed: number;
}

/**
 * Entity interpolation for OTHER players.
 *
 * Snapshots arrive 20 times a second, but we draw 60+ frames a second. If we
 * drew each player at their latest snapshot, they'd move in jerky 50 ms hops.
 * Instead we draw them slightly in the past (INTERPOLATION_DELAY_MS = 100 ms),
 * where we always have a snapshot before AND after, and blend between the two.
 * The cost: you see others 100 ms late. On a LAN that's a good trade for
 * perfectly smooth motion.
 */
export class SnapshotBuffer {
  private readonly samples: RemoteSample[] = [];

  push(t: number, snap: PlayerSnapshot): void {
    const last = this.samples[this.samples.length - 1];
    if (last && t <= last.t) return; // out of order or duplicate
    this.samples.push({
      t,
      x: snap.x,
      y: snap.y,
      z: snap.z,
      yaw: snap.yaw,
      pitch: snap.pitch,
      crouching: snap.crouching,
      grounded: snap.grounded,
      speed: snap.speed,
    });
    // One second of history is plenty.
    while (this.samples.length > 2 && this.samples[0]!.t < t - 1000) this.samples.shift();
  }

  /** Forget everything (after a respawn, so the body doesn't glide across the mall). */
  clear(): void {
    this.samples.length = 0;
  }

  get latestTime(): number {
    return this.samples[this.samples.length - 1]?.t ?? -Infinity;
  }

  /** The interpolated state at server time `renderTime`, or null if we have nothing yet. */
  sample(renderTime: number, out: RemoteSample): RemoteSample | null {
    const n = this.samples.length;
    if (n === 0) return null;
    const first = this.samples[0]!;
    const last = this.samples[n - 1]!;
    if (renderTime <= first.t) return Object.assign(out, first);
    // Past the newest snapshot (packets late): hold the last known state rather
    // than guessing ahead.
    if (renderTime >= last.t) return Object.assign(out, last);

    let i = n - 2;
    while (i > 0 && this.samples[i]!.t > renderTime) i--;
    const a = this.samples[i]!;
    const b = this.samples[i + 1]!;
    const f = (renderTime - a.t) / (b.t - a.t);
    out.t = renderTime;
    out.x = a.x + (b.x - a.x) * f;
    out.y = a.y + (b.y - a.y) * f;
    out.z = a.z + (b.z - a.z) * f;
    out.yaw = lerpAngle(a.yaw, b.yaw, f);
    out.pitch = a.pitch + (b.pitch - a.pitch) * f;
    out.crouching = f < 0.5 ? a.crouching : b.crouching;
    out.grounded = f < 0.5 ? a.grounded : b.grounded;
    out.speed = a.speed + (b.speed - a.speed) * f;
    return out;
  }
}

/** Blends two angles the short way round (350° → 10° goes through 0°, not 180°). */
export function lerpAngle(a: number, b: number, f: number): number {
  let diff = (b - a) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * f;
}
