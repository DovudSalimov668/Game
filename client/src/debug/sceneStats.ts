import { InstancedMesh, Mesh, type Object3D } from 'three';

/**
 * Phase 9 performance pass: which parts of the scene cost how many triangles
 * and draw calls? `overclockDebug.scene()` in the console (with ?debug in the
 * URL). It counts everything switched on, also what's outside the view.
 */
export function countTriangles(
  root: Object3D,
): { name: string; calls: number; triangles: number }[] {
  const totals = new Map<string, { calls: number; triangles: number }>();
  const visit = (object: Object3D, group: string): void => {
    if (!object.visible) return;
    const name = object.name ? object.name.replace(/[@:-]-?\w*\d.*$/, '') : group;
    if (object instanceof Mesh) {
      const { index, attributes } = object.geometry;
      const corners = index ? index.count : (attributes.position?.count ?? 0);
      const copies = object instanceof InstancedMesh ? object.count : 1;
      const entry = totals.get(name) ?? { calls: 0, triangles: 0 };
      entry.calls += Array.isArray(object.material) ? object.material.length : 1;
      entry.triangles += Math.round((corners / 3) * copies);
      totals.set(name, entry);
    }
    for (const child of object.children) visit(child, name);
  };
  visit(root, 'scene');
  return [...totals]
    .map(([name, entry]) => ({ name, ...entry }))
    .sort((a, b) => b.triangles - a.triangles);
}
