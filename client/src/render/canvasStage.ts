import { Vector2, type PerspectiveCamera, type Scene, type WebGLRenderer } from 'three';

const size = new Vector2();

/**
 * Draws a small 3D scene (the lobby character, the podium) onto a normal 2D
 * canvas in the page.
 *
 * Why not simply a second WebGLRenderer? Every WebGL context costs memory and
 * would need its own copy of every shape and texture. Instead we draw with the
 * game's renderer into the bottom-left corner of the main canvas, copy those
 * pixels with drawImage(), and then the mall is drawn over the corner as usual.
 * You never see the detour, because the browser only shows a canvas once the
 * whole frame's code has finished. Call it BEFORE the main scene is drawn.
 */
export function renderToCanvas(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: PerspectiveCamera,
  canvas: HTMLCanvasElement,
): void {
  if (canvas.clientWidth === 0 || canvas.clientHeight === 0) return;
  // Never larger than the main canvas: that's where the pixels come from.
  renderer.getSize(size);
  let width = Math.min(canvas.clientWidth, size.x);
  let height = Math.min(canvas.clientHeight, size.y);
  const ratio = renderer.getPixelRatio();
  // The Low preset renders the mall with fewer pixels. This little scene is
  // cheap, so it stays sharp: draw it larger, as far as the main canvas allows.
  const wanted = Math.min(window.devicePixelRatio, 2) / ratio;
  const boost = Math.max(1, Math.min(wanted, size.x / width, size.y / height));
  width *= boost;
  height *= boost;
  const pixelWidth = Math.floor(width * ratio);
  const pixelHeight = Math.floor(height * ratio);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  camera.aspect = width / height;
  camera.updateProjectionMatrix();

  // The scissor limits drawing AND clearing to our corner.
  renderer.setViewport(0, 0, width, height);
  renderer.setScissor(0, 0, width, height);
  renderer.setScissorTest(true);
  renderer.render(scene, camera);
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, size.x, size.y);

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
