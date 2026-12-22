import { placeOf, type ResultRow } from '@overclock/shared';
import {
  BoxGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  PointsMaterial,
  BufferAttribute,
  BufferGeometry,
  Scene,
  SRGBColorSpace,
  type WebGLRenderer,
} from 'three';
import { renderToCanvas } from './canvasStage';
import { CharacterModel } from './characterModel';

/** Winner in the middle, second on the left, third on the right, like at the Olympics. */
const POSITIONS = [0, -1.35, 1.35] as const;
/** Block heights and number colors per PLACE: two winners with the same score stand equally high. */
const STEPS = [
  { height: 0.95, color: '#ffc93c' },
  { height: 0.65, color: '#c9ced6' },
  { height: 0.4, color: '#d08a4e' },
] as const;

interface Winner {
  readonly model: CharacterModel;
  readonly x: number;
  readonly height: number;
  readonly place: number;
  /** Nobody cheers after a match without points. */
  readonly happy: boolean;
}
const CONFETTI = 160;

/**
 * Phase 8: the winners' podium on the results screen (spec 12: "winner podium
 * with the characters doing a pose"). The top three stand on it with the
 * characters they designed. The winner cheers and hops, second place waves now
 * and then, and third place just stands there breathing.
 */
export class PodiumView {
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(27, 1, 0.1, 30);
  private readonly stage = new Group();
  private readonly winners: Winner[] = [];
  private readonly owned: { dispose(): void }[] = [];
  private readonly confetti: Points;
  private time = 0;

  constructor(private readonly renderer: WebGLRenderer) {
    this.scene.background = new Color('#131a30');
    this.scene.add(new HemisphereLight('#dbe4ff', '#4a4270', 2));
    const key = new DirectionalLight('#ffffff', 1.8);
    key.position.set(1.5, 3, 4);
    const rim = new DirectionalLight('#ff6ad5', 1.6);
    rim.position.set(-3, 2, -3);
    this.scene.add(key, rim, this.stage);
    this.camera.position.set(0, 1.9, 7.4);
    this.camera.lookAt(0, 1.45, 0);

    const geometry = new BufferGeometry();
    const positions = new Float32Array(CONFETTI * 3);
    const colors = new Float32Array(CONFETTI * 3);
    const c = new Color();
    for (let i = 0; i < CONFETTI; i++) {
      positions.set(
        [(Math.random() - 0.5) * 6, Math.random() * 4.5, (Math.random() - 0.5) * 2 - 0.3],
        i * 3,
      );
      c.setHSL(Math.random(), 1, 0.6);
      colors.set([c.r, c.g, c.b], i * 3);
    }
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    geometry.setAttribute('color', new BufferAttribute(colors, 3));
    this.confetti = new Points(geometry, new PointsMaterial({ size: 0.055, vertexColors: true }));
    this.scene.add(this.confetti);
  }

  /** Puts the best three on the podium. */
  show(rows: readonly ResultRow[]): void {
    this.clear();
    // One winner alone would look lost on a stage for three.
    this.camera.fov = rows.length === 1 ? 20 : 27;
    this.confetti.visible = (rows[0]?.score ?? 0) > 0; // nothing to celebrate otherwise
    rows.slice(0, 3).forEach((row, i) => {
      const x = POSITIONS[i]!;
      const place = placeOf(rows, row.id);
      const { height, color } = STEPS[place - 1]!;
      const block = new Mesh(
        this.own(new BoxGeometry(1.25, height, 1)),
        this.own(new MeshLambertMaterial({ color: '#2a3354' })),
      );
      block.position.set(x, height / 2, 0);
      const top = new Mesh(
        this.own(new BoxGeometry(1.29, 0.05, 1.04)),
        this.own(new MeshBasicMaterial({ color: row.color })),
      );
      top.position.set(x, height, 0);
      const map = this.own(digit(String(place), color));
      const number = new Mesh(
        this.own(new PlaneGeometry(0.5, 0.5)),
        this.own(new MeshBasicMaterial({ map, transparent: true })),
      );
      number.position.set(x, height / 2, 0.51);
      number.scale.setScalar(Math.min(1, height / 0.55));
      const model = new CharacterModel(row.appearance);
      this.winners.push({ model, x, height, place, happy: row.score > 0 });
      this.stage.add(block, top, number, model.root);
    });
  }

  render(canvas: HTMLCanvasElement, dt: number): void {
    if (this.winners.length === 0 || canvas.clientWidth === 0) return;
    this.time += dt;
    this.winners.forEach(({ model, x, height, place, happy }, i) => {
      // The winner hops for joy; second place waves now and then.
      const first = happy && place === 1;
      const hop = first ? Math.max(0, Math.sin(this.time * 5 + i)) * 0.16 : 0;
      model.cheering = first || (happy && place === 2 && this.time % 5 > 3.4);
      model.grounded = hop < 0.02;
      const turn = Math.sin(this.time * 0.7 + i) * 0.18 - x * 0.12;
      model.update(x, height + 0.025 + hop, 0, Math.PI + turn, 0.05, false, 0, dt);
    });
    const position = this.confetti.geometry.getAttribute('position') as BufferAttribute;
    for (let i = 0; i < CONFETTI; i++) {
      let y = position.getY(i) - dt * (0.5 + (i % 7) * 0.09);
      if (y < 0) y = 4.4;
      position.setY(i, y);
      position.setX(i, position.getX(i) + Math.sin(this.time * 2 + i) * dt * 0.12);
    }
    position.needsUpdate = true;
    renderToCanvas(this.renderer, this.scene, this.camera, canvas);
  }

  /** Frees the characters when the results screen closes. */
  clear(): void {
    this.stage.clear();
    for (const { model } of this.winners) model.dispose();
    for (const thing of this.owned) thing.dispose();
    this.winners.length = 0;
    this.owned.length = 0;
  }

  private own<T extends { dispose(): void }>(thing: T): T {
    this.owned.push(thing);
    return thing;
  }
}

function digit(text: string, color: string): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = color;
  ctx.font = '900 110px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 64, 72);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}
