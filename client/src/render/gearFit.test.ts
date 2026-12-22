import { allItemDefs, getItemDef, weaponBehavior } from '@overclock/shared';
import { Box3, BufferGeometry, MeshBasicMaterial, Vector3, type Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { splitLegs, weaponInHand, weaponOnBack, wornMesh, type Grip } from './gearFit';
import { buildItemGeometry } from './itemModels';

const MATERIAL = new MeshBasicMaterial();
const LENGTH = 0.72;

const shapeOf = (defId: string): BufferGeometry => {
  const geometry = buildItemGeometry(getItemDef(defId)!.model);
  geometry.computeBoundingBox();
  return geometry;
};

/** Where a point of the model ends up in the space of the mesh's parent. */
function place(mesh: Mesh, x: number, y: number, z: number): Vector3 {
  mesh.updateMatrix();
  return new Vector3(x, y, z).applyMatrix4(mesh.matrix);
}

function boundsOf(mesh: Mesh): Box3 {
  mesh.updateMatrix();
  return new Box3().setFromObject(mesh, true);
}

const weapons = [...allItemDefs()]
  .filter((def) => weaponBehavior(def.id) && def.model.shape !== 'bow' && def.model.shape !== 'arm')
  .map((def) => def.id);
const gripOf = (id: string): Grip => (weaponBehavior(id)?.mode === 'melee' ? 'melee' : 'gun');

describe('weapons in the hand', () => {
  it('finds the weapons to test', () => {
    expect(weapons.length).toBeGreaterThan(12);
  });

  it.each(weapons)('%s points its business end away from the shoulder', (id) => {
    const geometry = shapeOf(id);
    const { min, max } = geometry.boundingBox!;
    const mesh = weaponInHand(geometry, MATERIAL, gripOf(id), LENGTH);
    const y = (min.y + max.y) / 2;
    const z = (min.z + max.z) / 2;
    // The arm hangs down: the shoulder is at +Y, "away" is -Y.
    const muzzle = place(mesh, max.x, y, z);
    const butt = place(mesh, min.x, y, z);
    expect(muzzle.y).toBeLessThan(-0.05);
    expect(butt.y).toBeGreaterThan(0);
    expect(-muzzle.y).toBeGreaterThan(butt.y); // most of it sticks out past the fist
    // Straight along the arm, not off to one side.
    expect(muzzle.x).toBeCloseTo(0, 5);
    expect(muzzle.z).toBeCloseTo(0, 5);
  });

  it('holds guns with the sights up when the arm is raised', () => {
    const mesh = weaponInHand(shapeOf('beam_rifle'), MATERIAL, 'gun', LENGTH);
    const top = place(mesh, 0, 0.15, 0);
    const bottom = place(mesh, 0, 0, 0);
    expect(top.z).toBeLessThan(bottom.z); // raising the arm turns -Z into "up"
  });

  it('never makes a weapon longer than asked, and keeps small ones small', () => {
    const length = (id: string) => {
      const size = boundsOf(weaponInHand(shapeOf(id), MATERIAL, gripOf(id), LENGTH));
      return size.max.y - size.min.y;
    };
    for (const id of weapons) expect(length(id), id).toBeLessThanOrEqual(LENGTH + 1e-6);
    expect(length('laser_pistol')).toBeLessThan(length('beam_rifle') * 0.6);
  });

  it('lies flat on the back, centered', () => {
    for (const id of weapons) {
      const b = boundsOf(weaponOnBack(shapeOf(id), MATERIAL, gripOf(id), 0.6));
      const center = b.getCenter(new Vector3());
      expect(center.length(), id).toBeLessThan(1e-5);
      expect(b.max.x - b.min.x, id).toBeGreaterThan(b.max.z - b.min.z);
    }
  });
});

describe('armor and packs', () => {
  it('turned: the +Z details of the model face forward (-Z)', () => {
    const geometry = shapeOf('solar_shield');
    const { min, max } = geometry.boundingBox!;
    const front = wornMesh(geometry, MATERIAL, 0.3, [0, 0, 0], { turned: true });
    expect(place(front, 0, 0, max.z).z).toBeLessThan(place(front, 0, 0, min.z).z);
    const back = wornMesh(geometry, MATERIAL, 0.3, [0, 0, 0]);
    expect(place(back, 0, 0, max.z).z).toBeGreaterThan(place(back, 0, 0, min.z).z);
  });

  it('is as wide as asked and centered where asked', () => {
    for (const id of ['pc_case_helmet', 'motherboard_plate', 'fan_jet_hover_pack']) {
      const b = boundsOf(wornMesh(shapeOf(id), MATERIAL, 0.4, [0.1, 0.2, -0.3], { turned: true }));
      const center = b.getCenter(new Vector3());
      expect(b.max.x - b.min.x, id).toBeCloseTo(0.4, 5);
      expect(center.distanceTo(new Vector3(0.1, 0.2, -0.3)), id).toBeLessThan(1e-5);
    }
  });
});

describe('splitLegs', () => {
  it('gives each leg its own tube, centered, with nothing lost', () => {
    const both = shapeOf('copper_coil_greaves');
    const { left, right } = splitLegs(both);
    const count = (g: BufferGeometry) => g.getAttribute('position').count;
    const total = both.index ? both.index.count : count(both);
    expect(count(left) + count(right)).toBe(total);
    expect(count(left)).toBe(count(right));
    const width = both.boundingBox!.max.x - both.boundingBox!.min.x;
    for (const half of [left, right]) {
      const b = half.boundingBox!;
      expect(b.max.x + b.min.x).toBeCloseTo(0, 5);
      expect(b.max.x - b.min.x).toBeLessThan(width / 2);
      expect(half.getAttribute('color').count).toBe(count(half));
    }
  });

  it('splits an item type only once (the shapes are shared by all players)', () => {
    const geometry = shapeOf('server_rack_greaves');
    expect(splitLegs(geometry)).toBe(splitLegs(geometry));
  });
});
