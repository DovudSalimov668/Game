import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  Group,
  IcosahedronGeometry,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Points,
  PointsMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import {
  DEFAULT_APPEARANCE,
  type Appearance,
  type DeployableView,
  type FxEvent,
  type ProjectileView,
  type ZoneView,
} from '@overclock/shared';
import { CharacterModel } from './characterModel';
import type { Particles } from './particles';

/**
 * Phase 5 combat visuals in the 3D world:
 *  - tracers (beams that fade in 0.12 s), explosions, confetti, teleport trails,
 *  - projectiles, puddles, smoke and gadgets from the snapshot.
 *
 * Nothing here decides anything: the server already did. These are only
 * pictures of what the server reported, so a hacked client that draws
 * everything differently still can't change who got hit.
 *
 * Performance: tracers share ONE LineSegments geometry (one draw call for all
 * of them), confetti is one Points object, explosions are a few pooled
 * spheres. Projectiles are small separate meshes: there are rarely more than
 * a dozen in the air, so they're not worth the extra code of instancing.
 */

const MAX_TRACERS = 128;
const TRACER_LIFE = 0.12;
const MAX_CONFETTI = 400;

interface Tracer {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  color: Color;
  age: number;
}

interface Burst {
  mesh: Mesh<SphereGeometry, MeshBasicMaterial>;
  age: number;
  life: number;
  radius: number;
}

interface Confetto {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
}

interface ProjectileSprite {
  mesh: Mesh;
  target: Vector3;
  seen: number;
}

interface DeployableSprite {
  view: DeployableView;
  object: Group;
  character?: CharacterModel;
  target: Vector3;
  seen: number;
}

const PROJECTILE_GEOMETRY = {
  orb: new SphereGeometry(0.12, 10, 8),
  drone: new BoxGeometry(0.3, 0.1, 0.3),
  disk: new CylinderGeometry(0.2, 0.2, 0.04, 16),
  arrow: new BoxGeometry(0.04, 0.04, 0.6),
  samsa: new IcosahedronGeometry(0.14, 0),
};

export class CombatFx {
  readonly root = new Group();
  private readonly tracers: Tracer[] = [];
  private readonly lines: LineSegments;
  private readonly linePositions: Float32Array;
  private readonly lineColors: Float32Array;
  private readonly bursts: Burst[] = [];
  private readonly confetti: Confetto[] = [];
  private readonly confettiPoints: Points;
  private readonly projectiles = new Map<number, ProjectileSprite>();
  private readonly zones = new Map<number, { mesh: Mesh; seen: number; view: ZoneView }>();
  private readonly deployables = new Map<number, DeployableSprite>();
  private time = 0;

  /** Colors of players by id (decoys look like their owner). */
  colorOf: (id: string) => string = () => '#ffffff';
  /** Phase 7: characters of players by id (a decoy is a copy of its owner). */
  appearanceOf: (id: string) => Appearance = () => ({ ...DEFAULT_APPEARANCE });

  constructor(private readonly particles: Particles) {
    const lineGeometry = new BufferGeometry();
    this.linePositions = new Float32Array(MAX_TRACERS * 6);
    this.lineColors = new Float32Array(MAX_TRACERS * 6);
    lineGeometry.setAttribute(
      'position',
      new BufferAttribute(this.linePositions, 3).setUsage(DynamicDrawUsage),
    );
    lineGeometry.setAttribute(
      'color',
      new BufferAttribute(this.lineColors, 3).setUsage(DynamicDrawUsage),
    );
    this.lines = new LineSegments(
      lineGeometry,
      new LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    this.lines.frustumCulled = false;
    this.root.add(this.lines);

    const confettiGeometry = new BufferGeometry();
    confettiGeometry.setAttribute(
      'position',
      new BufferAttribute(new Float32Array(MAX_CONFETTI * 3), 3).setUsage(DynamicDrawUsage),
    );
    const colors = new Float32Array(MAX_CONFETTI * 3);
    const c = new Color();
    for (let i = 0; i < MAX_CONFETTI; i++) {
      c.setHSL(Math.random(), 1, 0.6);
      colors.set([c.r, c.g, c.b], i * 3);
    }
    confettiGeometry.setAttribute('color', new BufferAttribute(colors, 3));
    this.confettiPoints = new Points(
      confettiGeometry,
      new PointsMaterial({ size: 0.07, vertexColors: true, fog: false }),
    );
    this.confettiPoints.frustumCulled = false;
    this.root.add(this.confettiPoints);
  }

  /** One server tick's worth of effects. */
  play(events: readonly FxEvent[]): void {
    for (const e of events) {
      switch (e.k) {
        case 'shot':
          this.tracer(e.a, e.b, e.c);
          if (e.hit) this.burst(e.b, 0.25, e.c, 0.15);
          this.particles.sparks(e.b, e.c, e.hit ? 10 : 6);
          break;
        case 'boom':
          this.burst(e.p, e.r, e.c, 0.45);
          this.particles.explosion(e.p, e.r, e.c);
          break;
        case 'confetti':
          for (let i = 0; i < 40; i++) this.confetto(e.p);
          break;
        case 'blink':
          this.tracer(e.a, e.b, '#da77f2');
          this.burst(e.b, 0.8, '#da77f2', 0.3);
          break;
        case 'pop':
          this.burst(e.p, 0.7, '#74c0fc', 0.25);
          break;
        case 'revive':
          this.burst(e.p, 1.6, '#ffd43b', 0.6);
          break;
        case 'gadget':
          this.burst(e.p, 0.4, '#ffffff', 0.2);
          break;
        // Phase 6: robots.
        case 'zap':
          this.lightning(e.a, e.b, '#7cf9ff');
          if (e.hit) this.burst(e.b, 0.35, '#7cf9ff', 0.2);
          this.particles.sparks(e.b, '#7cf9ff', 8);
          break;
        case 'alarm':
          this.burst(e.p, 1.4, '#ff3b3b', 0.5);
          break;
        case 'rdie': {
          const boss = e.rk === 'mech' || e.rk === 'janitor';
          const size = boss ? 3 : e.rk === 'mannequin' ? 1.3 : 0.9;
          this.burst(e.p, size, '#ffb02e', 0.5);
          this.burst(e.p, size * 0.5, '#ffffff', 0.25);
          // Bits and screws fly everywhere (bosses pop like a piñata).
          const bits = boss ? 120 : 25;
          for (let i = 0; i < bits; i++) this.confetto(e.p);
          this.particles.explosion(e.p, boss ? 2.6 : 0.9, '#ffb02e');
          this.particles.sparks(e.p, '#9fe8ff', boss ? 50 : 14);
          break;
        }
        // Phase 8: the Janitor and sealed boxes.
        case 'soap':
          this.warnings.push(this.buildWarning(e.p, e.r, e.ms / 1000));
          break;
        case 'unbox':
          this.burst(e.p, 0.9, '#ffd43b', 0.4);
          for (let i = 0; i < 14; i++) this.confetto(e.p);
          this.particles.dust(e.p, 16);
          break;
        default:
          break;
      }
    }
  }

  /**
   * Where a thrown blob of soap will land: a ring on the floor that fills up
   * until it does. Your chance to step out of it.
   */
  private readonly warnings: {
    mesh: Mesh<CylinderGeometry, MeshBasicMaterial>;
    age: number;
    life: number;
    r: number;
  }[] = [];
  private buildWarning(p: readonly number[], r: number, life: number) {
    const mesh = new Mesh(
      new CylinderGeometry(1, 1, 0.03, 32),
      new MeshBasicMaterial({
        color: '#7fe3ff',
        transparent: true,
        opacity: 0.35,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    );
    mesh.position.set(p[0]!, p[1]! + 0.05, p[2]!);
    mesh.scale.set(0.1, 1, 0.1);
    this.root.add(mesh);
    return { mesh, age: 0, life, r };
  }

  /** A taser bolt: a jagged line in 5 pieces, redrawn as tracers. */
  private lightning(a: readonly number[], b: readonly number[], color: string): void {
    const pieces = 5;
    let prev = [a[0]!, a[1]!, a[2]!];
    for (let i = 1; i <= pieces; i++) {
      const t = i / pieces;
      const jitter = i === pieces ? 0 : 0.25;
      const next = [
        a[0]! + (b[0]! - a[0]!) * t + (Math.random() - 0.5) * jitter,
        a[1]! + (b[1]! - a[1]!) * t + (Math.random() - 0.5) * jitter,
        a[2]! + (b[2]! - a[2]!) * t + (Math.random() - 0.5) * jitter,
      ];
      this.tracer(prev, next, color);
      prev = next;
    }
  }

  private tracer(a: readonly number[], b: readonly number[], color: string): void {
    if (this.tracers.length >= MAX_TRACERS) this.tracers.shift();
    this.tracers.push({
      ax: a[0]!,
      ay: a[1]!,
      az: a[2]!,
      bx: b[0]!,
      by: b[1]!,
      bz: b[2]!,
      color: new Color(color),
      age: 0,
    });
  }

  private burst(p: readonly number[], radius: number, color: string, life: number): void {
    let burst = this.bursts.find((b) => b.age >= b.life);
    if (!burst) {
      if (this.bursts.length >= 24) return;
      const mesh = new Mesh(
        new SphereGeometry(1, 16, 12),
        new MeshBasicMaterial({
          transparent: true,
          blending: AdditiveBlending,
          depthWrite: false,
          fog: false,
        }),
      );
      burst = { mesh, age: 0, life, radius };
      this.bursts.push(burst);
      this.root.add(mesh);
    }
    burst.age = 0;
    burst.life = life;
    burst.radius = radius;
    burst.mesh.material.color.set(color);
    burst.mesh.position.set(p[0]!, p[1]!, p[2]!);
    burst.mesh.visible = true;
  }

  private confetto(p: readonly number[]): void {
    if (this.confetti.length >= MAX_CONFETTI) this.confetti.shift();
    this.confetti.push({
      x: p[0]!,
      y: p[1]!,
      z: p[2]!,
      vx: (Math.random() - 0.5) * 4,
      vy: Math.random() * 4 + 1,
      vz: (Math.random() - 0.5) * 4,
      age: 0,
    });
  }

  /** Projectiles, zones and gadgets from the latest snapshot. */
  setEntities(
    projectiles: readonly ProjectileView[],
    zones: readonly ZoneView[],
    deployables: readonly DeployableView[],
  ): void {
    const stamp = ++this.stampCounter;
    for (const p of projectiles) {
      let sprite = this.projectiles.get(p.id);
      if (!sprite) {
        const mesh = new Mesh(
          PROJECTILE_GEOMETRY[p.s] ?? PROJECTILE_GEOMETRY.orb,
          new MeshBasicMaterial({ color: p.c, fog: false }),
        );
        mesh.position.set(p.x, p.y, p.z);
        this.root.add(mesh);
        sprite = { mesh, target: new Vector3(p.x, p.y, p.z), seen: stamp };
        this.projectiles.set(p.id, sprite);
      }
      sprite.target.set(p.x, p.y, p.z);
      sprite.seen = stamp;
    }
    for (const [id, sprite] of this.projectiles) {
      if (sprite.seen === stamp) continue;
      this.root.remove(sprite.mesh);
      (sprite.mesh.material as MeshBasicMaterial).dispose();
      this.projectiles.delete(id);
    }

    for (const z of zones) {
      let entry = this.zones.get(z.id);
      if (!entry) {
        const mesh =
          z.k === 'smoke'
            ? new Mesh(
                new SphereGeometry(1, 16, 12),
                new MeshLambertMaterial({
                  color: '#c9ced6',
                  transparent: true,
                  opacity: 0.82,
                  depthWrite: false,
                }),
              )
            : new Mesh(
                new CylinderGeometry(1, 1, 0.06, 32),
                new MeshBasicMaterial({
                  color: z.k === 'soap' ? '#8fdcff' : '#9cff57',
                  transparent: true,
                  opacity: z.k === 'soap' ? 0.38 : 0.45,
                  blending: AdditiveBlending,
                  depthWrite: false,
                }),
              );
        this.root.add(mesh);
        entry = { mesh, seen: stamp, view: z };
        this.zones.set(z.id, entry);
      }
      entry.view = z;
      entry.seen = stamp;
      if (z.k === 'smoke') {
        entry.mesh.position.set(z.x, z.y + z.r * 0.6, z.z);
        entry.mesh.scale.set(z.r, z.r * 0.8, z.r);
      } else {
        entry.mesh.position.set(z.x, z.y + 0.04, z.z);
        entry.mesh.scale.set(z.r, 1, z.r);
      }
    }
    for (const [id, entry] of this.zones) {
      if (entry.seen === stamp) continue;
      this.root.remove(entry.mesh);
      entry.mesh.geometry.dispose();
      (entry.mesh.material as MeshBasicMaterial).dispose();
      this.zones.delete(id);
    }

    for (const d of deployables) {
      let sprite = this.deployables.get(d.id);
      if (!sprite) {
        sprite = this.buildDeployable(d, stamp);
        this.deployables.set(d.id, sprite);
        this.root.add(sprite.object);
      }
      sprite.view = d;
      sprite.seen = stamp;
      sprite.target.set(d.x, d.y, d.z);
    }
    for (const [id, sprite] of this.deployables) {
      if (sprite.seen === stamp) continue;
      this.root.remove(sprite.object);
      sprite.character?.dispose();
      this.deployables.delete(id);
    }
  }

  private stampCounter = 0;

  private buildDeployable(d: DeployableView, stamp: number): DeployableSprite {
    const object = new Group();
    object.position.set(d.x, d.y, d.z);
    let character: CharacterModel | undefined;
    if (d.k === 'decoy') {
      // A hologram of its owner, a little see-through and blue.
      character = new CharacterModel(this.appearanceOf(d.owner));
      character.root.traverse((o) => {
        const mesh = o as Mesh;
        if (mesh.isMesh) {
          mesh.material = new MeshBasicMaterial({
            color: this.colorOf(d.owner),
            // Only the face has a texture: keep it, so the hologram has eyes.
            map: (mesh.material as MeshLambertMaterial).map ?? null,
            transparent: true,
            opacity: 0.55,
            blending: AdditiveBlending,
            depthWrite: false,
          });
        }
      });
      object.add(character.root);
    } else if (d.k === 'turret') {
      const base = new Mesh(
        new CylinderGeometry(0.3, 0.35, 0.4, 12),
        new MeshLambertMaterial({ color: '#495057' }),
      );
      base.position.y = 0.2;
      const head = new Mesh(
        new BoxGeometry(0.35, 0.25, 0.5),
        new MeshLambertMaterial({ color: '#ffa94d', emissive: '#4a2a00' }),
      );
      head.position.y = 0.6;
      const barrel = new Mesh(
        new CylinderGeometry(0.04, 0.04, 0.4, 8).rotateX(Math.PI / 2),
        new MeshLambertMaterial({ color: '#212529' }),
      );
      barrel.position.set(0, 0.6, -0.4);
      object.add(base, head, barrel);
    } else if (d.k === 'vacuum') {
      const body = new Mesh(
        new CylinderGeometry(0.32, 0.34, 0.14, 20),
        new MeshLambertMaterial({ color: '#dee2e6' }),
      );
      body.position.y = 0.09;
      const eye = new Mesh(
        new BoxGeometry(0.2, 0.04, 0.04),
        new MeshBasicMaterial({ color: '#ff3b3b' }),
      );
      eye.position.set(0, 0.14, -0.3);
      object.add(body, eye);
    } else {
      const ring = new Mesh(
        new TorusGeometry(0.7, 0.08, 10, 32),
        new MeshBasicMaterial({
          color: '#da77f2',
          transparent: true,
          opacity: 0.9,
          blending: AdditiveBlending,
        }),
      );
      ring.position.y = 1;
      const disc = new Mesh(
        new CylinderGeometry(0.65, 0.65, 0.02, 32).rotateX(Math.PI / 2),
        new MeshBasicMaterial({
          color: '#7048e8',
          transparent: true,
          opacity: 0.35,
          blending: AdditiveBlending,
          depthWrite: false,
        }),
      );
      disc.position.y = 1;
      object.add(ring, disc);
    }
    return {
      view: d,
      object,
      ...(character ? { character } : {}),
      target: new Vector3(d.x, d.y, d.z),
      seen: stamp,
    };
  }

  update(dt: number): void {
    this.time += dt;
    for (let i = this.warnings.length - 1; i >= 0; i--) {
      const w = this.warnings[i]!;
      w.age += dt;
      const t = Math.min(1, w.age / w.life);
      w.mesh.scale.set(w.r * t, 1, w.r * t);
      w.mesh.material.opacity = 0.2 + 0.3 * t;
      if (t < 1) continue;
      const { x, y, z } = w.mesh.position;
      this.particles.bubbles([x, y + 0.1, z], w.r * 0.8, 26);
      this.root.remove(w.mesh);
      w.mesh.geometry.dispose();
      w.mesh.material.dispose();
      this.warnings.splice(i, 1);
    }
    // Tracers: fade and drop.
    let n = 0;
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i]!;
      t.age += dt;
      if (t.age > TRACER_LIFE) {
        this.tracers.splice(i, 1);
        continue;
      }
      const fade = 1 - t.age / TRACER_LIFE;
      this.linePositions.set([t.ax, t.ay, t.az, t.bx, t.by, t.bz], n * 6);
      const r = t.color.r * fade;
      const g = t.color.g * fade;
      const b = t.color.b * fade;
      this.lineColors.set([r, g, b, r, g, b], n * 6);
      n++;
    }
    const geometry = this.lines.geometry;
    geometry.setDrawRange(0, n * 2);
    geometry.attributes.position!.needsUpdate = true;
    geometry.attributes.color!.needsUpdate = true;

    for (const b of this.bursts) {
      if (b.age >= b.life) continue;
      b.age += dt;
      const t = Math.min(1, b.age / b.life);
      b.mesh.scale.setScalar(Math.max(0.05, b.radius * (0.3 + 0.7 * t)));
      b.mesh.material.opacity = 0.7 * (1 - t);
      if (b.age >= b.life) b.mesh.visible = false;
    }

    const positions = this.confettiPoints.geometry.attributes.position as BufferAttribute;
    let m = 0;
    for (let i = this.confetti.length - 1; i >= 0; i--) {
      const c = this.confetti[i]!;
      c.age += dt;
      if (c.age > 1.6) {
        this.confetti.splice(i, 1);
        continue;
      }
      c.vy -= 9 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;
      positions.setXYZ(m++, c.x, c.y, c.z);
    }
    this.confettiPoints.geometry.setDrawRange(0, m);
    positions.needsUpdate = true;

    // Projectiles glide toward their latest reported spot (20 updates/s → smooth).
    const follow = Math.min(1, dt * 18);
    for (const p of this.projectiles.values()) {
      p.mesh.position.lerp(p.target, follow);
      p.mesh.rotation.y += dt * 12;
    }
    for (const z of this.zones.values()) {
      if (z.view.k === 'soap' && Math.random() < dt * 5)
        this.particles.bubbles([z.view.x, z.view.y + 0.1, z.view.z], z.view.r * 0.8, 1);
      if (z.view.k === 'leak') {
        (z.mesh.material as MeshBasicMaterial).opacity = 0.35 + Math.sin(this.time * 4) * 0.1;
      }
    }
    for (const d of this.deployables.values()) {
      d.object.position.lerp(d.target, follow);
      if (d.character) {
        // The decoy stands still in its owner's pose, relative to its group.
        d.character.update(0, 0, 0, d.view.yaw, 0, false, 0, dt);
      } else {
        d.object.rotation.y = d.view.k === 'portal' ? this.time * 1.5 : d.view.yaw;
      }
    }
  }

  get counts(): { tracers: number; projectiles: number; zones: number; deployables: number } {
    return {
      tracers: this.tracers.length,
      projectiles: this.projectiles.size,
      zones: this.zones.size,
      deployables: this.deployables.size,
    };
  }

  dispose(): void {
    this.lines.geometry.dispose();
    (this.lines.material as LineBasicMaterial).dispose();
    this.confettiPoints.geometry.dispose();
    (this.confettiPoints.material as PointsMaterial).dispose();
    for (const b of this.bursts) {
      b.mesh.geometry.dispose();
      b.mesh.material.dispose();
    }
    for (const d of this.deployables.values()) d.character?.dispose();
    for (const w of this.warnings) {
      w.mesh.geometry.dispose();
      w.mesh.material.dispose();
    }
  }
}
