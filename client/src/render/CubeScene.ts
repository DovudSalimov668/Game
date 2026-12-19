/**
 * The Phase 0 3D scene: a glowing "loot cube" on a pedestal in a dark, neon-gridded room.
 *
 * It exists to prove the rendering pipeline (Three.js + Vite + TypeScript) works on every
 * laptop, and it previews two things from the spec: rarity colors and the loot light beam
 * (Section 6.5). The cube shows whatever rarity the SERVER rolled; this class only draws.
 */
import { getRarity, type RarityTier } from '@overclock/shared';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export interface CubeSceneCallbacks {
  /** The player clicked the cube. */
  onCubeClick: () => void;
  /** Frames per second, reported twice a second. */
  onFps: (fps: number) => void;
}

const BACKGROUND = 0x070a12;
/** High enough that the tilted, rotating cube and its cage never sink into the pedestal. */
const CUBE_BASE_HEIGHT = 2.05;

export class CubeScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(55, 1, 0.1, 100);
  /** Frame timing. Timer (Clock's replacement) also pauses cleanly while the tab is hidden. */
  private readonly timer = new THREE.Timer();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();

  private readonly cube: THREE.Mesh<RoundedBoxGeometry, THREE.MeshStandardMaterial>;
  private readonly cage: THREE.LineSegments<THREE.EdgesGeometry, THREE.LineBasicMaterial>;
  private readonly beam: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  private readonly ring: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
  private readonly glow: THREE.PointLight;

  /** Color the cube is fading toward (the latest server roll). */
  private readonly targetColor = new THREE.Color();
  private tier: RarityTier = 1;
  /** Seconds since the last roll, which drives the "pop" animation. */
  private popAge = Number.POSITIVE_INFINITY;
  private pointerOverCube = false;

  private fpsFrames = 0;
  private fpsElapsed = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly callbacks: CubeSceneCallbacks,
  ) {
    // Throws if WebGL is unavailable; main.ts catches that and explains it to the player.
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    // Rendering at more than 2× pixel density costs a lot of GPU time for little visible gain.
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;

    this.scene.background = new THREE.Color(BACKGROUND);
    // Fog fades distant things into the background color. In the mall it will hide the draw
    // distance; here it makes the grid fade out softly.
    this.scene.fog = new THREE.Fog(BACKGROUND, 8, 26);

    this.camera.position.set(0, 2.9, 6.6);
    this.camera.lookAt(0, 1.5, 0);

    this.addLights();
    this.addRoom();

    const startColor = new THREE.Color(getRarity(1).color);
    this.targetColor.copy(startColor);

    this.cube = new THREE.Mesh(
      // A rounded box reads as a "toy" rather than a raw primitive.
      new RoundedBoxGeometry(1.3, 1.3, 1.3, 4, 0.16),
      new THREE.MeshStandardMaterial({
        color: startColor,
        emissive: startColor,
        emissiveIntensity: 0.25,
        roughness: 0.35,
        metalness: 0.25,
      }),
    );
    this.cube.position.y = CUBE_BASE_HEIGHT;
    this.scene.add(this.cube);

    // A thin wireframe "hologram cage" around the cube.
    this.cage = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1.6, 1.6, 1.6)),
      new THREE.LineBasicMaterial({ color: startColor, transparent: true, opacity: 0.55 }),
    );
    this.cube.add(this.cage);

    // Rarity light beam (the same idea as the loot beams from Section 6.5).
    this.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.35, 0.55, 9, 24, 1, true),
      new THREE.MeshBasicMaterial({
        color: startColor,
        transparent: true,
        opacity: 0.12,
        // Additive blending adds light instead of covering what's behind it: a cheap glow.
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    // Starts just above the pedestal so its open bottom doesn't show as a ring on the floor.
    this.beam.position.y = 5.1;
    this.scene.add(this.beam);

    this.ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.45, 0.05, 12, 64),
      new THREE.MeshBasicMaterial({ color: startColor }),
    );
    this.ring.rotation.x = Math.PI / 2;
    this.ring.position.y = 0.42;
    this.scene.add(this.ring);

    this.glow = new THREE.PointLight(startColor, 6, 6, 1.5);
    this.glow.position.set(0, 1.1, 0);
    this.scene.add(this.glow);

    this.resize();
    window.addEventListener('resize', () => this.resize());
    canvas.addEventListener('pointermove', (event) => this.updatePointer(event));
    canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      this.updatePointer(event);
      if (this.pointerOverCube) this.callbacks.onCubeClick();
    });

    // Page Visibility API: no giant time jump after switching back to this tab.
    this.timer.connect(document);
    // setAnimationLoop is requestAnimationFrame managed by Three.js: it runs once per
    // display refresh and pauses automatically when the tab is hidden.
    this.renderer.setAnimationLoop((timestamp) => this.frame(timestamp));
  }

  /** Shows a new server roll: fade to the tier's color and play the pop animation. */
  showTier(tier: RarityTier, animate: boolean): void {
    this.tier = tier;
    this.targetColor.set(getRarity(tier).color);
    if (animate) {
      this.popAge = 0;
    } else {
      this.applyColor(1);
    }
  }

  private addLights(): void {
    // Hemisphere light: cheap ambient with a cool sky and warm floor, no shadows.
    this.scene.add(new THREE.HemisphereLight(0x9ec9ff, 0x2a1840, 1.1));
    const key = new THREE.DirectionalLight(0xffffff, 1.8);
    key.position.set(4, 7, 5);
    this.scene.add(key);
  }

  private addRoom(): void {
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(30, 48),
      new THREE.MeshStandardMaterial({ color: 0x0d1220, roughness: 0.9 }),
    );
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor);

    const grid = new THREE.GridHelper(60, 60, 0x1f6fff, 0x16203a);
    grid.position.y = 0.002; // just above the floor so the two don't flicker (z-fighting)
    this.scene.add(grid);

    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(1.35, 1.6, 0.4, 40),
      new THREE.MeshStandardMaterial({ color: 0x1a2133, roughness: 0.5, metalness: 0.4 }),
    );
    pedestal.position.y = 0.2;
    this.scene.add(pedestal);
  }

  private resize(): void {
    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;
    // `false`: CSS controls the canvas's on-screen size; we only set the drawing buffer.
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private updatePointer(event: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    // Normalized device coordinates: -1..1 on both axes, with +Y pointing up.
    this.pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.camera);
    this.pointerOverCube = this.raycaster.intersectObject(this.cube, false).length > 0;
    this.canvas.style.cursor = this.pointerOverCube ? 'pointer' : 'default';
  }

  /** Moves every tier-colored part toward the target color by `amount` (0..1). */
  private applyColor(amount: number): void {
    const material = this.cube.material;
    material.color.lerp(this.targetColor, amount);
    material.emissive.copy(material.color);
    this.cage.material.color.copy(material.color);
    this.beam.material.color.copy(material.color);
    this.ring.material.color.copy(material.color);
    this.glow.color.copy(material.color);
  }

  private frame(timestamp: number): void {
    this.timer.update(timestamp);
    // Clamp dt so a hiccup (a slow frame, a GC pause) doesn't make animations jump.
    const dt = Math.min(this.timer.getDelta(), 0.1);
    const t = this.timer.getElapsed();
    const isQuantum = this.tier === 5;

    // Frame-rate independent smoothing: the same speed at 30 FPS and at 144 FPS.
    this.applyColor(1 - Math.exp(-8 * dt));

    const spin = isQuantum ? 1.6 : 0.7;
    this.cube.rotation.y += spin * dt;
    this.cube.rotation.x = Math.sin(t * 0.7) * 0.25;
    this.cube.position.y = CUBE_BASE_HEIGHT + Math.sin(t * 1.6) * 0.08;

    // Pop: a damped spring that bounces the scale when a new roll arrives.
    this.popAge += dt;
    const pop = Math.exp(-6 * this.popAge) * Math.cos(18 * this.popAge) * 0.35;
    this.cube.scale.setScalar(1 + (Number.isFinite(pop) ? pop : 0));

    // Higher tiers glow brighter; Quantum pulses (the "animated glow" from Section 7.1).
    const tierGlow = 0.15 + this.tier * 0.06;
    const pulse = isQuantum ? 0.25 + Math.sin(t * 6) * 0.2 : 0;
    this.cube.material.emissiveIntensity = tierGlow + pulse;
    this.beam.material.opacity = 0.05 + this.tier * 0.035 + pulse * 0.3;
    this.glow.intensity = 3 + this.tier * 1.5 + pulse * 8;
    this.ring.rotation.z += dt * 0.5;

    this.renderer.render(this.scene, this.camera);
    this.countFps(dt);
  }

  private countFps(dt: number): void {
    this.fpsFrames++;
    this.fpsElapsed += dt;
    if (this.fpsElapsed >= 0.5) {
      this.callbacks.onFps(Math.round(this.fpsFrames / this.fpsElapsed));
      this.fpsFrames = 0;
      this.fpsElapsed = 0;
    }
  }
}
