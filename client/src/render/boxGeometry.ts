import { BufferAttribute, BufferGeometry, Color } from 'three';
import type { Box } from '@overclock/shared';

export interface ColoredBox extends Box {
  readonly color: string;
}

/**
 * Merges many boxes into ONE geometry ("static batching").
 *
 * Why: every separate Mesh is a "draw call", a command the CPU sends to the
 * GPU. A mall has ~1,500 boxes; 1,500 draw calls would cripple integrated
 * graphics. One geometry per material = ~12 draw calls for the whole mall.
 * The cost: merged geometry can't move, which is fine for walls and floors.
 *
 * UVs are computed from WORLD coordinates (`uvScale` meters per texture
 * repeat), so a 70 m floor and a 2 m bench show tiles/grain at the same size
 * instead of one stretched texture.
 *
 * The geometry gets two groups: group 0 = all top faces, group 1 = all other
 * faces. A Mesh can then use [topMaterial, sideMaterial], e.g. tiles on top
 * of a floor slab and plain concrete underneath (the ceiling below it).
 */
export function mergeBoxes(boxes: readonly ColoredBox[], uvScale: number): BufferGeometry {
  const faceCount = boxes.length * 6;
  const positions = new Float32Array(faceCount * 4 * 3);
  const normals = new Float32Array(faceCount * 4 * 3);
  const uvs = new Float32Array(faceCount * 4 * 2);
  const colors = new Float32Array(faceCount * 4 * 3);
  const topIndices: number[] = [];
  const sideIndices: number[] = [];
  const color = new Color();
  let vertex = 0;

  const pushFace = (
    corners: readonly (readonly [number, number, number])[],
    normal: readonly [number, number, number],
    uvAxes: readonly [0 | 1 | 2, 0 | 1 | 2],
    isTop: boolean,
  ): void => {
    const start = vertex;
    for (const corner of corners) {
      positions.set(corner, vertex * 3);
      normals.set(normal, vertex * 3);
      uvs[vertex * 2] = corner[uvAxes[0]] / uvScale;
      uvs[vertex * 2 + 1] = corner[uvAxes[1]] / uvScale;
      colors[vertex * 3] = color.r;
      colors[vertex * 3 + 1] = color.g;
      colors[vertex * 3 + 2] = color.b;
      vertex++;
    }
    // Two triangles per face, counter-clockwise when seen from outside
    // (that's how the GPU knows which side is the front).
    (isTop ? topIndices : sideIndices).push(
      start,
      start + 1,
      start + 2,
      start,
      start + 2,
      start + 3,
    );
  };

  for (const b of boxes) {
    // Color.set converts the sRGB hex into the linear values the GPU math needs.
    color.set(b.color);
    const { minX: x0, minY: y0, minZ: z0, maxX: x1, maxY: y1, maxZ: z1 } = b;
    pushFace(
      [
        [x0, y1, z0],
        [x0, y1, z1],
        [x1, y1, z1],
        [x1, y1, z0],
      ],
      [0, 1, 0],
      [0, 2],
      true,
    );
    pushFace(
      [
        [x0, y0, z0],
        [x1, y0, z0],
        [x1, y0, z1],
        [x0, y0, z1],
      ],
      [0, -1, 0],
      [0, 2],
      false,
    );
    pushFace(
      [
        [x1, y0, z0],
        [x1, y1, z0],
        [x1, y1, z1],
        [x1, y0, z1],
      ],
      [1, 0, 0],
      [2, 1],
      false,
    );
    pushFace(
      [
        [x0, y0, z0],
        [x0, y0, z1],
        [x0, y1, z1],
        [x0, y1, z0],
      ],
      [-1, 0, 0],
      [2, 1],
      false,
    );
    pushFace(
      [
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y1, z1],
        [x0, y1, z1],
      ],
      [0, 0, 1],
      [0, 1],
      false,
    );
    pushFace(
      [
        [x0, y0, z0],
        [x0, y1, z0],
        [x1, y1, z0],
        [x1, y0, z0],
      ],
      [0, 0, -1],
      [0, 1],
      false,
    );
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  // Uint32 indices: a merged mall can have more than 65,535 vertices.
  const indexArray = new Uint32Array([...topIndices, ...sideIndices]);
  geometry.setIndex(new BufferAttribute(indexArray, 1));
  geometry.addGroup(0, topIndices.length, 0);
  geometry.addGroup(topIndices.length, sideIndices.length, 1);
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  return geometry;
}
