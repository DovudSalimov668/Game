/**
 * The client game: renderer, scene, mall, local player and the frame loop.
 *
 * Frame loop (once per screen refresh, via requestAnimationFrame):
 *   1. read input (mouse look, held keys)
 *   2. step the player's movement with the SHARED physics (variable dt, internally substepped)
 *   3. place the camera, cull far floors, animate flickering lights
 *   4. render, then update the HUD and (4×/s) the F3 overlay
 *
 * In Phase 2 step 2 becomes "predict locally, reconcile with the server"; the rest stays.
 */
import {
  CollisionWorld,
  GAME_TITLE,
  NO_INPUT,
  floorAtHeight,
  generateMall,
  getZone,
  storeAt,
  type MallLayout,
  type SpawnPoint,
} from '@overclock/shared';
import * as THREE from 'three';
import { Input } from '../player/input';
import { moveInputFromKeys } from '../player/inputMapping';
import { BASE_FOV, PlayerController } from '../player/PlayerController';
import { setupLighting } from '../render/lighting';
import { MallView } from '../render/mall/MallView';
import type { DebugOverlay } from '../ui/debugOverlay';
import type { Hud } from '../ui/hud';

/** Falling below this height means something went wrong: put the player back. */
const RESPAWN_BELOW_Y = -30;
const DEBUG_REFRESH_SECONDS = 0.25;

export interface GameUi {
  hud: Hud;
  debug: DebugOverlay;
  onLockChange(locked: boolean): void;
  onLockError(): void;
}

/** Network facts shown in the F3 overlay; main.ts keeps them up to date. */
export interface NetInfo {
  status: string;
  transport: string | null;
  pingMs: number | null;
  online: number;
}

export class Game {
  readonly layout: MallLayout;
  readonly net: NetInfo = { status: 'connecting', transport: null, pingMs: null, online: 0 };

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.05, 170);
  private readonly timer = new THREE.Timer();
  private readonly world: CollisionWorld;
  private readonly mall: MallView;
  private readonly player: PlayerController;
  private readonly input: Input;
  private readonly spawn: SpawnPoint;
  private readonly gpuName: string;

  // FPS statistics for the debug overlay.
  private frames = 0;
  private frameTimeSum = 0;
  private worstFrame = 0;
  private debugTimer = 0;
  private fps = 0;
  private avgFrameMs = 0;
  private worstFrameMs = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly seedLabel: string,
    seed: number,
    private readonly ui: GameUi,
  ) {
    // Throws when WebGL is unavailable; main.ts catches it and explains what to do.
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    // Above 1.5× pixel density the GPU draws over twice the pixels for little visible gain;
    // laptops with integrated graphics can't afford that.
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.gpuName = readGpuName(this.renderer);

    setupLighting(this.scene);

    // The same seed gives the same mall on every device: no level data is ever sent.
    this.layout = generateMall(seed);
    this.world = new CollisionWorld(this.layout.colliders, this.layout.ramps);
    const anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.mall = new MallView(this.layout, anisotropy);
    this.scene.add(this.mall.root);

    const spawn = this.layout.spawnPoints[0];
    if (!spawn) throw new Error('The mall has no spawn points');
    this.spawn = spawn;
    this.player = new PlayerController(this.world, spawn);

    this.input = new Input(canvas, {
      onLockChange: (locked) => {
        ui.hud.setVisible(locked);
        ui.onLockChange(locked);
      },
      onLockError: () => ui.onLockError(),
      onKeyPress: (code) => {
        if (code === 'F3') ui.debug.toggle();
      },
    });

    this.timer.connect(document);
    this.resize();
    window.addEventListener('resize', () => this.resize());
    // Compile every shader now, behind the start screen, instead of stuttering the first
    // time each material comes into view.
    this.renderer.compile(this.scene, this.camera);
  }

  start(): void {
    this.renderer.setAnimationLoop((timestamp) => this.frame(timestamp));
  }

  /** Called from the "Click to play" button. */
  requestPointerLock(): void {
    this.input.requestLock();
  }

  /**
   * Development helper (only reachable from the dev-mode console hook in main.ts): moves the
   * player, e.g. `overclock.teleport(40, 6, -5)`. Harmless in Phase 2 too, since the server
   * will own the real position.
   */
  teleport(x: number, y: number, z: number, yaw = this.player.yaw, pitch = 0): void {
    this.player.respawn({ x, y, z, yaw });
    this.player.pitch = pitch;
  }

  private frame(timestamp: number): void {
    this.timer.update(timestamp);
    const rawDt = this.timer.getDelta();
    // Rendering and smoothing use at most 0.1 s per frame; physics clamps separately.
    const dt = Math.min(rawDt, 0.1);

    if (this.input.isLocked) {
      const { dx, dy } = this.input.consumeMouseDelta();
      this.player.look(dx, dy);
    }
    const move = this.input.isLocked
      ? moveInputFromKeys(this.input.pressed, this.player.yaw)
      : { ...NO_INPUT, yaw: this.player.yaw };
    this.player.step(move, rawDt);
    if (this.player.state.y < RESPAWN_BELOW_Y) this.player.respawn(this.spawn);

    this.player.updateCamera(this.camera, dt);
    const s = this.player.state;
    const floor = floorAtHeight(s.y);
    this.mall.setPlayerFloor(floor);
    this.mall.update(this.timer.getElapsed());

    this.renderer.render(this.scene, this.camera);

    this.ui.hud.setStamina(s.stamina, s.exhausted);
    this.ui.hud.setLocation(this.locationText(floor));
    this.updateStats(rawDt);
  }

  private locationText(floor: number): string {
    const s = this.player.state;
    const store = storeAt(this.layout, s.x, s.y, s.z);
    const place = store
      ? store.name
      : Math.abs(s.x) <= this.layout.atrium.maxX
        ? 'Atrium'
        : 'Corridor';
    return `Floor ${floor} · ${place}`;
  }

  private updateStats(dt: number): void {
    this.frames++;
    this.frameTimeSum += dt;
    this.worstFrame = Math.max(this.worstFrame, dt);
    this.debugTimer += dt;
    if (this.debugTimer < DEBUG_REFRESH_SECONDS) return;

    this.fps = this.frames / this.frameTimeSum;
    this.avgFrameMs = (this.frameTimeSum / this.frames) * 1000;
    this.worstFrameMs = this.worstFrame * 1000;
    this.frames = 0;
    this.frameTimeSum = 0;
    this.worstFrame = 0;
    this.debugTimer = 0;
    if (this.ui.debug.isVisible) this.ui.debug.setLines(this.debugLines());
  }

  private debugLines(): string[] {
    const s = this.player.state;
    const info = this.renderer.info;
    const floor = floorAtHeight(s.y);
    const store = storeAt(this.layout, s.x, s.y, s.z);
    const where = store ? `${store.name} (${getZone(store.zone).label})` : this.locationText(floor);
    const deg = (rad: number) => `${Math.round((rad * 180) / Math.PI)}°`;
    const f2 = (n: number) => n.toFixed(2).padStart(7);
    const yesNo = (b: boolean) => (b ? 'yes' : 'no ');
    const net = this.net;
    return [
      `${GAME_TITLE} · Phase 1 · F3 debug`,
      `FPS ${this.fps.toFixed(0).padStart(4)}   frame ${this.avgFrameMs.toFixed(1)} ms   worst ${this.worstFrameMs.toFixed(1)} ms`,
      `Draw calls ${info.render.calls}   triangles ${(info.render.triangles / 1000).toFixed(0)}k`,
      `Geometries ${info.memory.geometries}   textures ${info.memory.textures}   shaders ${info.programs?.length ?? 0}`,
      `Position ${f2(s.x)} ${f2(s.y)} ${f2(s.z)}   floor ${floor}`,
      `Velocity ${f2(s.vx)} ${f2(s.vy)} ${f2(s.vz)}   speed ${Math.hypot(s.vx, s.vz).toFixed(2)} m/s`,
      `Ground ${yesNo(s.onGround)}  crouch ${yesNo(s.crouching)}  stamina ${s.stamina.toFixed(0).padStart(3)}${s.exhausted ? ' (exhausted)' : ''}`,
      `Yaw ${deg(this.player.yaw)}   pitch ${deg(this.player.pitch)}   fov ${this.camera.fov.toFixed(0)}`,
      `Where ${where}`,
      `Seed "${this.seedLabel}" (#${this.layout.seed})   ${this.layout.stores.length} stores   ${this.layout.colliders.length} colliders   built in ${this.mall.buildMs.toFixed(0)} ms`,
      `Net ${net.status}${net.transport ? ` (${net.transport})` : ''}   ping ${net.pingMs === null ? '–' : `${net.pingMs.toFixed(0)} ms`}   online ${net.online}`,
      `GPU ${this.gpuName}`,
      `Screen ${this.canvas.clientWidth}×${this.canvas.clientHeight} @ ${this.renderer.getPixelRatio().toFixed(2)}x`,
    ];
  }

  private resize(): void {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }
}

/** The graphics card name, useful when a friend's laptop runs slowly. */
function readGpuName(renderer: THREE.WebGLRenderer): string {
  const gl = renderer.getContext();
  let name: unknown = gl.getParameter(gl.RENDERER);
  // Chromium reports a generic "WebKit WebGL" here; its debug extension has the real name.
  // (Firefox already returns the real name and warns if the extension is used.)
  if (name === 'WebKit WebGL') {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) name = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
  }
  return typeof name === 'string' ? name.slice(0, 80) : 'unknown';
}
