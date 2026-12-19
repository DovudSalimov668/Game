/**
 * MallView: turns a MallLayout (plain data from @overclock/shared) into Three.js objects.
 *
 * Build steps:
 *   buildStructure → floors, walls, storefronts, lights, signs
 *   buildFixtures  → shelves, tables, appliances, workbenches, cabinets, products
 *   buildAtrium    → escalators, fountain, props, skylight
 * Then the collected triangles become a few merged meshes, products become instanced meshes,
 * and signs become textured planes.
 *
 * Per frame, update() animates the flickering lights and signs, and setPlayerFloor() hides
 * floors too far from the player to be seen.
 */
import { mulberry32, type MallLayout } from '@overclock/shared';
import * as THREE from 'three';
import { buildAtrium } from './buildAtrium';
import { buildFixtures } from './buildFixtures';
import { buildStructure } from './buildStructure';
import {
  ALWAYS_VISIBLE,
  floorSlot,
  type BoxInstance,
  type BuildContext,
  type FlickerLight,
} from './context';
import {
  UV_SCALES,
  createMallMaterials,
  fadeAdditiveWithFog,
  type MallMaterialKey,
} from './materials';
import { MeshBuilder } from './meshBuilder';

/** 0..1 light level of a failing fluorescent tube: steady for a while, then stuttering. */
export function flickerLevel(time: number, phase: number): number {
  const badPeriod = Math.sin(time * 0.6 + phase) * 0.5 + 0.5;
  if (badPeriod < 0.6) return 1;
  const buzz = Math.sin(time * 31 + phase * 3) * Math.sin(time * 17.3 + phase);
  return buzz > 0.25 ? 0.08 : 1;
}

interface FlickerGroup {
  lights: FlickerLight[];
  panels: THREE.InstancedMesh;
  pools: THREE.InstancedMesh;
}

interface FlickerSign {
  material: THREE.MeshBasicMaterial;
  phase: number;
}

const scratchColor = new THREE.Color();

export class MallView {
  readonly root = new THREE.Group();
  /** Build time in ms, shown in the F3 overlay. */
  readonly buildMs: number;

  private readonly floorGroups: THREE.Group[] = [];
  private readonly alwaysGroup = new THREE.Group();
  private readonly flickerGroups: FlickerGroup[] = [];
  private readonly flickerSigns: FlickerSign[] = [];
  private visibleFloor = -1;

  constructor(
    private readonly layout: MallLayout,
    anisotropy: number,
  ) {
    const start = performance.now();
    this.root.name = 'mall';
    for (let f = 0; f < layout.floorCount; f++) {
      const group = new THREE.Group();
      group.name = `floor-${f}`;
      this.floorGroups.push(group);
      this.root.add(group);
    }
    this.alwaysGroup.name = 'always-visible';
    this.root.add(this.alwaysGroup);

    const materials = createMallMaterials(layout.seed, anisotropy);
    const slots = layout.floorCount + 1;
    const ctx: BuildContext = {
      layout,
      builder: new MeshBuilder<MallMaterialKey>(UV_SCALES),
      rng: mulberry32(layout.seed ^ 0x2545f491),
      products: Array.from({ length: slots }, () => []),
      screens: Array.from({ length: slots }, () => []),
      flickerLights: [],
      labels: [],
    };

    buildStructure(ctx);
    buildFixtures(ctx);
    const { sky } = buildAtrium(ctx);

    for (const { floor, mesh } of ctx.builder.build(materials.byKey)) {
      this.groupFor(floor).add(mesh);
    }
    this.alwaysGroup.add(sky);

    this.addInstances(ctx);
    this.addLabels(ctx);
    this.addFlickerLights(ctx, materials.glowMap);

    // Nothing in the mall moves, so compute every world matrix once and freeze them.
    this.root.updateMatrixWorld(true);
    this.root.traverse((object) => {
      object.matrixAutoUpdate = false;
    });
    this.buildMs = performance.now() - start;
  }

  /** Shows floors within one level of the player (plus the atrium), hides the rest. */
  setPlayerFloor(floor: number): void {
    if (floor === this.visibleFloor) return;
    this.visibleFloor = floor;
    this.floorGroups.forEach((group, f) => {
      group.visible = Math.abs(f - floor) <= 1;
    });
  }

  /** Animates flickering lights and signs. `time` in seconds. */
  update(time: number): void {
    for (const group of this.flickerGroups) {
      group.lights.forEach((light, i) => {
        const level = flickerLevel(time, light.phase);
        group.panels.setColorAt(i, scratchColor.copy(light.panelColor).multiplyScalar(level));
        group.pools.setColorAt(i, scratchColor.copy(light.poolColor).multiplyScalar(level));
      });
      if (group.panels.instanceColor) group.panels.instanceColor.needsUpdate = true;
      if (group.pools.instanceColor) group.pools.instanceColor.needsUpdate = true;
    }
    for (const sign of this.flickerSigns) {
      sign.material.color.setScalar(Math.max(0.2, flickerLevel(time * 1.3, sign.phase)));
    }
  }

  dispose(): void {
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    // Typed by what we need (dispose), so textures of any generic shape fit.
    const textures = new Set<{ dispose(): void }>();
    this.root.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      geometries.add(object.geometry as THREE.BufferGeometry);
      const list = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of list as THREE.Material[]) {
        materials.add(material);
        // Every textured material in the mall uses `.map` only.
        if ('map' in material && material.map instanceof THREE.Texture) textures.add(material.map);
      }
    });
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    textures.forEach((t) => t.dispose());
    this.root.removeFromParent();
  }

  private groupFor(floor: number): THREE.Group {
    return floor === ALWAYS_VISIBLE ? this.alwaysGroup : this.floorGroups[floor]!;
  }

  /** Index of the group for a per-floor slot (see floorSlot). */
  private groupForSlot(slot: number): THREE.Group {
    return slot === this.layout.floorCount ? this.alwaysGroup : this.floorGroups[slot]!;
  }

  private addInstances(ctx: BuildContext): void {
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const productMaterial = new THREE.MeshLambertMaterial();
    const screenMaterial = new THREE.MeshBasicMaterial({ toneMapped: false });
    let usedBox = false;
    for (let slot = 0; slot <= this.layout.floorCount; slot++) {
      const group = this.groupForSlot(slot);
      for (const [items, material, name] of [
        [ctx.products[slot]!, productMaterial, 'products'],
        [ctx.screens[slot]!, screenMaterial, 'screens'],
      ] as const) {
        if (items.length === 0) continue;
        const mesh = instancedBoxes(unitBox, material, items);
        mesh.name = `${name}-${slot}`;
        group.add(mesh);
        usedBox = true;
      }
    }
    if (!usedBox) {
      unitBox.dispose();
      productMaterial.dispose();
      screenMaterial.dispose();
    }
  }

  private addLabels(ctx: BuildContext): void {
    for (const label of ctx.labels) {
      const material = new THREE.MeshBasicMaterial({
        map: label.texture,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      });
      material.color.setScalar(label.brightness);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(label.width, label.height), material);
      mesh.position.set(label.x, label.y, label.z);
      mesh.rotation.y = label.rotY;
      mesh.name = 'label';
      this.groupFor(label.floor).add(mesh);
      if (label.flicker) this.flickerSigns.push({ material, phase: label.phase });
    }
  }

  private addFlickerLights(ctx: BuildContext, glowMap: THREE.Texture): void {
    if (ctx.flickerLights.length === 0) return;
    const panelGeometry = new THREE.BoxGeometry(1.2, 0.08, 1.2);
    const poolGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const panelMaterial = new THREE.MeshBasicMaterial({ toneMapped: false });
    const poolMaterial = new THREE.MeshBasicMaterial({
      map: glowMap,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    fadeAdditiveWithFog(poolMaterial);

    for (let floor = 0; floor < this.layout.floorCount; floor++) {
      const lights = ctx.flickerLights.filter((l) => floorSlot(this.layout, l.floor) === floor);
      if (lights.length === 0) continue;
      const panels = instancedBoxes(
        panelGeometry,
        panelMaterial,
        lights.map((l) => ({
          x: l.x,
          y: l.y + 0.01,
          z: l.z,
          sx: 1,
          sy: 1,
          sz: 1,
          color: l.panelColor,
        })),
      );
      const pools = instancedBoxes(
        poolGeometry,
        poolMaterial,
        lights.map((l) => ({
          x: l.x,
          y: l.floorY,
          z: l.z,
          sx: l.poolSize,
          sy: 1,
          sz: l.poolSize,
          color: l.poolColor,
        })),
      );
      panels.name = `flicker-panels-${floor}`;
      pools.name = `flicker-pools-${floor}`;
      this.floorGroups[floor]!.add(panels, pools);
      this.flickerGroups.push({ lights, panels, pools });
    }
  }
}

/** Many copies of one geometry, each with its own position, scale and color. */
function instancedBoxes(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  items: readonly BoxInstance[],
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, items.length);
  const m = new THREE.Matrix4();
  items.forEach((item, i) => {
    m.makeScale(item.sx, item.sy, item.sz);
    m.setPosition(item.x, item.y, item.z);
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, item.color);
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}
