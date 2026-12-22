import {
  Color,
  DirectionalLight,
  Fog,
  HemisphereLight,
  PerspectiveCamera,
  Scene,
  Matrix4,
  PCFShadowMap,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { MallLayout } from '@overclock/shared';
import type { GraphicsQuality } from '../settings';

/** Light strengths upstairs and in the basement (no moonlight down there). */
const LIGHT = { sky: 1.45, moon: 1, basementSky: 0.8, basementMoon: 0.12 } as const;

/** Moonlight comes from high up, slightly from the west and south. */
const MOONLIGHT = new Vector3(-0.35, 1, 0.55).normalize();
/** Real shadows (High): how far around you, map size in pixels, height of the light, metres. */
const SHADOW = { reach: 20, map: 2048, height: 30 } as const;

export interface SceneSetup {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  /** Moves the mall lights to match a (new) layout. */
  placeLights(layout: MallLayout): void;
  /**
   * Per frame: fades between the lit mall and the dim basement (Phase 8), and
   * keeps the shadow light over the camera (Phase 9).
   */
  update(dt: number, camera: { readonly x: number; readonly y: number; readonly z: number }): void;
  /** Phase 9: applies a graphics preset. Everything but `antialias` works at once. */
  setQuality(quality: GraphicsQuality): void;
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
 * Shadows re-render everything near you from the light's point of view, the
 * single most expensive thing we could add. So only the High preset has them,
 * only the moon casts them, and only within SHADOW.reach of the camera.
 */
export function createSceneSetup(container: HTMLElement, initial: GraphicsQuality): SceneSetup {
  let quality = initial;
  const renderer = new WebGLRenderer({
    // Smooth edges are a property of the WebGL context: they can't be switched later.
    antialias: initial.antialias,
    powerPreference: 'high-performance',
  });
  renderer.shadowMap.enabled = true; // costs nothing until a light casts a shadow
  renderer.shadowMap.type = PCFShadowMap;
  const setPixelRatio = () =>
    renderer.setPixelRatio(
      Math.min(window.devicePixelRatio, quality.maxPixelRatio) * quality.resolution,
    );
  setPixelRatio();
  renderer.setSize(container.clientWidth, container.clientHeight);
  container.appendChild(renderer.domElement);

  const scene = new Scene();
  const nightSky = new Color('#0e1124');
  // Linear fog: clear up to 20 m, fully fogged at 105 m. It hides the far end
  // of the mall (so we can stop drawing beyond `camera.far`) and makes the
  // closed mall feel big and dark.
  const fogColor = nightSky.clone();
  scene.background = fogColor;
  const fog = new Fog(fogColor, 20, 105);
  scene.fog = fog;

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
  const basementFog = new Color('#0a0c14');
  /** 0 = upstairs, 1 = in the basement. */
  let depth = 0;
  scene.add(moon, moon.target);
  moon.shadow.mapSize.set(SHADOW.map, SHADOW.map);
  moon.shadow.bias = -0.0006;
  moon.shadow.normalBias = 0.03;
  const box = moon.shadow.camera;
  box.left = box.bottom = -SHADOW.reach;
  box.right = box.top = SHADOW.reach;
  box.near = 1;
  box.far = SHADOW.height * 2;
  // The light's own axes: used to move the shadow map in whole pixels.
  const axes = new Matrix4().lookAt(MOONLIGHT, new Vector3(), new Vector3(0, 1, 0));
  const right = new Vector3();
  const up = new Vector3();
  const back = new Vector3();
  axes.extractBasis(right, up, back);
  const focus = new Vector3();

  const resize = () => {
    // Again on every resize: the window may have moved to a sharper screen.
    setPixelRatio();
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
      const { atrium } = layout;
      const cx = (atrium.minX + atrium.maxX) / 2;
      moon.target.position.set(cx, 0, 0);
      moon.position.copy(moon.target.position).add(MOONLIGHT);
    },
    setQuality(next) {
      quality = next;
      resize();
      moon.castShadow = quality.shadows === 'real';
      camera.far = quality.drawDistance + 15;
      camera.updateProjectionMatrix();
    },
    update(dt, eye) {
      const cameraY = eye.y;
      // Down the escalator the light fades, over the last two metres or so.
      const target = Math.max(0, Math.min(1, (0.3 - cameraY) / 2.5));
      depth += (target - depth) * Math.min(1, dt * 5);
      sky.intensity = LIGHT.sky + (LIGHT.basementSky - LIGHT.sky) * depth;
      moon.intensity = LIGHT.moon + (LIGHT.basementMoon - LIGHT.moon) * depth;
      fogColor.lerpColors(nightSky, basementFog, depth);
      fog.color.copy(fogColor);
      // Clear for the first fifth of the view, fully fogged at the end of it.
      fog.near = quality.drawDistance * (0.19 - 0.08 * depth);
      fog.far = quality.drawDistance * (1 - 0.38 * depth);
      if (moon.castShadow) {
        // The shadow map covers a square around you. Moving it by parts of a
        // pixel would make every shadow edge crawl while you walk, so it moves
        // in whole pixels of the map, measured along the light's own axes.
        const pixel = (SHADOW.reach * 2) / SHADOW.map;
        focus.set(eye.x, eye.y - 1.5, eye.z);
        const snap = (axis: Vector3) => {
          const along = focus.dot(axis);
          focus.addScaledVector(axis, Math.round(along / pixel) * pixel - along);
        };
        snap(right);
        snap(up);
        moon.target.position.copy(focus);
        moon.position.copy(focus).addScaledVector(MOONLIGHT, SHADOW.height);
      }
    },
  };
}
