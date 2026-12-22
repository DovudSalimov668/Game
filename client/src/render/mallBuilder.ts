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
import {
  floorOf,
  nearAtrium,
  type MallLayout,
  type MaterialId,
  type Ramp,
  type Sign,
} from '@overclock/shared';
import { mergeBoxes, type ColoredBox } from './boxGeometry';
import type { GraphicsQuality } from '../settings';
import { slotAt, slotCount } from './floorSlots';
import { buildInfoBoards } from './infoBoards';
import { createMallMaterials, type MallMaterials } from './materials';
import {
  buildMallDetails,
  flickerLevel,
  styleColor,
  type FlickerLight,
  type FloorQuad,
  type ProductBox,
} from './mallStyle';
import { placeShapes } from './placesStyle';
import { createSignAtlas, createSkylightTexture } from './textures';

export interface MallView {
  /** Everything the mall draws, added to the scene by the caller. */
  root: Group;
  /** One group per floor (slot 0 = the basement), so hidden floors can be skipped. */
  floors: Group[];
  /** Hides the floors you can't see from (x, y, z). Returns how many are drawn. */
  cull(x: number, y: number, z: number): number;
  /** Phase 9: from the graphics preset. */
  setQuality(quality: Pick<GraphicsQuality, 'shadows' | 'stockDistance'>): void;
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
  const signs: Sign[] = [...layout.signs, ...layout.wayfinding, ...details.kioskBoards];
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

  const floorCount = slotCount(layout); // the basement, the shopping floors, the roof
  const floors = Array.from({ length: floorCount }, (_, i) => {
    const group = new Group();
    group.name = `floor-${i + layout.minFloor}`;
    root.add(group);
    return group;
  });
  const slotOf = (minY: number) => slotAt(layout, minY);

  // Group visible boxes by (material, floor) and merge each group into one mesh.
  const buckets = new Map<string, { material: MaterialId; floor: number; boxes: ColoredBox[] }>();
  // Phase 9: shelves are cut into chunks like their stock (below).
  const chunkOf = (box: ColoredBox & { material: MaterialId }) =>
    box.material === 'shelf' ? `:${chunkKey(box.minX, box.minZ)}` : '';
  const add = (box: ColoredBox & { material: MaterialId }) => {
    const floor = slotOf(box.minY);
    const key = `${box.material}:${floor}${chunkOf(box)}`;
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

  /** Shelves and what's on them, in pieces that can be skipped. */
  const stock: { mesh: Mesh; floor: number }[] = [];
  /** What can cast a shadow, by floor. Only your own floor does (High preset). */
  const casters: { mesh: Mesh; slot: number }[] = [];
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
    mesh.receiveShadow = true;
    // Slabs don't cast: the ceiling would put the whole floor in the shade.
    if (!NO_SHADOW.has(bucket.material)) casters.push({ mesh, slot: bucket.floor });
    floors[bucket.floor]!.add(mesh);
    if (bucket.material === 'shelf') stock.push({ mesh, floor: bucket.floor + layout.minFloor });
  }

  // Store floors and light pools: one mesh of each per floor. Shelf stock is
  // most of the mall's triangles, so it comes in chunks that can be skipped.
  const productGeometry = openBox();
  for (let floor = 0; floor < floorCount; floor++) {
    const group = floors[floor]!;
    const overlays = details.overlays[floor]!;
    if (overlays.length > 0) {
      const mesh = new Mesh(quadGeometry(overlays, 'tiles'), materials.storeFloor);
      mesh.name = `store-floors@${floor}`;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    const glows = details.glows[floor]!;
    if (glows.length > 0) {
      const mesh = new Mesh(quadGeometry(glows, 'stretch'), materials.glow);
      mesh.name = `light-pools@${floor}`;
      mesh.renderOrder = 2;
      group.add(mesh);
    }
    for (const chunk of stockChunks(details.products[floor]!)) {
      const mesh = productMesh(chunk, productGeometry, materials.products, floor);
      group.add(mesh);
      stock.push({ mesh, floor: floor + layout.minFloor });
    }
  }

  // Failing lights: instanced, so their colors can change every frame cheaply.
  const flicker = buildFlicker(details.flicker, materials, slotOf);
  for (const part of flicker.meshes) floors[part.floor]!.add(part.mesh);

  // Signs, escalators and round shapes: one mesh of each per floor.
  const shapes = placeShapes(layout);
  for (let slot = 0; slot < floorCount; slot++) {
    const group = floors[slot]!;
    const here = signs.map((_, i) => i).filter((i) => slotOf(signs[i]!.y) === slot);
    if (here.length > 0) {
      group.add(
        buildSignMesh(
          here.map((i) => signs[i]!),
          here.map((i) => atlas.uvs[i]!),
          materials.sign,
        ),
      );
    }
    // Escalators: smooth slopes (their collision is the invisible boxes + ramps).
    const ramps = layout.ramps.filter((r) => r.kind !== 'stairs' && slotOf(r.lowY) === slot);
    if (ramps.length > 0) group.add(buildEscalators(ramps, materials));
    for (const shape of shapes) {
      if (shape.slot === slot) group.add(new Mesh(shape.geometry, materials.shapes));
    }
  }

  // Phase 10: the maps on the "you are here" boards.
  const boards = buildInfoBoards(layout);
  for (const { floor, mesh } of boards) floors[floor - layout.minFloor]!.add(mesh);

  // The night sky, at the top of the skylight shaft.
  const skylight = new Mesh(
    new PlaneGeometry(atrium.maxX - atrium.minX, atrium.maxZ - atrium.minZ),
    materials.skylight,
  );
  skylight.rotation.x = -Math.PI / 2;
  skylight.position.set((atrium.minX + atrium.maxX) / 2, skyY, (atrium.minZ + atrium.maxZ) / 2);
  floors[floorCount - 1]!.add(skylight);

  let realShadows = false;
  let stockDistance = Infinity;
  return {
    root,
    floors,
    cull(x, y, z) {
      const mine = floorOf(layout, y - 1);
      // Through the atrium you can look all the way up and down.
      const view = mine >= 0 && nearAtrium(layout, x, z, ATRIUM_VIEW);
      let drawn = 0;
      floors.forEach((group, slot) => {
        const floor = slot + layout.minFloor;
        // One floor up or down is visible through the escalator holes.
        const near = Math.abs(floor - mine) <= 1;
        group.visible = near || (view && floor >= 0);
        if (group.visible) drawn++;
      });
      for (const { mesh, floor } of stock) {
        const ball =
          mesh instanceof InstancedMesh ? mesh.boundingSphere! : mesh.geometry.boundingSphere!;
        const away = Math.hypot(ball.center.x - x, ball.center.z - z) - ball.radius;
        // On other floors you only look into the shops right across the atrium.
        const reach = floor === mine ? stockDistance : Math.min(stockDistance, OTHER_FLOOR_STOCK);
        mesh.visible = away < reach && seesStock(floor, layout, x, y, z);
      }
      const mySlot = mine - layout.minFloor;
      for (const { mesh, slot } of casters) mesh.castShadow = realShadows && slot === mySlot;
      return drawn;
    },
    setQuality(quality) {
      realShadows = quality.shadows === 'real';
      stockDistance = quality.stockDistance;
    },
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
        materials.shapes,
        ...boards.map((b) => b.mesh.material),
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

/** Materials that never cast a shadow: slabs and ceilings, glass, water, lamps. */
const NO_SHADOW: ReadonlySet<MaterialId> = new Set(['floor', 'glass', 'water', 'light']);

/** From this far away you can still see other floors through the atrium opening (metres). */
const ATRIUM_VIEW = 30;
/** The shelves inside other floors' shops only from close to it: the storefronts hide them. */
const ATRIUM_STOCK_VIEW = 6;
/** ...and only the ones this near, metres (measured from the edge of a chunk). */
const OTHER_FLOOR_STOCK = 16;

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

/** A 1 m box without its bottom: products stand on a shelf, nobody sees it. */
function openBox(): BoxGeometry {
  const box = unitBox();
  // BoxGeometry's faces are +x, -x, +y, -y, +z, -z with 6 indices each.
  const all = [...box.index!.array];
  box.setIndex([...all.slice(0, 18), ...all.slice(24)]);
  box.clearGroups();
  return box;
}

const chunkKey = (x: number, z: number) => `${Math.floor(x / CHUNK)}:${z < 0 ? 'n' : 's'}`;

/** Shelf stock is cut into pieces this long, north and south of the concourse separately (metres). */
const CHUNK = 35;

/**
 * Three.js skips a whole mesh when it's outside the camera's view ("frustum
 * culling"). One mesh with all products of a floor is always partly in view;
 * eight smaller ones mostly aren't.
 */
export function stockChunks(products: readonly ProductBox[]): ProductBox[][] {
  const chunks = new Map<string, ProductBox[]>();
  for (const p of products) {
    const key = chunkKey(p.x, p.z);
    const chunk = chunks.get(key);
    if (chunk) chunk.push(p);
    else chunks.set(key, [p]);
  }
  return [...chunks.values()];
}

/**
 * Can the camera see what's on the shelves of `floor`? Always on the floor
 * it's on (and on the next one while an escalator lifts your eyes above its
 * edge). Through the atrium you also see into the shops one floor up or down.
 */
export function seesStock(
  floor: number,
  layout: MallLayout,
  x: number,
  y: number,
  z: number,
): boolean {
  const h = layout.floorHeight;
  const bottom = floor * h;
  if (y > bottom - 2 && y < bottom + h + 1) return true;
  return (
    floor >= 0 &&
    y > 0 &&
    y > bottom - h &&
    y < bottom + h * 2 &&
    nearAtrium(layout, x, z, ATRIUM_STOCK_VIEW)
  );
}
const scratch = {
  matrix: new Matrix4(),
  position: new Vector3(),
  scale: new Vector3(),
  quat: new Quaternion(),
};

/**
 * Thousands of small boxes on the shelves in a few draw calls: an InstancedMesh
 * draws the same geometry many times, each copy with its own matrix and color.
 */
function productMesh(
  products: readonly ProductBox[],
  geometry: BufferGeometry,
  material: Material,
  floor: number,
): InstancedMesh {
  const mesh = new InstancedMesh(geometry, material, products.length);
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
    // Signs across the concourse (axis 'x'): the same, turned by 90 degrees.
    const across = sign.axis === 'x';
    const at = (side: -1 | 1, y: number): [number, number, number] =>
      across
        ? [sign.x, y, sign.z - side * hw * sign.facing]
        : [sign.x + side * hw * sign.facing, y, sign.z];
    const corners = [
      [...at(-1, sign.y - hh), u0, v0],
      [...at(1, sign.y - hh), u1, v0],
      [...at(1, sign.y + hh), u1, v1],
      [...at(-1, sign.y + hh), u0, v1],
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
