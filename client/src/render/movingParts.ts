import { ELEVATOR, elevatorState, type ElevatorState, type MallLayout } from '@overclock/shared';
import {
  BoxGeometry,
  CanvasTexture,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  Vector3,
  type Material,
} from 'three';

/**
 * Phase 8: everything in the mall that moves: elevator cabins and doors, the
 * secret door, and the lids of the sealed boxes.
 *
 * Elevators are drawn from the synced server clock with the same function the
 * collision code uses (elevatorState), so the floor you see is the floor you
 * stand on. Doors and lids are InstancedMeshes: one draw call for all of them.
 */

const LID = { height: 0.1, openAngle: -1.9 } as const;
const E = ELEVATOR;

interface Cabin {
  readonly group: Group;
  readonly display: FloorDisplay;
  readonly state: ElevatorState;
}

export class MovingParts {
  readonly root = new Group();
  private readonly cabins: Cabin[] = [];
  private readonly doors: InstancedMesh;
  private readonly secretDoor: Mesh;
  private readonly secretLed: MeshBasicMaterial;
  private readonly lids: InstancedMesh;
  /** 0 = closed, 1 = open, per box: lids swing open instead of jumping. */
  private readonly lidOpen: Float32Array;
  private secretOpen = 0;
  private readonly owned: { dispose(): void }[] = [];

  constructor(private readonly layout: MallLayout) {
    const metal = this.own(new MeshLambertMaterial({ color: '#aeb6c6' }));
    const dark = this.own(new MeshLambertMaterial({ color: '#2a2f3c' }));
    const lamp = this.own(new MeshBasicMaterial({ color: '#fff3d6', toneMapped: false }));
    const wood = this.own(new MeshLambertMaterial({ color: '#99693d' }));
    const doorMaterial = this.own(
      new MeshLambertMaterial({ color: '#8fc4e8', transparent: true, opacity: 0.55 }),
    );

    for (const e of layout.elevators) {
      const group = new Group();
      const plate = (w: number, h: number, d: number, y: number, material: Material, z = 0) => {
        const mesh = new Mesh(this.own(new BoxGeometry(w, h, d)), material);
        mesh.position.set(0, y, z);
        group.add(mesh);
      };
      const size = E.CABIN - 0.04;
      // A hair above the walkable height, so it never flickers against the slab.
      plate(size, E.PLATFORM, size, 0.008 - E.PLATFORM / 2, dark);
      plate(size, 0.12, size, 2.66, dark);
      plate(1.4, 0.03, 1.4, 2.585, lamp);
      // Corner posts and a handrail along the back.
      for (const x of [-1, 1]) {
        for (const z of [-1, 1]) {
          const post = new Mesh(this.own(new BoxGeometry(0.08, 2.6, 0.08)), metal);
          post.position.set((x * (size - 0.1)) / 2, 1.3, (z * (size - 0.1)) / 2);
          group.add(post);
        }
      }
      plate(size - 0.2, 0.06, 0.06, 1, metal, (-e.doorSide * (size - 0.2)) / 2);
      const display = new FloorDisplay();
      this.owned.push(display);
      // Inside the cabin, over the door, readable from inside.
      const panel = new Mesh(this.own(new PlaneGeometry(0.9, 0.3)), display.material);
      panel.position.set(0, 2.38, (e.doorSide * (size - 0.02)) / 2);
      panel.rotation.y = e.doorSide === 1 ? Math.PI : 0;
      group.add(panel);
      // And outside, over the door of every floor.
      const outside = this.own(new PlaneGeometry(0.9, 0.3));
      for (let floor = e.minFloor; floor <= e.maxFloor; floor++) {
        const sign = new Mesh(outside, display.material);
        const front = e.doorSide === 1 ? e.maxZ + E.WALL : e.minZ - E.WALL;
        sign.position.set(
          (e.minX + e.maxX) / 2,
          floor * layout.floorHeight + E.DOOR_HEIGHT + 0.25,
          front + e.doorSide * 0.012,
        );
        if (e.doorSide === -1) sign.rotation.y = Math.PI;
        this.root.add(sign);
      }
      group.position.set((e.minX + e.maxX) / 2, 0, (e.minZ + e.maxZ) / 2);
      this.root.add(group);
      this.cabins.push({ group, display, state: { y: 0, floor: 0, open: 0, next: 0 } });
    }

    // Two sliding leaves per door.
    const floors = layout.floors - layout.minFloor;
    this.doors = new InstancedMesh(
      this.own(new BoxGeometry(1, 1, 1)),
      doorMaterial,
      layout.elevators.length * floors * 2,
    );
    this.doors.renderOrder = 1;
    this.doors.frustumCulled = false;
    this.root.add(this.doors);

    // The secret door looks like the wall around it, except for a small red light.
    const d = layout.secretDoor;
    this.secretDoor = new Mesh(
      this.own(new BoxGeometry(d.maxX - d.minX + 0.01, d.maxY - d.minY, d.maxZ - d.minZ)),
      this.own(new MeshLambertMaterial({ color: '#666d80' })),
    );
    this.secretLed = this.own(new MeshBasicMaterial({ color: '#ff2a2a', toneMapped: false }));
    const led = new Mesh(this.own(new BoxGeometry(0.03, 0.05, 0.05)), this.secretLed);
    led.position.set(-(d.maxX - d.minX) / 2 - 0.02, 0.1, 0.8);
    const reader = new Mesh(this.own(new BoxGeometry(0.03, 0.22, 0.14)), dark);
    reader.position.set(-(d.maxX - d.minX) / 2 - 0.01, -0.06, 0.8);
    this.secretDoor.add(led, reader);
    this.root.add(this.secretDoor);

    const box = layout.sealedBoxes[0];
    const w = box ? box.maxX - box.minX : 1;
    const depth = box ? box.maxZ - box.minZ : 1;
    // The hinge (the lid's origin) is on its back edge.
    const lidGeometry = this.own(
      new BoxGeometry(w + 0.04, LID.height, depth + 0.04).translate(0, LID.height / 2, depth / 2),
    );
    this.lids = new InstancedMesh(lidGeometry, wood, Math.max(1, layout.sealedBoxes.length));
    this.lids.frustumCulled = false;
    this.lidOpen = new Float32Array(layout.sealedBoxes.length).fill(-1);
    this.root.add(this.lids);
  }

  /** Moves everything to where it is at `serverNow`. Cheap: a handful of matrices. */
  update(
    serverNow: number,
    dt: number,
    opened: ReadonlySet<number>,
    serverRoomOpen: boolean,
  ): void {
    const { layout } = this;
    const h = layout.floorHeight;
    let i = 0;
    layout.elevators.forEach((e, k) => {
      const cabin = this.cabins[k]!;
      const s = elevatorState(e, serverNow, h, cabin.state);
      cabin.group.position.y = s.y;
      const showing = s.floor ?? Math.round(s.y / h);
      const going = s.next * h > s.y + 0.01 ? '▲' : '▼';
      cabin.display.show(`${going} ${showing < 0 ? 'B' : showing === 0 ? 'G' : showing}`);
      const z = e.doorSide === 1 ? e.maxZ + E.WALL / 2 : e.minZ - E.WALL / 2;
      const leaf = E.DOOR_WIDTH / 2;
      for (let floor = e.minFloor; floor <= e.maxFloor; floor++) {
        const open = s.floor === floor ? s.open : 0;
        for (const side of [-1, 1]) {
          const width = leaf * (1 - open * 0.94);
          // Each leaf shrinks toward its own side: it slides behind the post.
          const x = (e.doorMinX + e.doorMaxX) / 2 + side * (leaf - width / 2);
          SCRATCH.position.set(x, floor * h + E.DOOR_HEIGHT / 2, z);
          SCRATCH.scale.set(width, E.DOOR_HEIGHT, 0.05);
          this.doors.setMatrixAt(
            i++,
            SCRATCH.matrix.compose(SCRATCH.position, IDENTITY, SCRATCH.scale),
          );
        }
      }
    });
    this.doors.instanceMatrix.needsUpdate = true;

    this.secretOpen = approach(this.secretOpen, serverRoomOpen ? 1 : 0, dt * 0.8);
    const d = layout.secretDoor;
    this.secretDoor.position.set(
      (d.minX + d.maxX) / 2,
      (d.minY + d.maxY) / 2,
      (d.minZ + d.maxZ) / 2 + this.secretOpen * (d.maxZ - d.minZ - 0.05),
    );
    this.secretLed.color.set(
      serverRoomOpen ? '#3cff7a' : Math.sin(serverNow / 300) > 0.6 ? '#ff2a2a' : '#4a0808',
    );

    let changed = false;
    layout.sealedBoxes.forEach((box, k) => {
      const target = opened.has(box.id) ? 1 : 0;
      const before = this.lidOpen[k]!;
      const now = before < 0 ? target : approach(before, target, dt * 3);
      if (now === before) return;
      this.lidOpen[k] = now;
      changed = true;
      SCRATCH.position.set((box.minX + box.maxX) / 2, box.maxY - LID.height, box.minZ - 0.02);
      SCRATCH.quaternion.setFromAxisAngle(X_AXIS, LID.openAngle * now);
      SCRATCH.matrix.compose(SCRATCH.position, SCRATCH.quaternion, ONE);
      this.lids.setMatrixAt(k, SCRATCH.matrix);
    });
    if (changed) this.lids.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.doors.dispose();
    this.lids.dispose();
    for (const thing of this.owned) thing.dispose();
  }

  private own<T extends { dispose(): void }>(thing: T): T {
    this.owned.push(thing);
    return thing;
  }
}

const IDENTITY = new Quaternion();
const ONE = new Vector3(1, 1, 1);
const X_AXIS = new Vector3(1, 0, 0);
const SCRATCH = {
  matrix: new Matrix4(),
  position: new Vector3(),
  scale: new Vector3(),
  quaternion: new Quaternion(),
};

function approach(value: number, target: number, step: number): number {
  return value < target ? Math.min(target, value + step) : Math.max(target, value - step);
}

/** A small orange "▲ 2" display. Redrawn only when the text changes. */
class FloorDisplay {
  readonly material: MeshBasicMaterial;
  private readonly texture: CanvasTexture;
  private readonly ctx: CanvasRenderingContext2D;
  private text = '';

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = 192;
    canvas.height = 64;
    this.ctx = canvas.getContext('2d')!;
    this.texture = new CanvasTexture(canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.material = new MeshBasicMaterial({ map: this.texture, toneMapped: false });
  }

  show(text: string): void {
    if (text === this.text) return;
    this.text = text;
    const { ctx } = this;
    ctx.fillStyle = '#0a0d16';
    ctx.fillRect(0, 0, 192, 64);
    ctx.fillStyle = '#ffb347';
    ctx.font = '800 46px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 96, 35);
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.material.dispose();
    this.texture.dispose();
  }
}
