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

/** Light strengths upstairs and in the basement (no moonlight down there). */
const LIGHT = { sky: 1.45, moon: 1, basementSky: 0.8, basementMoon: 0.12 } as const;

export interface SceneSetup {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  /** Moves the mall lights to match a (new) layout. */
  placeLights(layout: MallLayout): void;
  /** Fades between the lit mall and the dim basement, by the camera's height (Phase 8). */
  update(dt: number, cameraY: number): void;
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
  // Linear fog: clear up to 20 m, fully fogged at 105 m. It hides the far end
  // of the mall (so we can stop drawing beyond `camera.far`) and makes the
  // closed mall feel big and dark.
  const fogColor = nightSky.clone();
  scene.background = fogColor;
  scene.fog = new Fog(fogColor, 20, 105);

  const camera = new PerspectiveCamera(
    75,
    container.clientWidth / container.clientHeight,
    0.05,
    120,
  );
  // 'YXZ' = turn around Y (yaw) first, then tilt around X (pitch). That's the
  // order an FPS camera needs; the default 'XYZ' would roll the view sideways.
  camera.rotation.order = 'YXZ';

  const sky = new HemisphereLight('#b4c4ff', '#6a5a8a', LIGHT.sky);
  scene.add(sky);
  const moon = new DirectionalLight('#dfe6ff', LIGHT.moon);
  const fog = scene.fog;
  const basementFog = new Color('#0a0c14');
  /** 0 = upstairs, 1 = in the basement. */
  let depth = 0;
  scene.add(moon, moon.target);

  const resize = () => {
    // Again on every resize: the window may have moved to a sharper screen.
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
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
    update(dt, cameraY) {
      // Down the escalator the light fades, over the last two metres or so.
      const target = Math.max(0, Math.min(1, (0.3 - cameraY) / 2.5));
      depth += (target - depth) * Math.min(1, dt * 5);
      sky.intensity = LIGHT.sky + (LIGHT.basementSky - LIGHT.sky) * depth;
      moon.intensity = LIGHT.moon + (LIGHT.basementMoon - LIGHT.moon) * depth;
      fogColor.lerpColors(nightSky, basementFog, depth);
      if (fog instanceof Fog) {
        fog.color.copy(fogColor);
        fog.near = 20 - 8 * depth;
        fog.far = 105 - 40 * depth;
      }
    },
  };
}
