/**
 * Geometry batching for the static mall.
 *
 * The mall has thousands of boxes (walls, shelves, steps, pillars...). One Three.js Mesh per
 * box would mean thousands of draw calls per frame, and draw calls (not triangles) are what
 * slows down laptop GPUs first. So instead every box is written as plain triangles into a
 * "bucket", one bucket per (material, floor, chunk), and each bucket becomes ONE mesh.
 *
 *  - material: everything in a bucket shares one material; per-box color is a vertex color
 *  - floor:    lets us hide whole floors the player can't see
 *  - chunk:    the mall is cut into slices along X, so the GPU can skip (frustum-cull)
 *              slices behind the camera instead of always drawing the whole mall
 *
 * Texture coordinates are "world-space": they come from the vertex position, so a tile
 * texture has the same size on a 2 m box and on a 140 m floor, with no stretching.
 */
import type { Box } from '@overclock/shared';
import * as THREE from 'three';

export type Vec3 = readonly [number, number, number];

/** Face flags for `box()`: skip faces nobody can see to save triangles. */
export const FACE = {
  NX: 1,
  PX: 2,
  NY: 4,
  PY: 8,
  NZ: 16,
  PZ: 32,
  ALL: 63,
} as const;

/** Corner index = xBit + 2·yBit + 4·zBit. Each face lists its 4 corners in order around it. */
const HEXA_FACES: readonly { flag: number; corners: readonly [number, number, number, number] }[] =
  [
    { flag: FACE.NX, corners: [0, 2, 6, 4] },
    { flag: FACE.PX, corners: [1, 3, 7, 5] },
    { flag: FACE.NY, corners: [0, 1, 5, 4] },
    { flag: FACE.PY, corners: [2, 3, 7, 6] },
    { flag: FACE.NZ, corners: [0, 1, 3, 2] },
    { flag: FACE.PZ, corners: [4, 5, 7, 6] },
  ];

/** Growable list of triangles. Plain number arrays are fast to push into. */
export class GeometryBucket {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly uvs: number[] = [];
  readonly colors: number[] = [];

  /**
   * @param uvScale meters per texture repeat for world-space UVs
   */
  constructor(private readonly uvScale: number) {}

  get vertexCount(): number {
    return this.positions.length / 3;
  }

  /** Adds one triangle; the normal comes from the winding (counter-clockwise = front). */
  triangle(a: Vec3, b: Vec3, c: Vec3, color: THREE.Color, uv?: readonly number[]): void {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz);
    if (length < 1e-12) return; // degenerate triangle: nothing to draw
    nx /= length;
    ny /= length;
    nz /= length;

    for (let i = 0; i < 3; i++) {
      const p = i === 0 ? a : i === 1 ? b : c;
      this.positions.push(p[0], p[1], p[2]);
      this.normals.push(nx, ny, nz);
      this.colors.push(color.r, color.g, color.b);
      if (uv) {
        this.uvs.push(uv[i * 2]!, uv[i * 2 + 1]!);
      } else {
        // World-space UVs: project onto the plane the face mostly lies in.
        const ax = Math.abs(nx);
        const ay = Math.abs(ny);
        const az = Math.abs(nz);
        if (ay >= ax && ay >= az) this.uvs.push(p[0] / this.uvScale, p[2] / this.uvScale);
        else if (ax >= az) this.uvs.push(p[2] / this.uvScale, p[1] / this.uvScale);
        else this.uvs.push(p[0] / this.uvScale, p[1] / this.uvScale);
      }
    }
  }

  /** Adds a quad (a→b→c→d around its edge, counter-clockwise seen from the front). */
  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, color: THREE.Color, uv?: readonly number[]): void {
    if (uv) {
      // uv holds 4 corners (a, b, c, d); split them over the two triangles.
      this.triangle(a, b, c, color, [uv[0]!, uv[1]!, uv[2]!, uv[3]!, uv[4]!, uv[5]!]);
      this.triangle(a, c, d, color, [uv[0]!, uv[1]!, uv[4]!, uv[5]!, uv[6]!, uv[7]!]);
    } else {
      this.triangle(a, b, c, color);
      this.triangle(a, c, d, color);
    }
  }

  /**
   * Adds a convex 8-cornered solid (corner index = xBit + 2·yBit + 4·zBit). Each face's
   * winding is chosen so its normal points away from the center, so callers never have to
   * think about triangle order.
   */
  hexahedron(corners: readonly Vec3[], color: THREE.Color, faces: number = FACE.ALL): void {
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const c of corners) {
      cx += c[0] / 8;
      cy += c[1] / 8;
      cz += c[2] / 8;
    }
    for (const face of HEXA_FACES) {
      if ((faces & face.flag) === 0) continue;
      const [ia, ib, ic, id] = face.corners;
      const a = corners[ia]!;
      const b = corners[ib]!;
      const c = corners[ic]!;
      const d = corners[id]!;
      // Outward check: normal of (a, b, c) vs. direction from the solid's center to the face.
      const fx = (a[0] + b[0] + c[0] + d[0]) / 4 - cx;
      const fy = (a[1] + b[1] + c[1] + d[1]) / 4 - cy;
      const fz = (a[2] + b[2] + c[2] + d[2]) / 4 - cz;
      const ux = b[0] - a[0];
      const uy = b[1] - a[1];
      const uz = b[2] - a[2];
      const vx = c[0] - a[0];
      const vy = c[1] - a[1];
      const vz = c[2] - a[2];
      const dot = (uy * vz - uz * vy) * fx + (uz * vx - ux * vz) * fy + (ux * vy - uy * vx) * fz;
      if (dot >= 0) this.quad(a, b, c, d, color);
      else this.quad(a, d, c, b, color);
    }
  }

  /** Axis-aligned box. */
  box(b: Box, color: THREE.Color, faces: number = FACE.ALL): void {
    const xs = [b.minX, b.maxX];
    const ys = [b.minY, b.maxY];
    const zs = [b.minZ, b.maxZ];
    const corners: Vec3[] = [];
    for (let i = 0; i < 8; i++) corners.push([xs[i & 1]!, ys[(i >> 1) & 1]!, zs[(i >> 2) & 1]!]);
    this.hexahedron(corners, color, faces);
  }

  /**
   * A box whose bottom and top are sloped along X: at x = x0 the box spans
   * [bottom0, top0], at x = x1 it spans [bottom1, top1]. Used for escalators.
   */
  slopedBoxX(
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    bottom0: number,
    bottom1: number,
    top0: number,
    top1: number,
    color: THREE.Color,
    faces: number = FACE.ALL,
  ): void {
    const corners: Vec3[] = [];
    for (let i = 0; i < 8; i++) {
      const xi = i & 1;
      const yi = (i >> 1) & 1;
      const zi = (i >> 2) & 1;
      const x = xi === 0 ? x0 : x1;
      const y = yi === 0 ? (xi === 0 ? bottom0 : bottom1) : xi === 0 ? top0 : top1;
      corners.push([x, y, zi === 0 ? z0 : z1]);
    }
    this.hexahedron(corners, color, faces);
  }

  /** Copies any Three.js geometry in, transformed by `matrix`, in one flat color. */
  geometry(source: THREE.BufferGeometry, matrix: THREE.Matrix4, color: THREE.Color): void {
    const geo = source.index ? source.toNonIndexed() : source;
    const pos = geo.getAttribute('position');
    const v = new THREE.Vector3();
    const points: Vec3[] = [];
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(matrix);
      points.push([v.x, v.y, v.z]);
    }
    for (let i = 0; i + 2 < points.length; i += 3) {
      this.triangle(points[i]!, points[i + 1]!, points[i + 2]!, color);
    }
    if (geo !== source) geo.dispose();
  }

  toGeometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    return geometry;
  }
}

/** Width of a chunk along X. Pieces wider than this go into the "spanning" chunk. */
const CHUNK_SIZE = 35;
const SPANNING_CHUNK = 999;

export function chunkOf(minX: number, maxX: number): number {
  if (maxX - minX > CHUNK_SIZE) return SPANNING_CHUNK;
  return Math.floor((minX + maxX) / 2 / CHUNK_SIZE);
}

/** Collects buckets keyed by material, floor and chunk. */
export class MeshBuilder<MaterialKey extends string> {
  private readonly buckets = new Map<
    string,
    { material: MaterialKey; floor: number; bucket: GeometryBucket }
  >();

  constructor(private readonly uvScales: Record<MaterialKey, number>) {}

  /** The bucket for a material on a floor, chunked by the X extent of what you'll add. */
  get(material: MaterialKey, floor: number, minX: number, maxX = minX): GeometryBucket {
    const key = `${material}|${floor}|${chunkOf(minX, maxX)}`;
    let entry = this.buckets.get(key);
    if (!entry) {
      entry = { material, floor, bucket: new GeometryBucket(this.uvScales[material]) };
      this.buckets.set(key, entry);
    }
    return entry.bucket;
  }

  /** Turns every non-empty bucket into a mesh. */
  build(materials: Record<MaterialKey, THREE.Material>): { floor: number; mesh: THREE.Mesh }[] {
    const result: { floor: number; mesh: THREE.Mesh }[] = [];
    for (const [key, { material, floor, bucket }] of this.buckets) {
      if (bucket.vertexCount === 0) continue;
      const mesh = new THREE.Mesh(bucket.toGeometry(), materials[material]);
      mesh.name = key;
      mesh.matrixAutoUpdate = false; // static: never moves, so skip per-frame matrix math
      result.push({ floor, mesh });
    }
    return result;
  }
}
