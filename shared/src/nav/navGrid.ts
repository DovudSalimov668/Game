import type { MallLayout, StairLink } from '../mallgen/types';
import type { CollisionWorld, Ramp } from '../physics/collisionWorld';
import type { Box } from '../physics/geometry';
import type { Rng } from '../rng';
import { MOVEMENT } from '../logic/movement';

/**
 * Phase 6: where robots can walk, and how they find a way there.
 *
 * THE IDEA (spec section 11: "a per-floor grid with escalator links, A*")
 *
 * 1. Lay a 1 m grid over every floor of the mall. A cell is WALKABLE when
 *    there is a floor under its center and nothing solid (shelf, wall, kiosk,
 *    bench) within 0.45 m of it at body height. We compute this once per mall
 *    from the same collision boxes the players collide with, so the robots'
 *    map can never disagree with the real walls.
 * 2. Floors are connected by LINKS: each escalator joins the cell at its
 *    bottom to the cell at its top, and so does each flight of stairs. A link
 *    is just an extra "neighbour" with a cost (its length). Robots don't use
 *    the elevators: waiting for a timetable isn't their style.
 * 3. A* searches this graph: it always expands the cell with the lowest
 *    "cost so far + straight-line guess to the goal", so it heads toward the
 *    goal first and only spreads out around obstacles. With an honest guess
 *    (never more than the real remaining cost) the path it finds is the
 *    shortest one.
 * 4. The cell-by-cell path zig-zags, so we SMOOTH it: from each corner, skip
 *    ahead to the farthest cell you can still see in a straight walkable
 *    line ("string pulling"). A robot then walks 3-6 straight lines instead
 *    of 40 tiny steps.
 *
 * Why a grid and not a navmesh? A navmesh (polygons) is what big engines use,
 * and it's better for huge open worlds. Our mall is 140 × 70 m with 5 floors:
 * that's only 49 000 cells, A* over it takes a few milliseconds, and a
 * grid is easy to build, debug (you can print it as text!) and test.
 */

export const NAV = {
  /** Cell size in metres. */
  CELL: 1,
  /** Free space a cell needs around its center (robot radius 0.35 + margin). */
  CLEARANCE: 0.45,
  /** Height of the space that must be free above the floor. */
  BODY_HEIGHT: 1.7,
  /** Default search budget: A* gives up after this many cells (unreachable goals end fast anyway). */
  MAX_EXPANSIONS: 12_000,
  /** How far to look for a walkable cell next to a point that isn't one (e.g. a player on a bench). */
  SNAP_RADIUS: 4,
} as const;

/** A point on the nav map: x, z in metres and which floor (0 = ground floor, -1 = basement). */
export interface NavPoint {
  readonly x: number;
  readonly z: number;
  readonly level: number;
}

interface NavLink {
  readonly to: number;
  readonly cost: number;
  /** Points to walk through on the way (the two ends of the escalator). */
  readonly via: readonly NavPoint[];
}

const SQRT2 = Math.SQRT2;
const NEIGHBOURS: readonly (readonly [number, number, number])[] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, SQRT2],
  [1, -1, SQRT2],
  [-1, 1, SQRT2],
  [-1, -1, SQRT2],
];

export class NavGrid {
  readonly cell = NAV.CELL;
  readonly minX: number;
  readonly minZ: number;
  readonly cols: number;
  readonly rows: number;
  /** How many floors the map has, and the number of the lowest one (-1 = the basement). */
  readonly levels: number;
  readonly minLevel: number;
  readonly floorHeight: number;
  /** 1 = walkable, per node (level, row, col). */
  readonly walkable: Uint8Array;
  /** Connected area id per node (-1 = not walkable). Different ids = no path exists. */
  readonly component: Int32Array;
  private readonly links = new Map<number, NavLink[]>();

  // Reused A* buffers: no garbage per search.
  private readonly g: Float64Array;
  private readonly cameFrom: Int32Array;
  private readonly viaLink: Int32Array;
  private readonly stamp: Uint32Array;
  private readonly closed: Uint32Array;
  private searchId = 0;
  private readonly heap = new MinHeap();
  /** Cells A* looked at in the last search (tests and the debug overlay). */
  lastExpansions = 0;

  constructor(
    minX: number,
    minZ: number,
    cols: number,
    rows: number,
    levels: number,
    floorHeight: number,
    walkable: Uint8Array,
    minLevel = 0,
  ) {
    this.minLevel = minLevel;
    this.minX = minX;
    this.minZ = minZ;
    this.cols = cols;
    this.rows = rows;
    this.levels = levels;
    this.floorHeight = floorHeight;
    this.walkable = walkable;
    const n = walkable.length;
    this.component = new Int32Array(n).fill(-1);
    this.g = new Float64Array(n);
    this.cameFrom = new Int32Array(n);
    this.viaLink = new Int32Array(n);
    this.stamp = new Uint32Array(n);
    this.closed = new Uint32Array(n);
  }

  get size(): number {
    return this.walkable.length;
  }

  /** Floor height (feet y) of a level. */
  levelY(level: number): number {
    return level * this.floorHeight;
  }

  /** The level whose floor is closest below/at `y` (a robot on an escalator counts as the nearer end). */
  levelOf(y: number): number {
    const top = this.minLevel + this.levels - 1;
    return Math.max(this.minLevel, Math.min(top, Math.round(y / this.floorHeight)));
  }

  node(level: number, col: number, row: number): number {
    return ((level - this.minLevel) * this.rows + row) * this.cols + col;
  }

  /** Node index of the cell containing (x, z), or -1 outside the grid. */
  nodeAt(level: number, x: number, z: number): number {
    const col = Math.floor((x - this.minX) / this.cell);
    const row = Math.floor((z - this.minZ) / this.cell);
    if (level < this.minLevel || level >= this.minLevel + this.levels) return -1;
    if (col < 0 || col >= this.cols || row < 0 || row >= this.rows) return -1;
    return this.node(level, col, row);
  }

  isWalkable(level: number, x: number, z: number): boolean {
    const n = this.nodeAt(level, x, z);
    return n >= 0 && this.walkable[n] === 1;
  }

  /** Center of a node's cell. */
  pointOf(node: number): NavPoint {
    const col = node % this.cols;
    const rest = (node - col) / this.cols;
    const row = rest % this.rows;
    const level = this.minLevel + (rest - row) / this.rows;
    return {
      x: this.minX + (col + 0.5) * this.cell,
      z: this.minZ + (row + 0.5) * this.cell,
      level,
    };
  }

  /** The walkable cell nearest to (x, z) on `level`, searching up to `radius` cells away. */
  nearestWalkable(level: number, x: number, z: number, radius: number = NAV.SNAP_RADIUS): number {
    const start = this.nodeAt(level, x, z);
    if (start >= 0 && this.walkable[start] === 1) return start;
    const col0 = Math.floor((x - this.minX) / this.cell);
    const row0 = Math.floor((z - this.minZ) / this.cell);
    let best = -1;
    let bestD = Infinity;
    for (let r = 1; r <= radius; r++) {
      for (let dr = -r; dr <= r; dr++) {
        for (let dc = -r; dc <= r; dc++) {
          if (Math.max(Math.abs(dr), Math.abs(dc)) !== r) continue; // ring only
          const col = col0 + dc;
          const row = row0 + dr;
          if (col < 0 || col >= this.cols || row < 0 || row >= this.rows) continue;
          const n = this.node(level, col, row);
          if (this.walkable[n] !== 1) continue;
          const p = this.pointOf(n);
          const d = (p.x - x) ** 2 + (p.z - z) ** 2;
          if (d < bestD) {
            bestD = d;
            best = n;
          }
        }
      }
      if (best >= 0) return best;
    }
    return -1;
  }

  /** Adds a two-way link (an escalator) between two nodes. */
  addLink(a: number, b: number, cost: number, viaAtoB: readonly NavPoint[]): void {
    const push = (from: number, link: NavLink) => {
      const list = this.links.get(from);
      if (list) list.push(link);
      else this.links.set(from, [link]);
    };
    push(a, { to: b, cost, via: viaAtoB });
    push(b, { to: a, cost, via: [...viaAtoB].reverse() });
  }

  get linkCount(): number {
    let n = 0;
    for (const list of this.links.values()) n += list.length;
    return n / 2;
  }

  /** Labels connected areas (flood fill through neighbours and links). Call after adding links. */
  computeComponents(): void {
    this.component.fill(-1);
    let id = 0;
    const stack: number[] = [];
    for (let start = 0; start < this.size; start++) {
      if (this.walkable[start] !== 1 || this.component[start] !== -1) continue;
      this.component[start] = id;
      stack.push(start);
      while (stack.length > 0) {
        const n = stack.pop()!;
        this.forEachNeighbour(n, (next) => {
          if (this.component[next] !== -1) return;
          this.component[next] = id;
          stack.push(next);
        });
      }
      id++;
    }
  }

  /** Can a robot reach `b` from `a` at all? (Same connected area.) */
  connected(a: number, b: number): boolean {
    return a >= 0 && b >= 0 && this.component[a] !== -1 && this.component[a] === this.component[b];
  }

  /**
   * A* from `from` to `to`. Returns smoothed waypoints (not including the
   * start), or null when there is no way (or the search budget ran out).
   */
  findPath(
    from: NavPoint,
    to: NavPoint,
    maxExpansions: number = NAV.MAX_EXPANSIONS,
  ): NavPoint[] | null {
    const start = this.nearestWalkable(from.level, from.x, from.z);
    const goal = this.nearestWalkable(to.level, to.x, to.z);
    this.lastExpansions = 0;
    if (start < 0 || goal < 0 || !this.connected(start, goal)) return null;
    if (start === goal) return [to];

    const id = ++this.searchId;
    const goalP = this.pointOf(goal);
    const heap = this.heap;
    heap.clear();
    this.stamp[start] = id;
    this.g[start] = 0;
    this.cameFrom[start] = -1;
    this.viaLink[start] = -1;
    heap.push(start, this.heuristic(start, goalP));
    let found = false;
    while (heap.size > 0) {
      const current = heap.pop();
      if (this.closed[current] === id) continue;
      this.closed[current] = id;
      if (current === goal) {
        found = true;
        break;
      }
      if (++this.lastExpansions > maxExpansions) return null;
      const gCurrent = this.g[current]!;
      this.forEachNeighbour(current, (next, cost, linkIndex) => {
        if (this.closed[next] === id) return;
        const tentative = gCurrent + cost;
        if (this.stamp[next] === id && tentative >= this.g[next]!) return;
        this.stamp[next] = id;
        this.g[next] = tentative;
        this.cameFrom[next] = current;
        this.viaLink[next] = linkIndex;
        heap.push(next, tentative + this.heuristic(next, goalP));
      });
    }
    if (!found) return null;

    // Walk back from the goal, then smooth.
    const cells: number[] = [];
    for (let n = goal; n !== -1; n = this.cameFrom[n]!) cells.push(n);
    cells.reverse();
    const path = this.smooth(cells);
    // End exactly at the asked point when it is walkable (not the cell center).
    if (this.isWalkable(to.level, to.x, to.z) && path.length > 0) path[path.length - 1] = to;
    return path;
  }

  /** True when a robot can walk in a straight line from a to b on one level. */
  lineWalkable(level: number, ax: number, az: number, bx: number, bz: number): boolean {
    const d = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.ceil(d / 0.3));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      if (!this.isWalkable(level, ax + (bx - ax) * t, az + (bz - az) * t)) return false;
    }
    return true;
  }

  /** A random walkable point, optionally within `radius` of a center. */
  randomPoint(
    rng: Pick<Rng, 'next'>,
    level: number,
    center?: { x: number; z: number },
    radius = 10,
    tries = 40,
  ): NavPoint | null {
    for (let i = 0; i < tries; i++) {
      let x: number;
      let z: number;
      if (center) {
        const a = rng.next() * Math.PI * 2;
        const r = Math.sqrt(rng.next()) * radius;
        x = center.x + Math.cos(a) * r;
        z = center.z + Math.sin(a) * r;
      } else {
        x = this.minX + rng.next() * this.cols * this.cell;
        z = this.minZ + rng.next() * this.rows * this.cell;
      }
      if (this.isWalkable(level, x, z)) return { x, z, level };
    }
    return null;
  }

  /** Text picture of one level ('#' blocked, '.' walkable, 'E' escalator link): handy for debugging. */
  toAscii(level: number): string {
    const lines: string[] = [];
    for (let row = 0; row < this.rows; row++) {
      let line = '';
      for (let col = 0; col < this.cols; col++) {
        const n = this.node(level, col, row);
        line += this.links.has(n) ? 'E' : this.walkable[n] === 1 ? '.' : '#';
      }
      lines.push(line);
    }
    return lines.join('\n');
  }

  // -------------------------------------------------------------- private ---

  private heuristic(node: number, goal: NavPoint): number {
    // Octile distance: the exact cost on an empty 8-way grid. It never
    // overestimates, so A* still finds the shortest path. (Escalator links
    // cost at least their horizontal length, so ignoring floors is honest too.)
    const p = this.pointOf(node);
    const dx = Math.abs(p.x - goal.x);
    const dz = Math.abs(p.z - goal.z);
    return Math.max(dx, dz) + (SQRT2 - 1) * Math.min(dx, dz);
  }

  private forEachNeighbour(
    node: number,
    visit: (next: number, cost: number, linkIndex: number) => void,
  ): void {
    const col = node % this.cols;
    const rest = (node - col) / this.cols;
    const row = rest % this.rows;
    const level = this.minLevel + (rest - row) / this.rows;
    for (const [dc, dr, cost] of NEIGHBOURS) {
      const c = col + dc;
      const r = row + dr;
      if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) continue;
      const next = this.node(level, c, r);
      if (this.walkable[next] !== 1) continue;
      // No corner cutting: a diagonal step needs both side cells free,
      // otherwise the robot would scrape the corner of a shelf.
      if (dc !== 0 && dr !== 0) {
        if (this.walkable[this.node(level, col + dc, row)] !== 1) continue;
        if (this.walkable[this.node(level, col, row + dr)] !== 1) continue;
      }
      visit(next, cost, -1);
    }
    const links = this.links.get(node);
    if (links) links.forEach((link, i) => visit(link.to, link.cost, i));
  }

  private smooth(cells: readonly number[]): NavPoint[] {
    const out: NavPoint[] = [];
    let anchor = this.pointOf(cells[0]!);
    let i = 1;
    while (i < cells.length) {
      const cell = cells[i]!;
      const linkIndex = this.viaLink[cell]!;
      if (linkIndex >= 0) {
        // Took an escalator: walk to its bottom (or top), ride it, step off.
        const prev = cells[i - 1]!;
        const link = this.links.get(prev)![linkIndex]!;
        out.push(...link.via);
        anchor = this.pointOf(cell);
        out.push(anchor);
        i++;
        continue;
      }
      // Find the farthest cell (before the next link) still in a straight walkable line.
      let far = i;
      for (let j = i; j < cells.length; j++) {
        if (this.viaLink[cells[j]!]! >= 0) break;
        const p = this.pointOf(cells[j]!);
        if (p.level !== anchor.level) break;
        if (!this.lineWalkable(anchor.level, anchor.x, anchor.z, p.x, p.z)) break;
        far = j;
      }
      anchor = this.pointOf(cells[far]!);
      out.push(anchor);
      i = far + 1;
    }
    return out;
  }
}

/**
 * Builds the robots' map of a mall from its collision world.
 * Takes ~30 ms; the server caches one per mall seed.
 */
export function buildNavGrid(layout: MallLayout, world: CollisionWorld): NavGrid {
  const cell = NAV.CELL;
  const minX = -layout.width / 2;
  const minZ = -layout.depth / 2;
  const cols = Math.round(layout.width / cell);
  const rows = Math.round(layout.depth / cell);
  // Walkable floors are minFloor..floors-1; the top slab is the roof.
  const levels = layout.floors - layout.minFloor;
  const walkable = new Uint8Array(levels * cols * rows);
  const scratch: Box[] = [];
  const C = NAV.CLEARANCE;

  for (let i = 0; i < levels; i++) {
    const floorY = (layout.minFloor + i) * layout.floorHeight;
    // Slopes that stand on this floor, and elevator cabins: not for walking on.
    const blockedAreas = [
      ...layout.ramps.filter(
        (r) => r.lowY < floorY + NAV.BODY_HEIGHT && r.highY > floorY + MOVEMENT.STEP_HEIGHT,
      ),
      ...layout.elevators,
    ];
    const insideRamp = (x: number, z: number): boolean =>
      blockedAreas.some(
        (r) => x > r.minX - 0.3 && x < r.maxX + 0.3 && z > r.minZ - 0.3 && z < r.maxZ + 0.3,
      );
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const x = minX + (col + 0.5) * cell;
        const z = minZ + (row + 0.5) * cell;
        if (insideRamp(x, z)) continue;
        const near = world.queryBoxes(
          { minX: x - C, minZ: z - C, maxX: x + C, maxZ: z + C },
          scratch,
        );
        let floor = false;
        let blocked = false;
        for (const b of near) {
          const touchesCenter = x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
          if (touchesCenter && Math.abs(b.maxY - floorY) < 0.05) floor = true;
          // In the body's height range and within the clearance circle?
          if (b.maxY <= floorY + MOVEMENT.STEP_HEIGHT || b.minY >= floorY + NAV.BODY_HEIGHT)
            continue;
          const nx = Math.max(b.minX, Math.min(x, b.maxX));
          const nz = Math.max(b.minZ, Math.min(z, b.maxZ));
          if ((nx - x) ** 2 + (nz - z) ** 2 < C * C) {
            blocked = true;
            break;
          }
        }
        if (floor && !blocked) walkable[(i * rows + row) * cols + col] = 1;
      }
    }
  }

  const grid = new NavGrid(
    minX,
    minZ,
    cols,
    rows,
    levels,
    layout.floorHeight,
    walkable,
    layout.minFloor,
  );
  for (const ramp of layout.ramps) if (ramp.kind !== 'stairs') linkRamp(grid, ramp);
  for (const stairs of layout.stairs) linkStairs(grid, stairs);
  grid.computeComponents();
  return grid;
}

/** Joins the cell at the bottom of an escalator to the cell at its top. */
function linkRamp(grid: NavGrid, ramp: Ramp): void {
  const asc = ramp.ascending;
  const lowLevel = grid.levelOf(ramp.lowY);
  const highLevel = grid.levelOf(ramp.highY);
  const out = 0.8; // step this far past each end
  let low: NavPoint;
  let high: NavPoint;
  let lowEnd: NavPoint;
  let highEnd: NavPoint;
  if (ramp.axis === 'x') {
    const z = (ramp.minZ + ramp.maxZ) / 2;
    const lowEdge = asc === 1 ? ramp.minX : ramp.maxX;
    const highEdge = asc === 1 ? ramp.maxX : ramp.minX;
    low = { x: lowEdge - asc * out, z, level: lowLevel };
    high = { x: highEdge + asc * out, z, level: highLevel };
    lowEnd = { x: lowEdge - asc * 0.1, z, level: lowLevel };
    highEnd = { x: highEdge + asc * 0.1, z, level: highLevel };
  } else {
    const x = (ramp.minX + ramp.maxX) / 2;
    const lowEdge = asc === 1 ? ramp.minZ : ramp.maxZ;
    const highEdge = asc === 1 ? ramp.maxZ : ramp.minZ;
    low = { x, z: lowEdge - asc * out, level: lowLevel };
    high = { x, z: highEdge + asc * out, level: highLevel };
    lowEnd = { x, z: lowEdge - asc * 0.1, level: lowLevel };
    highEnd = { x, z: highEdge + asc * 0.1, level: highLevel };
  }
  const a = grid.nearestWalkable(low.level, low.x, low.z, 2);
  const b = grid.nearestWalkable(high.level, high.x, high.z, 2);
  if (a < 0 || b < 0) return;
  const run = Math.hypot(high.x - low.x, high.z - low.z);
  const rise = ramp.highY - ramp.lowY;
  // Both ends of the lane in order, so the robot rides straight up the middle.
  grid.addLink(a, b, Math.hypot(run, rise) + 1, [low, lowEnd, highEnd, high]);
}

/** Joins the two floor landings of a stairwell (up one flight, turn, up the other). */
function linkStairs(grid: NavGrid, stairs: StairLink): void {
  const { via, fromFloor, toFloor } = stairs;
  const first = via[0]!;
  const last = via[via.length - 1]!;
  const a = grid.nearestWalkable(fromFloor, first.x, first.z, 2);
  const b = grid.nearestWalkable(toFloor, last.x, last.z, 2);
  if (a < 0 || b < 0) return;
  let length = grid.floorHeight;
  for (let i = 1; i < via.length; i++) {
    length += Math.hypot(via[i]!.x - via[i - 1]!.x, via[i]!.z - via[i - 1]!.z);
  }
  const half = via.length / 2;
  grid.addLink(
    a,
    b,
    length,
    via.map((p, i) => ({ x: p.x, z: p.z, level: i < half ? fromFloor : toFloor })),
  );
}

/** A small binary min-heap of node indices keyed by priority. */
class MinHeap {
  private nodes: number[] = [];
  private keys: number[] = [];

  get size(): number {
    return this.nodes.length;
  }

  clear(): void {
    this.nodes.length = 0;
    this.keys.length = 0;
  }

  push(node: number, key: number): void {
    const nodes = this.nodes;
    const keys = this.keys;
    let i = nodes.length;
    nodes.push(node);
    keys.push(key);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (keys[parent]! <= key) break;
      nodes[i] = nodes[parent]!;
      keys[i] = keys[parent]!;
      i = parent;
    }
    nodes[i] = node;
    keys[i] = key;
  }

  pop(): number {
    const nodes = this.nodes;
    const keys = this.keys;
    const top = nodes[0]!;
    const lastNode = nodes.pop()!;
    const lastKey = keys.pop()!;
    const n = nodes.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let smallest = i;
        let smallestKey = lastKey;
        if (l < n && keys[l]! < smallestKey) {
          smallest = l;
          smallestKey = keys[l]!;
        }
        if (r < n && keys[r]! < smallestKey) smallest = r;
        if (smallest === i) break;
        nodes[i] = nodes[smallest]!;
        keys[i] = keys[smallest]!;
        i = smallest;
      }
      nodes[i] = lastNode;
      keys[i] = lastKey;
    }
    return top;
  }
}
