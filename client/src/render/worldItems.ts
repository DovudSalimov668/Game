import {
  canReachItem,
  getItemDef,
  LOOT_BAG_ID,
  ITEM_CENTER_HEIGHT,
  MAX_WORLD_ITEMS,
  PICKUP_RANGE,
  rarityOf,
  type CollisionWorld,
  type WorldItem,
} from '@overclock/shared';
import {
  AdditiveBlending,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  Euler,
  Group,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Quaternion,
  SRGBColorSpace,
  Vector3,
  type BufferGeometry,
} from 'three';
import { buildItemGeometry } from './itemModels';

/** Height of the rarity light beam per tier (Refurbished → Quantum). */
const BEAM_HEIGHT = [0.5, 0.8, 1.2, 1.7, 2.6];
const BEAM_WIDTH = [0.6, 0.75, 0.9, 1.05, 1.3];

interface DefGroup {
  mesh: InstancedMesh;
  /** index in the InstancedMesh → world item id */
  ids: number[];
}

interface Placed {
  world: WorldItem;
  /** Random-looking but fixed per item, so items don't all spin in sync. */
  phase: number;
  scale: number;
}

const geometryCache = new Map<string, BufferGeometry>();

/** One shared geometry per item type (all copies of a GPU use the same one). */
export function itemGeometry(defId: string): BufferGeometry {
  let geometry = geometryCache.get(defId);
  if (!geometry) {
    const def = getItemDef(defId);
    const bag = { shape: 'lootbag', color: '#4b3a7a', accent: '#ffd43b', size: 1.3 };
    geometry = buildItemGeometry(
      defId === LOOT_BAG_ID
        ? bag
        : (def?.model ?? { shape: 'box', color: '#888888', accent: '#ff00ff' }),
    );
    geometryCache.set(defId, geometry);
  }
  return geometry;
}

/** Vertex-colored, slightly self-lit, so items stay readable on dark shelves. */
export const ITEM_MATERIAL = new MeshLambertMaterial({ vertexColors: true, emissive: '#202020' });

/**
 * Draws every item lying in the mall.
 *
 * Performance: one InstancedMesh per item TYPE. 40 samsas on 40 shelves are
 * one draw call, not 40. All rarity beams are another single InstancedMesh,
 * and the glow rings one more. The spinning/bobbing is done by rewriting the
 * instance matrices each frame, which is cheap for a few hundred items.
 */
export class WorldItemsView {
  readonly root = new Group();
  private readonly groups = new Map<string, DefGroup>();
  private readonly placed = new Map<number, Placed>();
  private readonly beams: InstancedMesh;
  private readonly rings: InstancedMesh;
  /** index in the beam/ring meshes → world item id */
  private readonly glowIds: number[] = [];
  private targetId: number | null = null;

  constructor() {
    const beamGeometry = new CylinderGeometry(0.03, 0.09, 1, 10, 1, true).translate(0, 0.5, 0);
    const beamMaterial = new MeshBasicMaterial({
      map: gradientTexture('beam'),
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      fog: false,
    });
    this.beams = new InstancedMesh(beamGeometry, beamMaterial, MAX_WORLD_ITEMS);
    const ringGeometry = new CircleGeometry(0.3, 24).rotateX(-Math.PI / 2).translate(0, 0.01, 0);
    const ringMaterial = new MeshBasicMaterial({
      map: gradientTexture('ring'),
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      fog: false,
    });
    this.rings = new InstancedMesh(ringGeometry, ringMaterial, MAX_WORLD_ITEMS);
    for (const mesh of [this.beams, this.rings]) {
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      this.root.add(mesh);
    }
  }

  get count(): number {
    return this.placed.size;
  }

  get(id: number): WorldItem | undefined {
    return this.placed.get(id)?.world;
  }

  all(): WorldItem[] {
    return [...this.placed.values()].map((p) => p.world);
  }

  /** Replaces everything (sent once when you enter a match). */
  setAll(items: readonly WorldItem[]): void {
    for (const id of [...this.placed.keys()]) this.removeOne(id);
    this.add(items);
  }

  add(items: readonly WorldItem[]): void {
    for (const world of items) {
      // The same id twice (possible right after joining) just replaces the old one.
      if (this.placed.has(world.id)) this.removeOne(world.id);
      const group = this.groupFor(world.item.defId);
      group.ids.push(world.id);
      group.mesh.count = group.ids.length;
      this.glowIds.push(world.id);
      const index = this.glowIds.length - 1;
      const color = new Color(rarityOf(world.item.tier).color);
      this.beams.setColorAt(
        index,
        color.clone().multiplyScalar(world.item.tier === 1 ? 0.45 : 0.9),
      );
      this.rings.setColorAt(index, color);
      this.beams.count = this.rings.count = this.glowIds.length;
      for (const mesh of [this.beams, this.rings]) {
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      this.placed.set(world.id, {
        world,
        phase: (world.id * 2.399) % (Math.PI * 2),
        scale: 1,
      });
    }
  }

  remove(ids: readonly number[]): void {
    for (const id of ids) this.removeOne(id);
  }

  /** The item to highlight (the one under the crosshair), or null. */
  setTarget(id: number | null): void {
    this.targetId = id;
  }

  /**
   * Finds the item under the crosshair that you could pick up: close to the
   * camera ray, within reach of your eyes, and with nothing in between.
   * The server checks the same rules again when you press E.
   */
  findTarget(
    origin: Vector3,
    direction: Vector3,
    eye: { x: number; y: number; z: number },
    world: CollisionWorld,
  ): WorldItem | null {
    let best: WorldItem | null = null;
    let bestScore = Infinity;
    const reach2 = (PICKUP_RANGE + 0.3) ** 2;
    for (const { world: item } of this.placed.values()) {
      const cx = item.x;
      const cy = item.y + ITEM_CENTER_HEIGHT;
      const cz = item.z;
      const ex = cx - eye.x;
      const ey = cy - eye.y;
      const ez = cz - eye.z;
      if (ex * ex + ey * ey + ez * ez > reach2) continue;
      const ox = cx - origin.x;
      const oy = cy - origin.y;
      const oz = cz - origin.z;
      const t = ox * direction.x + oy * direction.y + oz * direction.z;
      if (t <= 0) continue;
      const perp2 = ox * ox + oy * oy + oz * oz - t * t;
      // A little forgiving: aiming roughly at an item is enough.
      const radius = 0.22 + t * 0.04;
      if (perp2 > radius * radius) continue;
      const score = t + Math.sqrt(Math.max(0, perp2)) * 4;
      if (score >= bestScore) continue;
      if (!canReachItem(world, eye.x, eye.y, eye.z, item.x, item.y, item.z)) continue;
      best = item;
      bestScore = score;
    }
    return best;
  }

  /** Spins and bobs the items, pulses Quantum beams. Call once per frame. */
  update(timeSeconds: number): void {
    const m = new Matrix4();
    const q = new Quaternion();
    const e = new Euler();
    const p = new Vector3();
    const s = new Vector3();
    for (const group of this.groups.values()) {
      group.ids.forEach((id, index) => {
        const placed = this.placed.get(id)!;
        const w = placed.world;
        const target = id === this.targetId;
        placed.scale += ((target ? 1.18 : 1) - placed.scale) * 0.25;
        e.set(0, timeSeconds * 0.9 + placed.phase, 0);
        q.setFromEuler(e);
        const bob = 0.03 + Math.sin(timeSeconds * 2 + placed.phase) * 0.02;
        m.compose(p.set(w.x, w.y + bob, w.z), q, s.setScalar(placed.scale));
        group.mesh.setMatrixAt(index, m);
      });
      group.mesh.instanceMatrix.needsUpdate = true;
    }
    q.identity();
    this.glowIds.forEach((id, index) => {
      const w = this.placed.get(id)!.world;
      const tier = w.item.tier;
      const pulse = tier === 5 ? 1 + Math.sin(timeSeconds * 4 + id) * 0.18 : 1;
      const width = BEAM_WIDTH[tier - 1]! * pulse;
      m.compose(p.set(w.x, w.y, w.z), q, s.set(width, BEAM_HEIGHT[tier - 1]! * pulse, width));
      this.beams.setMatrixAt(index, m);
      m.compose(p.set(w.x, w.y, w.z), q, s.set(width, 1, width));
      this.rings.setMatrixAt(index, m);
    });
    this.beams.instanceMatrix.needsUpdate = true;
    this.rings.instanceMatrix.needsUpdate = true;
  }

  /** Draw calls used by items (for the F3 overlay). */
  get drawGroups(): number {
    let n = 0;
    for (const g of this.groups.values()) if (g.ids.length > 0) n++;
    return n + 2;
  }

  dispose(): void {
    for (const group of this.groups.values()) group.mesh.dispose();
    this.beams.dispose();
    this.rings.dispose();
    this.groups.clear();
    this.placed.clear();
  }

  private groupFor(defId: string): DefGroup {
    let group = this.groups.get(defId);
    const needed = (group?.ids.length ?? 0) + 1;
    if (group && needed <= group.mesh.instanceMatrix.count) return group;
    // Create, or grow by doubling (an InstancedMesh has a fixed capacity).
    const capacity = Math.max(8, needed * 2);
    const mesh = new InstancedMesh(itemGeometry(defId), ITEM_MATERIAL, capacity);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    // Instances are spread over the whole mall: the mesh's own bounding sphere
    // would be wrong, so skip culling (a few dozen meshes, cheap anyway).
    mesh.frustumCulled = false;
    if (group) {
      this.root.remove(group.mesh);
      group.mesh.dispose();
      group.mesh = mesh;
    } else {
      group = { mesh, ids: [] };
      this.groups.set(defId, group);
    }
    mesh.count = group.ids.length;
    this.root.add(mesh);
    return group;
  }

  private removeOne(id: number): void {
    const placed = this.placed.get(id);
    if (!placed) return;
    this.placed.delete(id);
    const group = this.groups.get(placed.world.item.defId);
    if (group) {
      // Swap-remove: move the last instance into the hole, O(1).
      const index = group.ids.indexOf(id);
      const last = group.ids.length - 1;
      if (index >= 0) {
        group.ids[index] = group.ids[last]!;
        group.ids.pop();
        group.mesh.count = group.ids.length;
      }
    }
    const glow = this.glowIds.indexOf(id);
    const last = this.glowIds.length - 1;
    if (glow >= 0) {
      if (glow !== last) {
        this.glowIds[glow] = this.glowIds[last]!;
        const c = new Color();
        this.beams.getColorAt(last, c);
        this.beams.setColorAt(glow, c);
        this.rings.getColorAt(last, c);
        this.rings.setColorAt(glow, c);
      }
      this.glowIds.pop();
      this.beams.count = this.rings.count = this.glowIds.length;
      for (const mesh of [this.beams, this.rings]) {
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }
  }
}

/** White texture whose transparency fades out: up the beam, or out from the ring's center. */
function gradientTexture(kind: 'beam' | 'ring'): CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const gradient =
    kind === 'beam'
      ? ctx.createLinearGradient(0, 0, 0, size)
      : ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  if (kind === 'beam') {
    gradient.addColorStop(0, 'rgba(255,255,255,0)');
    gradient.addColorStop(0.7, 'rgba(255,255,255,0.35)');
    gradient.addColorStop(1, 'rgba(255,255,255,0.8)');
  } else {
    gradient.addColorStop(0, 'rgba(255,255,255,0.7)');
    gradient.addColorStop(0.55, 'rgba(255,255,255,0.25)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
  }
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}
