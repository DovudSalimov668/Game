import { CanvasTexture, SRGBColorSpace, Sprite, SpriteMaterial } from 'three';

const WIDTH = 512;
const HEIGHT = 168;

/**
 * Name tag above a player's head: name + health bar, and (Phase 7) what they're
 * busy with: "eating…" or "fusing…". Someone who is busy can't shoot back.
 *
 * Choice (spec 3: CSS2DRenderer or canvas Sprite): a canvas-texture **Sprite**.
 *  - A Sprite is drawn by WebGL inside the 3D scene, so the depth buffer hides
 *    it behind walls automatically. A CSS2D label is an HTML element on top of
 *    the canvas; walls can't cover it, so we'd need raycasts every frame.
 *  - `sizeAttenuation: false` keeps it the same size on screen at any
 *    distance, so far names stay readable; we shrink it only a little and fade
 *    it out past ~45 m.
 *  - The cost: the text is a texture, so we redraw the canvas when the name or
 *    health changes (rarely), not every frame.
 */
export class NameTag {
  readonly sprite: Sprite;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: CanvasTexture;
  private readonly material: SpriteMaterial;
  private drawn = '';

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = WIDTH;
    this.canvas.height = HEIGHT;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.material = new SpriteMaterial({
      map: this.texture,
      sizeAttenuation: false,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    this.sprite = new Sprite(this.material);
    this.sprite.center.set(0.5, 0);
    // Draw after the world (so transparency blends correctly), still depth-tested against walls.
    this.sprite.renderOrder = 10;
  }

  /** Redraws only if something changed. Name text is drawn with fillText: never parsed as HTML. */
  set(name: string, color: string, hp: number, maxHp: number, status = ''): void {
    const key = `${name}|${color}|${hp}|${maxHp}|${status}`;
    if (key === this.drawn) return;
    this.drawn = key;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, WIDTH, HEIGHT);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)'; // dark outline: readable on any background
    // The status is the TOP line, so name and bar don't jump when it appears.
    if (status) {
      ctx.font = 'italic 600 30px "Segoe UI", system-ui, sans-serif';
      ctx.strokeText(status, WIDTH / 2, 22);
      ctx.fillStyle = '#ffe08a';
      ctx.fillText(status, WIDTH / 2, 22);
    }
    ctx.font = '700 46px "Segoe UI", system-ui, sans-serif';
    ctx.strokeText(name, WIDTH / 2, 84);
    ctx.fillStyle = color;
    ctx.fillText(name, WIDTH / 2, 84);

    const barW = 220;
    const barX = (WIDTH - barW) / 2;
    const fraction = Math.max(0, Math.min(1, hp / maxHp));
    ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
    ctx.fillRect(barX - 3, 126, barW + 6, 20);
    ctx.fillStyle = fraction > 0.5 ? '#51cf66' : fraction > 0.25 ? '#ffd43b' : '#ff6b6b';
    ctx.fillRect(barX, 129, barW * fraction, 14);

    this.texture.needsUpdate = true;
  }

  /** Positions the tag and sets size/fade from the camera distance. */
  place(x: number, y: number, z: number, distance: number): void {
    this.sprite.position.set(x, y, z);
    const fade = 1 - Math.max(0, Math.min(1, (distance - 35) / 15));
    this.material.opacity = fade;
    this.sprite.visible = fade > 0.01;
    // With sizeAttenuation off, scale is a fraction of the screen, not metres.
    const scale = 0.75 * (1 - Math.min(distance / 100, 0.4));
    this.sprite.scale.set(scale, scale * (HEIGHT / WIDTH), 1);
  }

  dispose(): void {
    this.texture.dispose();
    this.material.dispose();
  }
}
