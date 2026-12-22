import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  Points,
  PointsMaterial,
  RingGeometry,
} from 'three';
import type { JackpotPayload, Workbench } from '@overclock/shared';

const SPARKS = 56;
const SPARK_COLORS = ['#fff6a0', '#ffd23f', '#4fd1ff', '#ff3ad0'];

interface SparkSet {
  points: Points;
  velocity: Float32Array;
  life: Float32Array;
}

interface Beam {
  group: Group;
  until: number;
  ring: Mesh;
}

/**
 * Effects over the Fusion Workbenches (Phase 4):
 *  - sparks fly while someone is fusing there. Everyone nearby sees them, hears
 *    them, and gets a pulse on the minimap: fusing is noisy (spec 8.1);
 *  - a golden beam over the bench after a jackpot, visible from anywhere in
 *    the mall (it ignores fog on purpose: now everyone knows where you are).
 * Both are additive (they only brighten) and cost one draw call each.
 */
export class WorkbenchFx {
  readonly root = new Group();
  private readonly sparks = new Map<number, SparkSet>();
  private readonly beams: Beam[] = [];
  private readonly sparkMaterial = new PointsMaterial({
    size: 0.06,
    vertexColors: true,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  private readonly beamMaterial = new MeshBasicMaterial({
    color: '#ffd700',
    transparent: true,
    opacity: 0.55,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    fog: false,
  });

  constructor(private readonly benches: readonly Workbench[]) {
    this.root.name = 'workbench-fx';
  }

  /** Where jackpot beams stand right now: the maps show them to everyone. */
  get beamPlaces(): readonly { x: number; y: number; z: number }[] {
    return this.beams.map((b) => b.group.position);
  }

  /** Jackpot beams standing right now (for tests and F3). */
  get beamCount(): number {
    return this.beams.length;
  }

  /** Which benches are busy right now (from the snapshot). */
  setBusy(ids: readonly number[]): void {
    const busy = new Set(ids);
    for (const [id, set] of this.sparks) {
      if (busy.has(id)) continue;
      this.root.remove(set.points);
      set.points.geometry.dispose();
      this.sparks.delete(id);
    }
    for (const id of busy) {
      const bench = this.benches[id];
      if (!bench || this.sparks.has(id)) continue;
      const geometry = new BufferGeometry();
      const positions = new Float32Array(SPARKS * 3);
      const colors = new Float32Array(SPARKS * 3);
      const color = new Color();
      for (let i = 0; i < SPARKS; i++) {
        color.set(SPARK_COLORS[i % SPARK_COLORS.length]!);
        colors.set([color.r, color.g, color.b], i * 3);
        positions.set([bench.x, bench.y + 0.1, bench.z], i * 3);
      }
      geometry.setAttribute('position', new BufferAttribute(positions, 3));
      geometry.setAttribute('color', new BufferAttribute(colors, 3));
      const points = new Points(geometry, this.sparkMaterial);
      points.frustumCulled = false;
      this.root.add(points);
      const life = new Float32Array(SPARKS);
      for (let i = 0; i < SPARKS; i++) life[i] = -Math.random(); // staggered start
      this.sparks.set(id, { points, velocity: new Float32Array(SPARKS * 3), life });
    }
  }

  jackpot(payload: JackpotPayload): void {
    // The group stands on the bench, so spinning it turns the beam in place.
    const group = new Group();
    group.position.set(payload.x, payload.y, payload.z);
    const beam = new Mesh(new CylinderGeometry(0.35, 0.6, 14, 20, 1, true), this.beamMaterial);
    beam.position.y = 7;
    const ring = new Mesh(new RingGeometry(0.6, 0.9, 32), this.beamMaterial);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    group.add(beam, ring);
    this.root.add(group);
    this.beams.push({ group, until: payload.until, ring });
  }

  update(dt: number, serverNow: number, time: number): void {
    for (const [id, set] of this.sparks) {
      const bench = this.benches[id]!;
      const pos = set.points.geometry.getAttribute('position') as BufferAttribute;
      const arr = pos.array as Float32Array;
      for (let i = 0; i < SPARKS; i++) {
        const before = set.life[i]!;
        const life = before + dt;
        set.life[i] = life;
        if (life >= 0 && (before < 0 || life > 0.7)) {
          // Respawn at the middle of the bench, flying up and outward.
          set.life[i] = 0;
          arr[i * 3] = bench.x + (Math.random() - 0.5) * 0.4;
          arr[i * 3 + 1] = bench.y + 0.05;
          arr[i * 3 + 2] = bench.z + (Math.random() - 0.5) * 0.2;
          set.velocity[i * 3] = (Math.random() - 0.5) * 2.4;
          set.velocity[i * 3 + 1] = 1.5 + Math.random() * 2;
          set.velocity[i * 3 + 2] = (Math.random() - 0.5) * 2.4;
        }
        if (set.life[i]! < 0) continue;
        set.velocity[i * 3 + 1]! -= 9.8 * dt;
        arr[i * 3]! += set.velocity[i * 3]! * dt;
        arr[i * 3 + 1] = Math.max(bench.y, arr[i * 3 + 1]! + set.velocity[i * 3 + 1]! * dt);
        arr[i * 3 + 2]! += set.velocity[i * 3 + 2]! * dt;
      }
      pos.needsUpdate = true;
    }
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const beam = this.beams[i]!;
      if (serverNow > beam.until) {
        this.root.remove(beam.group);
        beam.group.traverse((o) => {
          if (o instanceof Mesh) o.geometry.dispose();
        });
        this.beams.splice(i, 1);
        continue;
      }
      beam.ring.scale.setScalar(1 + 0.25 * Math.sin(time * 4));
      beam.group.rotation.y = time * 0.5;
    }
  }

  dispose(): void {
    this.setBusy([]);
    for (const beam of this.beams) this.root.remove(beam.group);
    this.beams.length = 0;
    this.sparkMaterial.dispose();
    this.beamMaterial.dispose();
  }
}
