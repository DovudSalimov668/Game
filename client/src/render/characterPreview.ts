import type { Appearance } from '@overclock/shared';
import {
  CircleGeometry,
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PerspectiveCamera,
  RingGeometry,
  Scene,
  Vector2,
  type WebGLRenderer,
} from 'three';
import { CharacterModel } from './characterModel';

/** Moves you can try on in the customizer. */
export const PREVIEW_MOVES = ['stand', 'walk', 'run', 'jump', 'eat', 'fuse'] as const;
export type PreviewMove = (typeof PREVIEW_MOVES)[number];

const TURN_SPEED = 0.6;
/** After you drag the character, it waits this long before turning by itself again. */
const RESUME_AFTER_S = 2.5;
/** A small hop (about 0.3 m), so even the tallest hat stays in the picture. */
const JUMP_SPEED = 2.7;
const GRAVITY = 12;

/**
 * The rotating character in the lobby (spec 10.3), shown on normal 2D canvases.
 *
 * Why not simply a second WebGLRenderer? Every WebGL context costs memory and
 * would need its own copy of every shape and texture. Instead we draw the
 * character with the game's renderer into the bottom-left corner of the main
 * canvas, copy those pixels to the preview canvas with drawImage(), and then the
 * mall is drawn over the corner as usual. You never see the detour, because the
 * browser only shows a canvas once the whole frame's code has finished.
 */
export class CharacterPreview {
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(28, 1, 0.1, 20);
  private readonly ring: Mesh<RingGeometry, MeshBasicMaterial>;
  private readonly model: CharacterModel;
  private readonly size = new Vector2();
  private canvas: HTMLCanvasElement | null = null;
  private angle = 0.45;
  private sinceDrag = RESUME_AFTER_S;
  private dragging = false;
  private move: PreviewMove = 'stand';
  private jumpT = 0;

  constructor(
    private readonly renderer: WebGLRenderer,
    appearance: Appearance,
    color: string,
  ) {
    this.scene.background = new Color('#131a30');
    this.scene.add(new HemisphereLight('#dbe4ff', '#4a4270', 2));
    const key = new DirectionalLight('#ffffff', 1.9);
    key.position.set(1.5, 2.5, 3);
    // A pink light from behind draws a neon edge around the figure.
    const rim = new DirectionalLight('#ff6ad5', 1.6);
    rim.position.set(-2, 1.5, -2.5);
    this.scene.add(key, rim);

    const floor = new Mesh(
      new CircleGeometry(0.72, 40).rotateX(-Math.PI / 2),
      new MeshLambertMaterial({ color: '#232c4d' }),
    );
    this.ring = new Mesh(
      new RingGeometry(0.72, 0.76, 48).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ color }),
    );
    this.model = new CharacterModel(appearance);
    this.scene.add(floor, this.ring, this.model.root);

    this.camera.position.set(0, 1.35, 5);
  }

  setAppearance(appearance: Appearance): void {
    this.model.setAppearance(appearance);
  }

  /** The glowing ring shows your name color. */
  setColor(color: string): void {
    this.ring.material.color.set(color);
  }

  setMove(move: PreviewMove): void {
    this.move = move;
    this.jumpT = 0;
  }

  /**
   * Draw on this canvas from now on (the small one in the lobby or the big
   * one). `roomToJump` zooms out a little and looks higher, for the big one.
   */
  showOn(canvas: HTMLCanvasElement, roomToJump = false): void {
    this.canvas = canvas;
    this.camera.fov = roomToJump ? 31 : 28;
    this.camera.lookAt(0, roomToJump ? 1.1 : 0.93, 0);
  }

  /** Lets the player turn the character by dragging on `canvas`. */
  enableDrag(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('pointerdown', (event) => {
      this.dragging = true;
      // Keep getting move events when the pointer leaves the canvas mid-drag.
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', (event) => {
      if (this.dragging) this.angle += event.movementX * 0.012;
    });
    const stop = () => {
      this.dragging = false;
      this.sinceDrag = 0;
    };
    canvas.addEventListener('pointerup', stop);
    canvas.addEventListener('pointercancel', stop);
  }

  private animate(dt: number): void {
    this.sinceDrag += dt;
    if (!this.dragging && this.sinceDrag > RESUME_AFTER_S) this.angle += dt * TURN_SPEED;
    const { model, move } = this;
    model.using = move === 'eat';
    model.fusing = move === 'fuse';
    let y = 0;
    if (move === 'jump') {
      // One hop every 1.1 s: a throw straight up, height = v·t - ½·g·t².
      this.jumpT = (this.jumpT + dt) % 1.1;
      y = Math.max(0, JUMP_SPEED * this.jumpT - (GRAVITY * this.jumpT * this.jumpT) / 2);
    }
    model.grounded = y === 0;
    const speed = move === 'walk' ? 4.6 : move === 'run' ? 7.2 : 0;
    // Models face -Z and the camera looks from +Z, so half a turn shows the face.
    model.update(0, y, 0, Math.PI + this.angle, 0, false, speed, dt);
  }

  /** Call once per frame, BEFORE the main scene is drawn. Does nothing while not visible. */
  render(dt: number): void {
    const canvas = this.canvas;
    const { renderer } = this;
    if (!canvas || canvas.clientWidth === 0 || canvas.clientHeight === 0) return;
    this.animate(dt);

    // Never larger than the main canvas: that's where the pixels come from.
    renderer.getSize(this.size);
    const width = Math.min(canvas.clientWidth, this.size.x);
    const height = Math.min(canvas.clientHeight, this.size.y);
    const ratio = renderer.getPixelRatio();
    const pixelWidth = Math.floor(width * ratio);
    const pixelHeight = Math.floor(height * ratio);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();

    // The scissor limits drawing AND clearing to our corner.
    renderer.setViewport(0, 0, width, height);
    renderer.setScissor(0, 0, width, height);
    renderer.setScissorTest(true);
    renderer.render(this.scene, this.camera);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, this.size.x, this.size.y);

    // WebGL counts rows from the bottom, images from the top: our corner is at
    // the end of the source image.
    const source = renderer.domElement;
    canvas
      .getContext('2d')
      ?.drawImage(
        source,
        0,
        source.height - pixelHeight,
        pixelWidth,
        pixelHeight,
        0,
        0,
        pixelWidth,
        pixelHeight,
      );
  }
}
