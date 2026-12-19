/**
 * Scene-wide lighting and atmosphere for the mall "after hours".
 *
 * Only two real lights for the whole mall:
 *   - a hemisphere light: soft fill, bluish from above and purple from below, so no surface
 *     is ever pitch black
 *   - one directional "moonlight": gives boxes a lit top and darker sides, which is what
 *     makes the low-poly shapes readable
 * No shadows: shadow maps would cost more than everything else combined on a laptop GPU.
 * The local light you see (ceiling panels, neon) is faked with unlit materials and glows.
 */
import * as THREE from 'three';

/** Dark blue-violet: the color distant things fade into. */
export const FOG_COLOR = 0x0e1124;
export const FOG_NEAR = 20;
export const FOG_FAR = 105;

export function setupLighting(scene: THREE.Scene): void {
  scene.background = new THREE.Color(FOG_COLOR);
  scene.fog = new THREE.Fog(FOG_COLOR, FOG_NEAR, FOG_FAR);

  const hemisphere = new THREE.HemisphereLight(0xb4c4ff, 0x6a5a8a, 1.45);
  scene.add(hemisphere);

  const moon = new THREE.DirectionalLight(0xdfe6ff, 1.0);
  moon.position.set(-0.35, 1, 0.55); // shines down from this direction toward the origin
  scene.add(moon);
}
