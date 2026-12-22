import {
  CanvasTexture,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
} from 'three';

const MAX = 80;

/**
 * Phase 9: the "Medium" shadows: a soft dark spot under everyone's feet. It
 * can't show a shape, but it does the most important job of a shadow: you see
 * where someone stands, and how high they jump. All spots together are one
 * draw call, instead of drawing the mall a second time.
 */
export class BlobShadows {
  readonly mesh: InstancedMesh;
  enabled = true;
  private count = 0;
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly scale = new Vector3();
  private readonly turn = new Quaternion();

  constructor() {
    this.mesh = new InstancedMesh(
      new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({
        map: spotTexture(),
        color: '#000000',
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      }),
      MAX,
    );
    this.mesh.name = 'blob-shadows';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.count = 0;
  }

  /** Start of a frame. */
  begin(): void {
    this.count = 0;
  }

  /**
   * A spot of `radius` on the floor at `groundY`, for something whose feet are
   * at `feetY`: the higher it is, the smaller the spot.
   */
  add(x: number, groundY: number, z: number, radius: number, feetY = groundY): void {
    const height = Math.max(0, feetY - groundY);
    if (!this.enabled || this.count >= MAX || height > 5) return;
    const size = radius * 2 * Math.max(0.35, 1 - height * 0.22);
    this.position.set(x, groundY + 0.015, z);
    this.scale.set(size, 1, size);
    this.matrix.compose(this.position, this.turn, this.scale);
    this.mesh.setMatrixAt(this.count++, this.matrix);
  }

  end(): void {
    this.mesh.visible = this.count > 0;
    this.mesh.count = this.count;
    if (this.count > 0) this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Black in the middle, fading out: the alpha channel is the shadow. */
function spotTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(32, 32, 4, 32, 32, 31);
  gradient.addColorStop(0, 'rgba(255,255,255,0.6)');
  gradient.addColorStop(0.6, 'rgba(255,255,255,0.3)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  return new CanvasTexture(canvas);
}
