import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { MallLayout, MaterialId, Ramp, Sign } from '@overclock/shared';
import { mergeBoxes, type ColoredBox } from './boxGeometry';
import { createMallMaterials, type MallMaterials } from './materials';
import {
  buildMallDetails,
  flickerLevel,
  styleColor,
  type FlickerLight,
  type FloorQuad,
  type ProductBox,
} from './mallStyle';
import { createSignAtlas, createSkylightTexture } from './textures';

export interface MallView {
  /** Everything the mall draws, added to the scene by the caller. */
  root: Group;
  /** One group per floor, so far-away floors can be hidden (floor culling). */
  floors: Group[];
  /** Per-frame effects (failing lights). */
  update(timeSeconds: number): void;
  /** Frees GPU memory when the mall is rebuilt with another seed. */
  dispose(): void;
}

/**
 * Turns the generated layout (pure data from shared/) into Three.js meshes.
 * The layout knows nothing about rendering; this file knows nothing about
 * collision. The server will use the same layout without ever loading Three.js.
 *
 * Phase 3.1 adds the "after hours" style from mallStyle.ts on top: light pools,
 * neon trims, store floors, stocked shelves, food stalls and a starry skylight.
 */
export function buildMallView(layout: MallLayout): MallView {
  const details = buildMallDetails(layout);
  const signs: Sign[] = [...layout.signs, ...details.kioskBoards];
  const atlas = createSignAtlas(signs);
  const { atrium } = layout;
  const roofY = layout.floors * layout.floorHeight;
  const skyTexture = createSkylightTexture(
    layout.seed,
    atrium.maxX - atrium.minX,
    atrium.maxZ - atrium.minZ,
  );
  const materials = createMallMaterials(atlas.texture, skyTexture);
  const root = new Group();
  root.name = `mall:${layout.seed}`;

  const floorCount = layout.floors + 1; // +1 for the roof level
  const floors = Array.from({ length: floorCount }, (_, i) => {
    const group = new Group();
    group.name = `floor-${i}`;
    root.add(group);
    return group;
  });
  const floorOf = (minY: number) =>
    Math.max(0, Math.min(floorCount - 1, Math.floor((minY + 0.01) / layout.floorHeight)));

  // Group visible boxes by (material, floor) and merge each group into one mesh.
  const buckets = new Map<string, { material: MaterialId; floor: number; boxes: ColoredBox[] }>();
  const add = (box: ColoredBox & { material: MaterialId }) => {
    const floor = floorOf(box.minY);
    const key = `${box.material}:${floor}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { material: box.material, floor, boxes: [] };
      buckets.set(key, bucket);
    }
    bucket.boxes.push(box);
  };
  // Night palette: same boxes, recolored for drawing only.
  const recolor = (box: (typeof layout.solids)[number] | (typeof layout.decor)[number]) => ({
    ...box,
    color: styleColor(box),
  });
  for (const solid of layout.solids) {
    if (!solid.hidden && !details.skipSolids.has(solid)) add(recolor(solid));
  }
  for (const decor of layout.decor) if (!details.skipDecor.has(decor)) add(recolor(decor));
  for (const box of details.boxes) add(box);

  // Dark shaft above the roof opening, with the night sky at its top.
  const shaft = '#2a3048';
  const t = 0.1;
  const skyY = roofY + 0.5;
  add({
    material: 'dark',
    color: shaft,
    minX: atrium.minX - t,
    minY: roofY - 0.3,
    minZ: atrium.minZ - t,
    maxX: atrium.maxX + t,
    maxY: skyY,
    maxZ: atrium.minZ,
  });
  add({
    material: 'dark',
    color: shaft,
    minX: atrium.minX - t,
    minY: roofY - 0.3,
    minZ: atrium.maxZ,
    maxX: atrium.maxX + t,
    maxY: skyY,
    maxZ: atrium.maxZ + t,
  });
  add({
    material: 'dark',
    color: shaft,
    minX: atrium.minX - t,
    minY: roofY - 0.3,
    minZ: atrium.minZ,
    maxX: atrium.minX,
    maxY: skyY,
    maxZ: atrium.maxZ,
  });
  add({
    material: 'dark',
    color: shaft,
    minX: atrium.maxX,
    minY: roofY - 0.3,
    minZ: atrium.minZ,
    maxX: atrium.maxX + t,
    maxY: skyY,
    maxZ: atrium.maxZ,
  });

  for (const bucket of buckets.values()) {
    // Floors tile every 2 m; other surfaces repeat their subtle grain every 3 m.
    const uvScale = bucket.material === 'floor' ? 2 : 3;
    const geometry = mergeBoxes(bucket.boxes, uvScale);
    const [top, side] = materials.byId[bucket.material];
    // Same material for top and sides? Pass ONE material: Three.js then draws
    // the whole mesh in a single draw call instead of one per group.
    const mesh = new Mesh(geometry, top === side ? top : [top, side]);
    mesh.name = `${bucket.material}@${bucket.floor}`;
    // Glass and water are see-through: draw them after the opaque world.
    if (bucket.material === 'glass' || bucket.material === 'water') mesh.renderOrder = 1;
    floors[bucket.floor]!.add(mesh);
  }

  // Store floors, light pools and shelf stock: one mesh of each per floor.
  for (let floor = 0; floor < floorCount; floor++) {
    const group = floors[floor]!;
    const overlays = details.overlays[floor]!;
    if (overlays.length > 0) {
      const mesh = new Mesh(quadGeometry(overlays, 'tiles'), materials.storeFloor);
      mesh.name = `store-floors@${floor}`;
      group.add(mesh);
    }
    const glows = details.glows[floor]!;
    if (glows.length > 0) {
      const mesh = new Mesh(quadGeometry(glows, 'stretch'), materials.glow);
      mesh.name = `light-pools@${floor}`;
      mesh.renderOrder = 2;
      group.add(mesh);
    }
    const products = details.products[floor]!;
    if (products.length > 0) group.add(productMesh(products, materials.products, floor));
  }

  // Failing lights: instanced, so their colors can change every frame cheaply.
  const flicker = buildFlicker(details.flicker, materials, floorOf);
  for (const part of flicker.meshes) floors[part.floor]!.add(part.mesh);

  // Neon signs and food stall boards: one merged mesh using the sign atlas.
  floors[0]!.add(buildSignMesh(signs, atlas.uvs, materials.sign));

  // Escalators: smooth slopes (their collision is the invisible boxes + ramps).
  floors[0]!.add(buildEscalators(layout.ramps, materials));

  // The night sky, at the top of the skylight shaft.
  const skylight = new Mesh(
    new PlaneGeometry(atrium.maxX - atrium.minX, atrium.maxZ - atrium.minZ),
    materials.skylight,
  );
  skylight.rotation.x = -Math.PI / 2;
  skylight.position.set((atrium.minX + atrium.maxX) / 2, skyY, (atrium.minZ + atrium.maxZ) / 2);
  floors[floorCount - 1]!.add(skylight);

  return {
    root,
    floors,
    update(time) {
      flicker.update(time);
    },
    dispose() {
      root.traverse((object) => {
        if (object instanceof Mesh) object.geometry.dispose();
        if (object instanceof InstancedMesh) object.dispose();
      });
      const all = new Set<Material>([
        ...Object.values(materials.byId).flat(),
        materials.sign,
        materials.escalatorBody,
        materials.escalatorGlass,
        materials.handrail,
        materials.skylight,
        materials.glow,
        materials.glowInstanced,
        materials.storeFloor,
        materials.products,
        materials.panelInstanced,
      ]);
      const maps = new Set<{ dispose(): void }>();
      for (const material of all) {
        const withMap = material as Material & { map?: { dispose(): void } | null };
        if (withMap.map) maps.add(withMap.map);
        material.dispose();
      }
      for (const map of maps) map.dispose();
      materials.steps.dispose();
    },
  };
}

/**
 * Flat quads lying on the floor, merged into one geometry.
 * 'tiles': UVs from world position (floor tiles line up with the slab's).
 * 'stretch': one 0..1 texture per quad (the round glow spot).
 */
function quadGeometry(quads: readonly FloorQuad[], uvMode: 'tiles' | 'stretch'): BufferGeometry {
  const positions = new Float32Array(quads.length * 4 * 3);
  const normals = new Float32Array(quads.length * 4 * 3);
  const uvs = new Float32Array(quads.length * 4 * 2);
  const colors = new Float32Array(quads.length * 4 * 3);
  const indices: number[] = [];
  quads.forEach((q, i) => {
    const corners = [
      [q.x0, q.z0, 0, 0],
      [q.x0, q.z1, 0, 1],
      [q.x1, q.z1, 1, 1],
      [q.x1, q.z0, 1, 0],
    ] as const;
    corners.forEach(([x, z, u, v], c) => {
      const k = i * 4 + c;
      positions.set([x, q.y, z], k * 3);
      normals.set([0, 1, 0], k * 3);
      uvs.set(uvMode === 'tiles' ? [x / 2, z / 2] : [u, v], k * 2);
      colors.set([q.color.r, q.color.g, q.color.b], k * 3);
    });
    const b = i * 4;
    // Counter-clockwise seen from above, so the face points up.
    indices.push(b, b + 1, b + 2, b, b + 2, b + 3);
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

const unitBox = () => new BoxGeometry(1, 1, 1);
const scratch = {
  matrix: new Matrix4(),
  position: new Vector3(),
  scale: new Vector3(),
  quat: new Quaternion(),
};

/**
 * Thousands of small boxes on the shelves in ONE draw call: an InstancedMesh
 * draws the same geometry many times, each copy with its own matrix and color.
 */
function productMesh(
  products: readonly ProductBox[],
  material: Material,
  floor: number,
): InstancedMesh {
  const mesh = new InstancedMesh(unitBox(), material, products.length);
  products.forEach((p, i) => {
    scratch.position.set(p.x, p.y, p.z);
    scratch.scale.set(p.sx, p.sy, p.sz);
    scratch.matrix.compose(scratch.position, scratch.quat, scratch.scale);
    mesh.setMatrixAt(i, scratch.matrix);
    mesh.setColorAt(i, p.color);
  });
  mesh.computeBoundingSphere();
  mesh.name = `products@${floor}`;
  return mesh;
}

interface FlickerParts {
  meshes: { floor: number; mesh: InstancedMesh }[];
  update(time: number): void;
}

/** The failing ceiling lights and their floor pools, dimmed by flickerLevel() each frame. */
function buildFlicker(
  lights: readonly FlickerLight[],
  materials: MallMaterials,
  floorOf: (y: number) => number,
): FlickerParts {
  const meshes: FlickerParts['meshes'] = [];
  const groups: { lights: FlickerLight[]; panels: InstancedMesh; pools: InstancedMesh }[] = [];
  const byFloor = new Map<number, FlickerLight[]>();
  for (const light of lights) {
    const floor = floorOf(light.panel.minY);
    byFloor.set(floor, [...(byFloor.get(floor) ?? []), light]);
  }
  const poolGeometry = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  for (const [floor, list] of byFloor) {
    const panels = new InstancedMesh(unitBox(), materials.panelInstanced, list.length);
    const pools = new InstancedMesh(poolGeometry.clone(), materials.glowInstanced, list.length);
    pools.renderOrder = 2;
    list.forEach((l, i) => {
      const p = l.panel;
      scratch.position.set((p.minX + p.maxX) / 2, (p.minY + p.maxY) / 2, (p.minZ + p.maxZ) / 2);
      scratch.scale.set(p.maxX - p.minX, p.maxY - p.minY, p.maxZ - p.minZ);
      panels.setMatrixAt(i, scratch.matrix.compose(scratch.position, scratch.quat, scratch.scale));
      panels.setColorAt(i, l.panelColor);
      const q = l.pool;
      scratch.position.set((q.x0 + q.x1) / 2, q.y, (q.z0 + q.z1) / 2);
      scratch.scale.set(q.x1 - q.x0, 1, q.z1 - q.z0);
      pools.setMatrixAt(i, scratch.matrix.compose(scratch.position, scratch.quat, scratch.scale));
      pools.setColorAt(i, l.poolColor);
    });
    panels.computeBoundingSphere();
    pools.computeBoundingSphere();
    panels.name = `flicker-panels@${floor}`;
    pools.name = `flicker-pools@${floor}`;
    meshes.push({ floor, mesh: panels }, { floor, mesh: pools });
    groups.push({ lights: list, panels, pools });
  }
  poolGeometry.dispose();
  const color = new Color();
  const last: number[][] = groups.map((g) => g.lights.map(() => 1));
  return {
    meshes,
    update(time) {
      groups.forEach((group, g) => {
        let changed = false;
        group.lights.forEach((light, i) => {
          const level = flickerLevel(time, light.phase);
          if (level === last[g]![i]) return;
          last[g]![i] = level;
          changed = true;
          group.panels.setColorAt(i, color.copy(light.panelColor).multiplyScalar(level));
          group.pools.setColorAt(i, color.copy(light.poolColor).multiplyScalar(level));
        });
        if (changed) {
          group.panels.instanceColor!.needsUpdate = true;
          group.pools.instanceColor!.needsUpdate = true;
        }
      });
    },
  };
}

function buildSignMesh(
  signs: readonly Sign[],
  uvRects: readonly [number, number, number, number][],
  material: Material,
): Mesh {
  // 4 vertices and 2 triangles per sign, built by hand into one geometry.
  const count = signs.length;
  const positions = new Float32Array(count * 4 * 3);
  const uvs = new Float32Array(count * 4 * 2);
  const indices: number[] = [];
  signs.forEach((sign, i) => {
    const [u0, v0, u1, v1] = uvRects[i]!;
    const hw = sign.width / 2;
    const hh = sign.height / 2;
    // Seen from the readable side, "left" is -X when facing +Z and +X when facing -Z.
    const left = sign.x - hw * sign.facing;
    const right = sign.x + hw * sign.facing;
    const corners = [
      [left, sign.y - hh, sign.z, u0, v0],
      [right, sign.y - hh, sign.z, u1, v0],
      [right, sign.y + hh, sign.z, u1, v1],
      [left, sign.y + hh, sign.z, u0, v1],
    ] as const;
    corners.forEach(([x, y, z, u, v], c) => {
      positions.set([x, y, z], (i * 4 + c) * 3);
      uvs.set([u, v], (i * 4 + c) * 2);
    });
    const base = i * 4;
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  const mesh = new Mesh(geometry, material);
  mesh.name = 'signs';
  return mesh;
}

/**
 * All escalators, merged into 4 meshes (steps, body, glass, handrails) with
 * BufferGeometryUtils.mergeGeometries: 4 draw calls no matter how many
 * escalators the mall has.
 */
function buildEscalators(ramps: readonly Ramp[], materials: MallMaterials): Group {
  const parts = {
    steps: [] as BufferGeometry[],
    body: [] as BufferGeometry[],
    glass: [] as BufferGeometry[],
    rail: [] as BufferGeometry[],
  };
  let stepRepeat = 1;

  for (const ramp of ramps) {
    const alongX = ramp.axis === 'x';
    const run = alongX ? ramp.maxX - ramp.minX : ramp.maxZ - ramp.minZ;
    const width = alongX ? ramp.maxZ - ramp.minZ : ramp.maxX - ramp.minX;
    const rise = ramp.highY - ramp.lowY;
    const slopeLength = Math.hypot(run, rise);
    stepRepeat = slopeLength / 0.4;

    // Build each part lying flat along local +X, then tilt and place it with
    // this matrix (rotate to the slope, move to the ramp's center).
    const tilt = new Object3D();
    tilt.position.set(
      (ramp.minX + ramp.maxX) / 2,
      (ramp.lowY + ramp.highY) / 2,
      (ramp.minZ + ramp.maxZ) / 2,
    );
    if (!alongX) tilt.rotation.y = -Math.PI / 2;
    tilt.rotation.z = ramp.ascending === 1 ? Math.atan2(rise, run) : -Math.atan2(rise, run);
    tilt.updateMatrix();

    const place = (geometry: BufferGeometry, x: number, y: number, z: number): BufferGeometry => {
      geometry.translate(x, y, z);
      geometry.applyMatrix4(tilt.matrix);
      return geometry;
    };
    // Steps: the top face lies exactly on the walkable slope.
    parts.steps.push(place(new BoxGeometry(slopeLength, 0.1, width), 0, -0.05, 0));
    // Truss underneath.
    parts.body.push(place(new BoxGeometry(slopeLength, 0.9, width + 0.3), 0, -0.55, 0));
    for (const side of [-1, 1]) {
      const offset = side * (width / 2 + 0.06);
      parts.glass.push(place(new BoxGeometry(slopeLength, 0.9, 0.04), 0, 0.45, offset));
      parts.rail.push(place(new BoxGeometry(slopeLength, 0.07, 0.1), 0, 0.93, offset));
    }

    // Side skirts: the triangle between the floor and the slope, on both
    // sides. These match the invisible collision panels, so you can see why
    // you can't walk under the escalator.
    if (alongX) {
      const lowX = ramp.ascending === 1 ? ramp.minX : ramp.maxX;
      const highX = ramp.ascending === 1 ? ramp.maxX : ramp.minX;
      for (const z of [ramp.minZ - 0.08, ramp.maxZ + 0.08]) {
        parts.body.push(triangleSkirt(lowX, highX, ramp.lowY, ramp.highY - 0.3, z, 0.12));
      }
    }
  }

  const steps = materials.steps.clone();
  steps.repeat.set(stepRepeat, 1);
  steps.needsUpdate = true;
  const stepMaterial = new MeshLambertMaterial({ map: steps });

  const group = new Group();
  group.name = 'escalators';
  const add = (geometries: BufferGeometry[], material: Material, renderOrder = 0) => {
    if (geometries.length === 0) return;
    // mergeGeometries needs all-indexed or all-non-indexed input; BoxGeometry
    // is indexed and the skirts aren't, so flatten everything.
    const flat = geometries.map((g) => (g.index ? g.toNonIndexed() : g));
    const merged = mergeGeometries(flat);
    for (const g of [...geometries, ...flat]) g.dispose();
    if (!merged) return;
    const mesh = new Mesh(merged, material);
    mesh.renderOrder = renderOrder;
    group.add(mesh);
  };
  add(parts.steps, stepMaterial);
  add(parts.body, materials.escalatorBody);
  add(parts.glass, materials.escalatorGlass, 1);
  add(parts.rail, materials.handrail);
  return group;
}

/**
 * A right-triangle slab (a "prism") standing on the floor: from (lowX, lowY)
 * along the floor to highX, then up to (highX, highY). Thickness along Z.
 */
function triangleSkirt(
  lowX: number,
  highX: number,
  lowY: number,
  highY: number,
  z: number,
  thickness: number,
): BufferGeometry {
  const z0 = z - thickness / 2;
  const z1 = z + thickness / 2;
  // Corners: a = low end on the floor, b = high end on the floor, c = high end at the top.
  const a0 = [lowX, lowY, z0],
    b0 = [highX, lowY, z0],
    c0 = [highX, highY, z0];
  const a1 = [lowX, lowY, z1],
    b1 = [highX, lowY, z1],
    c1 = [highX, highY, z1];
  const triangles = [
    [a0, b0, c0],
    [a1, c1, b1], // the two triangle faces
    [a0, c0, c1],
    [a0, c1, a1], // sloped top
    [b0, b1, c1],
    [b0, c1, c0], // vertical end at the high side
    [a0, a1, b1],
    [a0, b1, b0], // bottom
  ];
  const positions = new Float32Array(triangles.flat(2));
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  // The faces aren't all wound the same way (it depends on which way the
  // escalator climbs), so the body material is double-sided.
  geometry.computeVertexNormals();
  // mergeGeometries needs the same attributes everywhere: add UVs (unused).
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array((positions.length / 3) * 2), 2));
  return geometry;
}
