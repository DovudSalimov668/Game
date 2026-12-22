import type { WebGLRenderer } from 'three';

export interface DebugInfo {
  fps: number;
  frameMs: number;
  /** Phase 9: how long our own code takes per frame. Far below frameMs = the graphics card is the slow part. */
  scriptMs: number;
  particles: number;
  x: number;
  y: number;
  z: number;
  floor: number;
  speed: number;
  grounded: boolean;
  crouching: boolean;
  sprinting: boolean;
  stamina: number;
  yawDeg: number;
  pitchDeg: number;
  seed: string;
  solids: number;
  ramps: number;
  stores: number;
  ping: number | null;
  players: number;
  transport: string;
  camera: 'first person' | 'third person';
  /** Phase 2 netcode numbers (null in the lobby). */
  net: {
    snapshotsPerSecond: number;
    kilobytesPerSecond: number;
    pendingInputs: number;
    lastCorrectionCm: number;
    remotePlayers: number;
    serverTickMs: number;
    /** Phase 3: items lying in the mall, and how many draw calls they use. */
    worldItems: number;
    itemDrawCalls: number;
    backpackKg: number;
    /** Phase 6: robots near you. */
    robots: number;
  } | null;
}

/**
 * The F3 debug overlay (like Minecraft's). Developers live in this panel:
 * it tells you immediately whether a problem is the network, the GPU or the
 * game logic. Draw calls and triangles come from Three.js's own counters.
 */
export class DebugOverlay {
  private readonly panel: HTMLPreElement;
  private visible = false;
  private lastUpdate = 0;

  constructor(parent: HTMLElement) {
    this.panel = document.createElement('pre');
    this.panel.id = 'debug-overlay';
    this.panel.hidden = true;
    parent.appendChild(this.panel);

    window.addEventListener('keydown', (event) => {
      if (event.code !== 'F3') return;
      // Without preventDefault, Firefox opens "Find in page" on F3.
      event.preventDefault();
      this.visible = !this.visible;
      this.panel.hidden = !this.visible;
    });
  }

  /** Cheap to call every frame: only rewrites the text 4 times a second. */
  update(info: DebugInfo, renderer: WebGLRenderer, nowMs: number): void {
    if (!this.visible || nowMs - this.lastUpdate < 250) return;
    this.lastUpdate = nowMs;
    const r = renderer.info.render;
    const m = renderer.info.memory;
    const f = (n: number, digits = 2) => n.toFixed(digits).padStart(8);
    this.panel.textContent = [
      `OVERCLOCK MALL  debug (F3)`,
      ``,
      `FPS        ${f(info.fps, 0)}    frame ${info.frameMs.toFixed(1)} ms    script ${info.scriptMs.toFixed(1)} ms`,
      `draw calls ${f(r.calls, 0)}    triangles ${r.triangles.toLocaleString()}`,
      `geometries ${f(m.geometries, 0)}    textures ${m.textures}    particles ${info.particles}`,
      ``,
      `position   ${f(info.x)} ${f(info.y)} ${f(info.z)}`,
      `floor      ${f(info.floor, 0)}    speed ${info.speed.toFixed(2)} m/s`,
      `look       yaw ${info.yawDeg.toFixed(0)}°  pitch ${info.pitchDeg.toFixed(0)}°`,
      `state      ${info.grounded ? 'grounded' : 'airborne'}${info.crouching ? ' crouching' : ''}${info.sprinting ? ' sprinting' : ''}`,
      `stamina    ${f(info.stamina, 0)}`,
      ``,
      `mall seed  ${info.seed}`,
      `solids     ${f(info.solids, 0)}    ramps ${info.ramps}   stores ${info.stores}`,
      ``,
      `server     ${info.transport}   ping ${info.ping === null ? '-' : `${info.ping.toFixed(1)} ms`}   players ${info.players}`,
      ...(info.net
        ? [
            `snapshots  ${f(info.net.snapshotsPerSecond, 0)}/s   ${info.net.kilobytesPerSecond.toFixed(1)} KB/s in`,
            `prediction ${f(info.net.pendingInputs, 0)} unconfirmed inputs   last fix ${info.net.lastCorrectionCm.toFixed(1)} cm`,
            `others     ${f(info.net.remotePlayers, 0)} in view   server tick ${info.net.serverTickMs.toFixed(2)} ms`,
            `items      ${f(info.net.worldItems, 0)} in the mall   ${info.net.itemDrawCalls} draw calls   backpack ${info.net.backpackKg.toFixed(1)} kg`,
            `robots     ${f(info.net.robots, 0)} within 70 m`,
          ]
        : []),
      `camera     ${info.camera}`,
    ].join('\n');
  }
}
