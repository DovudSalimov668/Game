import { BufferAttribute, BufferGeometry, Matrix4, Mesh, Quaternion, Vector3 } from 'three';
import type { Material } from 'three';

/**
 * How items are put on a character (spec 10.1: "equipped armor and weapons are
 * visible"). The item models (itemModels.ts) follow two rules, because that's
 * how they lie on a shelf:
 *
 *  - weapons lie along X: the grip is at the -X end, the muzzle, blade or
 *    hammer head at the +X end;
 *  - armor and backpacks show their details on the +Z side.
 *
 * Characters face -Z. So a helmet or a chest plate has to be turned around,
 * and a weapon has to be turned until +X points away from the shoulder.
 */

type Triple = readonly [number, number, number];

/** How a weapon is held, by the kind of thing it is. */
export type Grip = 'gun' | 'melee' | 'bow';

/** Model axes X, Y, Z → directions in the forearm's space, where the hand is at -Y and "up" is -Z. */
function turn(x: Triple, y: Triple, z: Triple): Quaternion {
  const basis = new Matrix4().makeBasis(new Vector3(...x), new Vector3(...y), new Vector3(...z));
  return new Quaternion().setFromRotationMatrix(basis);
}

/** When the arm is raised to aim, the forearm's -Y points forward and its -Z points up. */
const IN_HAND: Record<Grip, Quaternion> = {
  // Muzzle forward, sights up.
  gun: turn([0, -1, 0], [0, 0, -1], [1, 0, 0]),
  // Head or blade forward, its edge down (that's the side that hits first).
  melee: turn([0, -1, 0], [1, 0, 0], [0, 0, 1]),
  // Upright, with the string on the archer's side.
  bow: turn([0, 1, 0], [-1, 0, 0], [0, 0, 1]),
};

/** Flat against the back. Guns are flat already; blades and bows lie down on a shelf. */
const ON_BACK: Record<Grip, Quaternion> = {
  gun: new Quaternion(),
  melee: turn([1, 0, 0], [0, 0, 1], [0, -1, 0]),
  bow: turn([1, 0, 0], [0, 0, 1], [0, -1, 0]),
};

/** Which part of a weapon's length is in the fist: 0 = the very end, 1 = the muzzle. */
const HOLD_AT: Record<Grip, number> = { gun: 0.25, melee: 0.12, bow: 0.04 };

/** Small things stay small: a laser pointer is not blown up to the size of a rifle. */
const MAX_WEAPON_SCALE = 1.4;

/** A weapon with the fist at the origin, pointing along the arm (-Y, away from the shoulder). */
export function weaponInHand(
  geometry: BufferGeometry,
  material: Material,
  grip: Grip,
  length: number,
): Mesh {
  return weapon(geometry, material, IN_HAND[grip], length, HOLD_AT[grip]);
}

/** A weapon lying flat on the back with its middle at the origin. Tilt its parent. */
export function weaponOnBack(
  geometry: BufferGeometry,
  material: Material,
  grip: Grip,
  length: number,
): Mesh {
  return weapon(geometry, material, ON_BACK[grip], length, 0.5);
}

function weapon(
  geometry: BufferGeometry,
  material: Material,
  rotation: Quaternion,
  length: number,
  anchor: number,
): Mesh {
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  const longest = Math.max(max.x - min.x, max.y - min.y, max.z - min.z, 0.01);
  const mesh = new Mesh(geometry, material);
  mesh.scale.setScalar(Math.min(MAX_WEAPON_SCALE, length / longest));
  mesh.quaternion.copy(rotation);
  const held = new Vector3(
    min.x + (max.x - min.x) * anchor,
    (min.y + max.y) / 2,
    (min.z + max.z) / 2,
  );
  placeAt(mesh, held, [0, 0, 0]);
  return mesh;
}

/**
 * Armor or a backpack, with the middle of its bounding box at `at` and
 * `width` meters wide. `turned` = its details face forward instead of back.
 */
export function wornMesh(
  geometry: BufferGeometry,
  material: Material,
  width: number,
  at: Triple,
  options: { turned?: boolean; squashY?: number } = {},
): Mesh {
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  const scale = width / Math.max(max.x - min.x, 0.01);
  const mesh = new Mesh(geometry, material);
  mesh.scale.set(scale, scale * (options.squashY ?? 1), scale);
  if (options.turned) mesh.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI);
  placeAt(mesh, new Vector3().addVectors(min, max).multiplyScalar(0.5), at);
  return mesh;
}

/** Moves `mesh` so that `point` (in the model's own space) ends up at `target`. */
function placeAt(mesh: Mesh, point: Vector3, target: Triple): void {
  mesh.position.set(...target).sub(point.multiply(mesh.scale).applyQuaternion(mesh.quaternion));
}

const legCache = new WeakMap<BufferGeometry, { left: BufferGeometry; right: BufferGeometry }>();

/**
 * Greaves are ONE model with two tubes, but the shins swing separately. This
 * splits the model down the middle: every triangle goes to the side it's on,
 * and each half is moved so that its tube is centered on x = 0. Split once per
 * item type and then shared, like all item shapes.
 */
export function splitLegs(geometry: BufferGeometry): {
  left: BufferGeometry;
  right: BufferGeometry;
} {
  const cached = legCache.get(geometry);
  if (cached) return cached;
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  const position = flat.getAttribute('position');
  const sides = { left: [] as number[], right: [] as number[] };
  for (let i = 0; i < position.count; i += 3) {
    const middle = position.getX(i) + position.getX(i + 1) + position.getX(i + 2);
    (middle < 0 ? sides.left : sides.right).push(i, i + 1, i + 2);
  }
  const half = (vertices: number[]): BufferGeometry => {
    const out = new BufferGeometry();
    for (const [name, attribute] of Object.entries(flat.attributes)) {
      const size = attribute.itemSize;
      const values = new Float32Array(vertices.length * size);
      vertices.forEach((from, to) => {
        for (let k = 0; k < size; k++) values[to * size + k] = attribute.getComponent(from, k);
      });
      out.setAttribute(name, new BufferAttribute(values, size));
    }
    out.computeBoundingBox();
    const { min, max } = out.boundingBox!;
    out.translate(-(min.x + max.x) / 2, 0, 0);
    out.computeBoundingBox();
    out.computeBoundingSphere();
    return out;
  };
  const result = { left: half(sides.left), right: half(sides.right) };
  legCache.set(geometry, result);
  return result;
}
