/**
 * The small, fixed set of materials the whole mall is drawn with.
 *
 * MeshLambertMaterial (simple diffuse lighting) instead of MeshStandardMaterial (physically
 * based): it's several times cheaper per pixel, and the flat "toy" look doesn't need
 * reflections. Colors come from vertex colors, so one material serves many objects.
 */
import { mulberry32 } from '@overclock/shared';
import * as THREE from 'three';
import {
  ceilingTexture,
  floorTileTexture,
  glowTexture,
  shutterTexture,
  wallTexture,
} from './textures';

export type MallMaterialKey =
  'floor' | 'ceiling' | 'wall' | 'plain' | 'shutter' | 'glass' | 'emissive' | 'glow';

/** Meters per texture repeat for each material's world-space UVs. */
export const UV_SCALES: Record<MallMaterialKey, number> = {
  floor: 2,
  ceiling: 2.4,
  wall: 4,
  plain: 1,
  shutter: 1.2,
  glass: 1,
  emissive: 1,
  glow: 1,
};

/**
 * Additive blending (used for glows) and fog don't mix: normal fog blends the color TOWARD
 * the fog color, and additive blending then ADDS that fog color, so distant glows would turn
 * into bright fog-colored rectangles. This patch fades additive materials to black (adds
 * nothing) with distance instead.
 */
export function fadeAdditiveWithFog(material: THREE.Material): void {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <fog_fragment>',
      `#ifdef USE_FOG
        #ifdef FOG_EXP2
          float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
        #else
          float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
        #endif
        gl_FragColor.rgb *= 1.0 - fogFactor;
      #endif`,
    );
  };
}

export interface MallMaterials {
  byKey: Record<MallMaterialKey, THREE.Material>;
  /** Shared radial glow texture (light pools, neon halos). */
  glowMap: THREE.Texture;
  /** Every texture created here, for dispose(). */
  textures: THREE.Texture[];
}

export function createMallMaterials(seed: number, anisotropy: number): MallMaterials {
  // Decoration randomness gets its own generator, so it never shifts the layout's sequence.
  const rng = mulberry32(seed ^ 0x5bd1e995);
  const floorMap = floorTileTexture(rng, anisotropy);
  const ceilingMap = ceilingTexture(rng, anisotropy);
  const wallMap = wallTexture(rng, anisotropy);
  const shutterMap = shutterTexture(anisotropy);
  const glowMap = glowTexture();

  const glow = new THREE.MeshBasicMaterial({
    map: glowMap,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    // Light pools lie just above the floor; this keeps them from flickering into it.
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  fadeAdditiveWithFog(glow);

  const byKey: Record<MallMaterialKey, THREE.Material> = {
    floor: new THREE.MeshLambertMaterial({ map: floorMap, vertexColors: true }),
    ceiling: new THREE.MeshLambertMaterial({ map: ceilingMap, vertexColors: true }),
    wall: new THREE.MeshLambertMaterial({ map: wallMap, vertexColors: true }),
    plain: new THREE.MeshLambertMaterial({ vertexColors: true }),
    shutter: new THREE.MeshLambertMaterial({ map: shutterMap, vertexColors: true }),
    glass: new THREE.MeshLambertMaterial({
      color: 0x9fd8ff,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    // Light panels, neon strips, screens: they ARE light, so lighting and tone mapping are off.
    emissive: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    glow,
  };

  return { byKey, glowMap, textures: [floorMap, ceilingMap, wallMap, shutterMap, glowMap] };
}
