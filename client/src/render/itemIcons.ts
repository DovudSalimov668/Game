import {
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import { allItemDefs } from '@overclock/shared';
import { ITEM_MATERIAL, itemGeometry } from './worldItems';

const ICON_SIZE = 96;

/**
 * Inventory icons, rendered from the same 3D models as the items in the
 * world, so an icon always matches what you saw on the shelf.
 *
 * How: render the model into an off-screen image (a render target) with the
 * game's own renderer, read the pixels back, and turn them into a PNG data
 * URL that an <img> can show. Done once per item type and cached. We reuse the
 * main renderer because every extra WebGL context costs memory, and browsers
 * only allow a handful of them.
 */
export class ItemIcons {
  private readonly cache = new Map<string, string>();
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(30, 1, 0.01, 10);
  private readonly target = new WebGLRenderTarget(ICON_SIZE, ICON_SIZE);
  private readonly mesh = new Mesh(undefined, ITEM_MATERIAL);
  private readonly pixels = new Uint8Array(ICON_SIZE * ICON_SIZE * 4);
  private readonly canvas = document.createElement('canvas');

  constructor(private readonly renderer: WebGLRenderer) {
    // Encode to sRGB like the screen, otherwise icons look too dark.
    this.target.texture.colorSpace = SRGBColorSpace;
    this.scene.add(new HemisphereLight('#ffffff', '#445066', 2.2));
    const sun = new DirectionalLight('#ffffff', 1.6);
    sun.position.set(1, 2, 1.5);
    this.scene.add(sun, this.mesh);
    this.canvas.width = this.canvas.height = ICON_SIZE;
  }

  /** Item types whose icon isn't drawn yet. */
  private readonly todo = [...allItemDefs()].map((def) => def.id);

  /**
   * Draws a couple of icons per frame while you wait in the lobby. Reading
   * pixels back from the GPU makes it wait ("GPU stall"), so doing all ~70 at
   * the first pickup in a fight would cause a hitch; in the lobby nobody notices.
   */
  warmUp(perFrame = 2): void {
    for (let i = 0; i < perFrame && this.todo.length > 0; i++) this.get(this.todo.pop()!);
  }

  /** PNG data URL of the item's icon. */
  get(defId: string): string {
    const cached = this.cache.get(defId);
    if (cached) return cached;
    const url = this.render(defId);
    this.cache.set(defId, url);
    return url;
  }

  private render(defId: string): string {
    const geometry = itemGeometry(defId);
    this.mesh.geometry = geometry;
    const sphere = geometry.boundingSphere!;
    // Frame the model: look at its middle from the front-right, slightly above.
    const distance = (sphere.radius / Math.sin((this.camera.fov * Math.PI) / 360)) * 1.05;
    const c = sphere.center;
    this.camera.position.set(c.x + distance * 0.55, c.y + distance * 0.55, c.z + distance * 0.63);
    this.camera.lookAt(c);

    const renderer = this.renderer;
    const previousTarget = renderer.getRenderTarget();
    const previousClear = renderer.getClearColor(new Color());
    const previousAlpha = renderer.getClearAlpha();
    renderer.setRenderTarget(this.target);
    renderer.setClearColor(0x000000, 0); // transparent background
    renderer.clear();
    renderer.render(this.scene, this.camera);
    renderer.readRenderTargetPixels(this.target, 0, 0, ICON_SIZE, ICON_SIZE, this.pixels);
    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(previousClear, previousAlpha);

    // WebGL's rows start at the bottom, images start at the top: flip.
    const ctx = this.canvas.getContext('2d')!;
    const image = ctx.createImageData(ICON_SIZE, ICON_SIZE);
    const row = ICON_SIZE * 4;
    for (let y = 0; y < ICON_SIZE; y++) {
      image.data.set(
        this.pixels.subarray((ICON_SIZE - 1 - y) * row, (ICON_SIZE - y) * row),
        y * row,
      );
    }
    ctx.putImageData(image, 0, 0);
    return this.canvas.toDataURL('image/png');
  }
}
