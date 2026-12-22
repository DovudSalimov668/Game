import {
  AdditiveBlending,
  BackSide,
  DoubleSide,
  MeshBasicMaterial,
  MeshLambertMaterial,
  type Material,
  type Texture,
} from 'three';
import type { MaterialId } from '@overclock/shared';
import {
  createCeilingTexture,
  createFloorTexture,
  createGlowTexture,
  createStepTexture,
  createWallTexture,
} from './textures';

/**
 * Additive glows (light pools) ADD their color to what's behind them. Normal
 * fog would add the fog color too, so far-away glows would turn into bright
 * fog-colored patches. This patch makes a glow fade to nothing in the fog
 * instead: it multiplies the glow by (1 - fog amount).
 */
export function fadeAdditiveWithFog(material: Material): void {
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
  // Different shader source than a plain MeshBasicMaterial: give it its own cache key.
  material.customProgramCacheKey = () => 'fade-additive-fog';
}

/**
 * One material per surface type, shared by the whole mall.
 *
 * MeshLambertMaterial: lighting computed per vertex-ish and very cheap. It
 * suits the flat "toy" look and runs well on integrated graphics. We'd use the
 * heavier MeshStandardMaterial (physically based) only where shine matters.
 *
 * MeshBasicMaterial: ignores lights entirely, so it looks self-lit. Perfect for
 * neon signs and light panels.
 *
 * `vertexColors: true` lets each box carry its own tint (store zone colors)
 * while still sharing one material, which keeps draw calls low.
 */
export interface MallMaterials {
  /** [top faces, other faces] for each material id. */
  byId: Record<MaterialId, [Material, Material]>;
  sign: MeshBasicMaterial;
  steps: Texture;
  escalatorBody: MeshLambertMaterial;
  escalatorGlass: MeshLambertMaterial;
  handrail: MeshLambertMaterial;
  skylight: MeshBasicMaterial;
  /** Soft light pools on the floor (additive, uses vertex colors). */
  glow: MeshBasicMaterial;
  /** Same glow for instanced (flickering) pools, colored per instance. */
  glowInstanced: MeshBasicMaterial;
  /** Zone-colored floor inside stores, drawn just above the slab. */
  storeFloor: MeshLambertMaterial;
  /** Stock on the shelves (instanced boxes, colored per instance). */
  products: MeshLambertMaterial;
  /** Flickering ceiling panels (instanced, colored per instance). */
  panelInstanced: MeshBasicMaterial;
  /** Round things with their colors in the vertices: ovens, pots, teapots (Phase 8). */
  shapes: MeshLambertMaterial;
}

export function createMallMaterials(signTexture: Texture, skyTexture: Texture): MallMaterials {
  const floorTexture = createFloorTexture();
  const wallTexture = createWallTexture();
  const ceilingTexture = createCeilingTexture();
  const glowTexture = createGlowTexture();

  const lambert = (
    color: string,
    extra: ConstructorParameters<typeof MeshLambertMaterial>[0] = {},
  ) => new MeshLambertMaterial({ color, vertexColors: true, ...extra });

  const floorTop = lambert('#ffffff', { map: floorTexture });
  // Underside of every slab = the ceiling of the floor below: acoustic tiles.
  const ceiling = lambert('#ffffff', { map: ceilingTexture });
  const concrete = lambert('#8f98a8', { map: wallTexture });
  const paint = lambert('#ffffff', { map: wallTexture });
  const glass = new MeshLambertMaterial({
    color: '#9fd8ff',
    transparent: true,
    opacity: 0.16,
    // Transparent things are drawn after opaque ones and must not hide what's
    // behind them in the depth buffer, otherwise glass "erases" the shelves.
    depthWrite: false,
    side: DoubleSide,
  });
  const metal = lambert('#a5afbf');
  const dark = lambert('#ffffff');
  const wood = lambert('#ffffff', { map: wallTexture });
  const plant = lambert('#ffffff');
  const shelf = lambert('#ffffff');
  const water = new MeshBasicMaterial({ color: '#46b8ff', transparent: true, opacity: 0.75 });
  // toneMapped: false keeps lamps and neon at full brightness.
  const light = new MeshBasicMaterial({ color: '#ffffff', vertexColors: true, toneMapped: false });

  // Decals that lie on the floor would flicker against it ("z-fighting": two
  // surfaces at the same depth, the GPU can't decide which is in front).
  // polygonOffset nudges them toward the camera in the depth test.
  const glowSettings = {
    map: glowTexture,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  } as const;
  const glow = new MeshBasicMaterial({ ...glowSettings, vertexColors: true });
  const glowInstanced = new MeshBasicMaterial({ ...glowSettings });
  fadeAdditiveWithFog(glow);
  fadeAdditiveWithFog(glowInstanced);
  const storeFloor = lambert('#ffffff', {
    map: floorTexture,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  return {
    byId: {
      floor: [floorTop, ceiling],
      concrete: [concrete, concrete],
      paint: [paint, paint],
      glass: [glass, glass],
      metal: [metal, metal],
      dark: [dark, dark],
      wood: [wood, wood],
      plant: [plant, plant],
      shelf: [shelf, shelf],
      water: [water, water],
      light: [light, light],
    },
    // toneMapped: false keeps neon at full brightness.
    sign: new MeshBasicMaterial({ map: signTexture, toneMapped: false }),
    steps: createStepTexture(),
    escalatorBody: new MeshLambertMaterial({ color: '#c9ced8', side: DoubleSide }),
    escalatorGlass: new MeshLambertMaterial({
      color: '#a8dcff',
      transparent: true,
      opacity: 0.25,
      depthWrite: false,
      side: DoubleSide,
    }),
    handrail: new MeshLambertMaterial({ color: '#15171c' }),
    // The night sky above the atrium, seen from below.
    skylight: new MeshBasicMaterial({ map: skyTexture, side: BackSide, fog: false }),
    glow,
    glowInstanced,
    storeFloor,
    products: new MeshLambertMaterial({ color: '#ffffff' }),
    panelInstanced: new MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
    shapes: new MeshLambertMaterial({ vertexColors: true }),
  };
}
