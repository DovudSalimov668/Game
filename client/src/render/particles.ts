import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Fog,
  Group,
  NormalBlending,
  Points,
  ShaderMaterial,
  type Camera,
  type PerspectiveCamera,
  type Scene,
  type WebGLRenderer,
} from 'three';

/** Most particles alive at once, per kind of blending, at quality 1. */
const CAPACITY = 900;

export interface Burst {
  readonly count: number;
  readonly color: string;
  /** Second color: each particle gets a random mix of both. */
  readonly color2?: string;
  /** Start speed in a random direction, m/s. */
  readonly speed: number;
  /** Added to the vertical speed: positive = up. */
  readonly rise?: number;
  /** m/s² downward. Negative floats up, like steam. */
  readonly gravity?: number;
  /** Seconds. Each particle gets 60-100% of it. */
  readonly life: number;
  /** Diameter in metres at the start and at the end. */
  readonly size: readonly [number, number];
  readonly alpha?: number;
  /** Start positions are spread this far around the point, metres. */
  readonly spread?: number;
  /** Slows particles down: share of speed lost per second. */
  readonly drag?: number;
}

/**
 * Phase 9: all particles of the game in two draw calls: one for things that
 * glow (sparks, embers, solar motes) and one for things that cover (smoke,
 * steam, dust). Particles live in plain arrays that never grow: a new one
 * takes the place of the oldest, so a big fight can't slow the game down.
 */
export class Particles {
  readonly root = new Group();
  private readonly glow = new Pool(true);
  private readonly smoke = new Pool(false);
  /** From the graphics preset: multiplies the number of particles. */
  quality = 1;

  constructor() {
    this.root.name = 'particles';
    this.root.add(this.glow.points, this.smoke.points);
  }

  burst(kind: 'glow' | 'smoke', x: number, y: number, z: number, b: Burst): void {
    const wanted = b.count * this.quality;
    // 0.35 of a particle = one particle in 35% of the cases.
    const count = Math.floor(wanted) + (Math.random() < wanted % 1 ? 1 : 0);
    const pool = kind === 'glow' ? this.glow : this.smoke;
    for (let i = 0; i < count; i++) pool.spawn(x, y, z, b);
  }

  // --- The recipes the game uses. ---

  /** Metal on metal, bullets on walls. */
  sparks(p: readonly number[], color = '#ffd27a', count = 9): void {
    this.burst('glow', p[0]!, p[1]!, p[2]!, {
      count,
      color,
      color2: '#ffffff',
      speed: 3.6,
      rise: 1.2,
      gravity: 11,
      life: 0.45,
      size: [0.05, 0.015],
      drag: 1.2,
    });
  }

  explosion(p: readonly number[], radius: number, color: string): void {
    const [x, y, z] = p as [number, number, number];
    this.burst('glow', x, y, z, {
      count: 14 + radius * 8,
      color,
      color2: '#fff2c0',
      speed: 3 + radius * 1.6,
      rise: 1.5,
      gravity: 7,
      life: 0.7,
      size: [0.12, 0.02],
      drag: 1.5,
    });
    this.burst('smoke', x, y, z, {
      count: 4 + radius * 3,
      color: '#5a6072',
      color2: '#9aa2b5',
      speed: 0.8 + radius * 0.35,
      rise: 0.7,
      gravity: -0.4,
      life: 1.7,
      size: [0.4 + radius * 0.15, 1.1 + radius * 0.35],
      alpha: 0.35,
      spread: radius * 0.3,
      drag: 1.6,
    });
  }

  /** A crate ripped open, someone landing. */
  dust(p: readonly number[], count: number, color = '#c2ab8d'): void {
    this.burst('smoke', p[0]!, p[1]!, p[2]!, {
      count,
      color,
      speed: 1.1,
      rise: 0.4,
      gravity: 0.3,
      life: 0.9,
      size: [0.12, 0.5],
      alpha: 0.35,
      spread: 0.35,
      drag: 2.2,
    });
  }

  /** The Janitor's soap. */
  bubbles(p: readonly number[], radius: number, count: number): void {
    this.burst('glow', p[0]!, p[1]!, p[2]!, {
      count,
      color: '#bfeaff',
      color2: '#ffc8f2',
      speed: 0.5,
      rise: 0.7,
      gravity: -0.35,
      life: 1.5,
      size: [0.07, 0.13],
      alpha: 0.55,
      spread: radius,
      drag: 0.8,
    });
  }

  /** Hot food and ovens. */
  steam(x: number, y: number, z: number, spread: number): void {
    this.burst('smoke', x, y, z, {
      count: 1,
      color: '#e8ecf5',
      speed: 0.12,
      rise: 0.55,
      gravity: -0.15,
      life: 2.4,
      size: [0.22, 0.85],
      alpha: 0.16,
      spread,
    });
  }

  embers(x: number, y: number, z: number, spread: number): void {
    this.burst('glow', x, y, z, {
      count: 1,
      color: '#ff7a2a',
      color2: '#ffd060',
      speed: 0.25,
      rise: 0.9,
      gravity: -0.2,
      life: 1.3,
      size: [0.035, 0.01],
      spread,
    });
  }

  /** Solar gear soaking up light. */
  solar(x: number, y: number, z: number): void {
    this.burst('glow', x, y, z, {
      count: 1,
      color: '#ffe066',
      color2: '#fff8d8',
      speed: 0.12,
      rise: 0.35,
      gravity: -0.1,
      life: 1.4,
      size: [0.05, 0.015],
      alpha: 0.8,
      spread: 0.42,
    });
  }

  /** Dust floating in the moonlight under the skylight. */
  mote(x: number, y: number, z: number): void {
    this.burst('glow', x, y, z, {
      count: 1,
      color: '#aebcff',
      color2: '#ffffff',
      speed: 0.09,
      gravity: 0.006,
      life: 7,
      size: [0.02, 0.02],
      alpha: 0.5,
    });
  }

  update(dt: number, camera: Camera, scene: Scene, renderer: WebGLRenderer): void {
    this.glow.update(dt, camera, scene, renderer);
    this.smoke.update(dt, camera, scene, renderer);
  }

  /** How many are alive (F3 and tests). */
  get count(): number {
    return this.glow.alive + this.smoke.alive;
  }

  clear(): void {
    this.glow.clear();
    this.smoke.clear();
  }
}

/** One draw call: fixed arrays on the CPU, a tiny shader that draws round soft dots. */
class Pool {
  readonly points: Points<BufferGeometry, ShaderMaterial>;
  alive = 0;
  private next = 0;
  private readonly position = new Float32Array(CAPACITY * 3);
  private readonly color = new Float32Array(CAPACITY * 3);
  /** What the shader gets: diameter in metres, opacity. */
  private readonly look = new Float32Array(CAPACITY * 2);
  private readonly velocity = new Float32Array(CAPACITY * 3);
  /** age, life, gravity, drag */
  private readonly time = new Float32Array(CAPACITY * 4);
  /** size start, size end, alpha */
  private readonly shape = new Float32Array(CAPACITY * 3);
  private readonly mixed = new Color();
  private readonly other = new Color();

  constructor(glow: boolean) {
    const geometry = new BufferGeometry();
    const add = (name: string, array: Float32Array, size: number) =>
      geometry.setAttribute(name, new BufferAttribute(array, size).setUsage(DynamicDrawUsage));
    add('position', this.position, 3);
    add('color', this.color, 3);
    add('look', this.look, 2);
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: glow ? AdditiveBlending : NormalBlending,
      toneMapped: false,
      uniforms: {
        pixels: { value: 500 },
        fogNear: { value: 20 },
        fogFar: { value: 100 },
      },
      vertexShader: `
        attribute vec3 color;
        attribute vec2 look;
        uniform float pixels;
        uniform float fogNear;
        uniform float fogFar;
        varying vec4 vColor;
        void main() {
          vec4 view = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * view;
          // The same perspective as everything else: twice as far, half as big.
          gl_PointSize = min(look.x * pixels / max(0.1, -view.z), 260.0);
          float fog = smoothstep(fogNear, fogFar, -view.z);
          // Right in front of your eyes a puff would cover the screen: fade it.
          float close = smoothstep(0.25, 1.2, -view.z);
          vColor = vec4(color, look.y * (1.0 - fog) * close);
        }`,
      fragmentShader: `
        varying vec4 vColor;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = vColor.a * smoothstep(1.0, ${glow ? '0.1' : '0.0'}, d);
          if (a < 0.004) discard;
          gl_FragColor = vec4(vColor.rgb, a);
          #include <colorspace_fragment>
        }`,
    });
    this.points = new Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.points.renderOrder = 6;
    // Life 0 = free.
    this.time.fill(0);
  }

  spawn(x: number, y: number, z: number, b: Burst): void {
    const i = this.next;
    this.next = (this.next + 1) % CAPACITY;
    const spread = b.spread ?? 0;
    const around = () => (Math.random() * 2 - 1) * spread;
    this.position[i * 3] = x + around();
    this.position[i * 3 + 1] = y + around() * 0.4;
    this.position[i * 3 + 2] = z + around();
    // A random direction, evenly spread over the sphere.
    const up = Math.random() * 2 - 1;
    const turn = Math.random() * Math.PI * 2;
    const flat = Math.sqrt(1 - up * up);
    const speed = b.speed * (0.4 + Math.random() * 0.6);
    this.velocity[i * 3] = Math.cos(turn) * flat * speed;
    this.velocity[i * 3 + 1] = up * speed + (b.rise ?? 0);
    this.velocity[i * 3 + 2] = Math.sin(turn) * flat * speed;
    this.time[i * 4] = 0;
    this.time[i * 4 + 1] = b.life * (0.6 + Math.random() * 0.4);
    this.time[i * 4 + 2] = b.gravity ?? 0;
    this.time[i * 4 + 3] = b.drag ?? 0;
    this.shape[i * 3] = b.size[0];
    this.shape[i * 3 + 1] = b.size[1];
    this.shape[i * 3 + 2] = b.alpha ?? 1;
    this.mixed.set(b.color);
    if (b.color2) this.mixed.lerp(this.other.set(b.color2), Math.random());
    this.mixed.toArray(this.color, i * 3);
  }

  update(dt: number, camera: Camera, scene: Scene, renderer: WebGLRenderer): void {
    let alive = 0;
    for (let i = 0; i < CAPACITY; i++) {
      const life = this.time[i * 4 + 1]!;
      if (life === 0) continue;
      const age = this.time[i * 4]! + dt;
      if (age >= life) {
        this.time[i * 4 + 1] = 0;
        this.look[i * 2 + 1] = 0; // invisible until it's used again
        this.look[i * 2] = 0;
        continue;
      }
      alive++;
      this.time[i * 4] = age;
      const slow = Math.max(0, 1 - this.time[i * 4 + 3]! * dt);
      const v = i * 3;
      this.velocity[v + 1]! -= this.time[i * 4 + 2]! * dt;
      for (let k = 0; k < 3; k++) {
        this.velocity[v + k]! *= slow;
        this.position[v + k]! += this.velocity[v + k]! * dt;
      }
      const t = age / life;
      this.look[i * 2] = this.shape[v]! + (this.shape[v + 1]! - this.shape[v]!) * t;
      // In quickly, out slowly.
      this.look[i * 2 + 1] = this.shape[v + 2]! * Math.min(1, t * 8) * (1 - t);
    }
    // One more upload after the last one died, so it disappears.
    if (alive > 0 || this.alive > 0) {
      for (const name of ['position', 'color', 'look'])
        this.points.geometry.getAttribute(name).needsUpdate = true;
    }
    this.alive = alive;
    this.points.visible = alive > 0;
    const u = this.points.material.uniforms;
    const height = renderer.domElement.height;
    const fov = (camera as PerspectiveCamera).fov ?? 75;
    u.pixels!.value = height / (2 * Math.tan((fov * Math.PI) / 360));
    if (scene.fog instanceof Fog) {
      u.fogNear!.value = scene.fog.near;
      u.fogFar!.value = scene.fog.far;
    }
  }

  clear(): void {
    this.time.fill(0);
    this.look.fill(0);
    this.alive = 0;
    this.points.visible = false;
  }
}
