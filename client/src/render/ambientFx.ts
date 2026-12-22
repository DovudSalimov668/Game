import type { MallLayout } from '@overclock/shared';
import type { Particles } from './particles';

interface Source {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly kind: 'kazan' | 'tandoor' | 'grill';
}

/** Things further away than this don't smoke: nobody would see it. */
const REACH = 26;

/**
 * Phase 9: little signs of life: steam over the kazan, embers from the
 * tandoor and the grill, dust floating in the moonlight of the atrium. All of
 * it only near the camera.
 */
export class AmbientFx {
  private readonly sources: Source[];
  private timer = 0;

  constructor(
    private readonly layout: MallLayout,
    private readonly particles: Particles,
  ) {
    this.sources = layout.solids.flatMap((s): Source[] => {
      if (s.kind !== 'kazan' && s.kind !== 'tandoor' && s.kind !== 'grill') return [];
      const x = (s.minX + s.maxX) / 2;
      const z = (s.minZ + s.maxZ) / 2;
      return [{ x, y: s.minY + 1.2, z, kind: s.kind }];
    });
  }

  update(dt: number, camera: { readonly x: number; readonly y: number; readonly z: number }): void {
    // 12 times a second is enough: particles do the moving.
    this.timer += dt;
    if (this.timer < 1 / 12) return;
    this.timer = Math.min(this.timer - 1 / 12, 1 / 12);
    for (const s of this.sources) {
      if (Math.abs(s.y - camera.y) > 4 || Math.hypot(s.x - camera.x, s.z - camera.z) > REACH)
        continue;
      if (s.kind === 'kazan') this.particles.steam(s.x, s.y, s.z, 0.7);
      else if (Math.random() < 0.6)
        this.particles.embers(s.x, s.y, s.z, s.kind === 'grill' ? 1.4 : 0.35);
      if (s.kind === 'grill' && Math.random() < 0.4) this.particles.steam(s.x, s.y, s.z, 1.2);
    }
    const { atrium, floors, floorHeight } = this.layout;
    const x = camera.x + (Math.random() * 2 - 1) * 9;
    const y = camera.y + (Math.random() * 2 - 1) * 4;
    const z = camera.z + (Math.random() * 2 - 1) * 9;
    const inside = x > atrium.minX && x < atrium.maxX && z > atrium.minZ && z < atrium.maxZ;
    if (inside && y > 0.2 && y < floors * floorHeight) this.particles.mote(x, y, z);
  }
}
