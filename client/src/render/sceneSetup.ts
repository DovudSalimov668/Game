import {
  Color,
  DirectionalLight,
  Fog,
  HemisphereLight,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from 'three';
import type { MallLayout } from '@overclock/shared';

export interface SceneSetup {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  /** Moves the mall lights to match a (new) layout. */
  placeLights(layout: MallLayout): void;
  /** Per-frame effects such as flickering lights. */
  update(timeSeconds: number): void;
}

/**
 * Renderer, camera, fog and lights.
 *
 * Lighting budget: every real-time light adds work for every pixel of every
 * lit material, so we keep only TWO, and neither is a point light:
 *  - HemisphereLight: cool light from above, purple bounce from below. The
 *    cheapest way to make shapes readable.
 *  - DirectionalLight: moonlight falling through the atrium skylight.
 * Everything that LOOKS like a lamp (ceiling panels, neon, the pools of light
 * on the floor, the flickering tubes) is fake: self-lit materials and additive
 * glow decals built in mallBuilder.ts. They cost almost nothing, which is why
 * the "after hours" look (Phase 3.1) is no slower than the old one.
 * No shadows: shadows re-render the scene from the light's point of view, the
 * single most expensive thing we could add. They come back as an option in
 * the Phase 9 graphics presets.
 */
export function createSceneSetup(container: HTMLElement): SceneSetup {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  container.appendChild(renderer.domElement);

  const scene = new Scene();
  const nightSky = new Color('#0e1124');
  scene.background = nightSky;
  // Linear fog: clear up to 20 m, fully fogged at 105 m. It hides the far end
  // of the mall (so we can stop drawing beyond `camera.far`) and makes the
  // closed mall feel big and dark.
  scene.fog = new Fog(nightSky, 20, 105);

  const camera = new PerspectiveCamera(
    75,
    container.clientWidth / container.clientHeight,
    0.05,
    120,
  );
  // 'YXZ' = turn around Y (yaw) first, then tilt around X (pitch). That's the
  // order an FPS camera needs; the default 'XYZ' would roll the view sideways.
  camera.rotation.order = 'YXZ';

  scene.add(new HemisphereLight('#b4c4ff', '#6a5a8a', 1.45));
  const moon = new DirectionalLight('#dfe6ff', 1.0);
  scene.add(moon, moon.target);

  const resize = () => {
    camera.aspect = container.clientWidth / container.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(container.clientWidth, container.clientHeight);
  };
  window.addEventListener('resize', resize);

  return {
    renderer,
    scene,
    camera,
    placeLights(layout) {
      // Moonlight comes from high up, slightly from the west and south.
      const { atrium } = layout;
      const cx = (atrium.minX + atrium.maxX) / 2;
      moon.position.set(cx - 0.35, 1, 0.55);
      moon.target.position.set(cx, 0, 0);
    },
    update() {
      // The flickering lights live in the mall view now (MallView.update).
    },
  };
}
