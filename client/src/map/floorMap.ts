import {
  floorLabel,
  STORE_ZONES,
  type AreaKind,
  type MallLayout,
  type Rect,
  type SolidKind,
} from '@overclock/shared';

/**
 * Phase 9: one floor of the mall as a flat drawing. Pure data computed from
 * the layout every browser already has: the map needs no network messages.
 *
 * Map directions: x goes right, z goes down. When you look along -Z (yaw 0)
 * you look up on the map.
 */
export interface MapPlace extends Rect {
  readonly name: string;
  readonly color: string;
  /** The hidden Server Room: drawn as solid wall until someone opens it. */
  readonly secret: boolean;
}

export type MapIconKind = 'bench' | 'elevator' | 'stairs' | 'up' | 'down';

export interface MapIcon {
  readonly kind: MapIconKind;
  readonly x: number;
  readonly z: number;
  /** Escalators: which way the moving steps point, as an angle on the map (0 = right). */
  readonly angle: number;
}

export interface FloorMap {
  readonly floor: number;
  readonly label: string;
  readonly places: readonly MapPlace[];
  readonly walls: readonly Rect[];
  readonly furniture: readonly Rect[];
  /** Openings in the floor: the atrium and the escalator wells. */
  readonly holes: readonly Rect[];
  readonly escalators: readonly Rect[];
  readonly icons: readonly MapIcon[];
}

const WALLS: ReadonlySet<SolidKind> = new Set(['wall', 'storefront', 'glass', 'pillar', 'shaft']);
const NOT_FURNITURE: ReadonlySet<SolidKind> = new Set(['slab', 'rail', 'escalator', 'stairs']);

const AREA_COLOR: Record<AreaKind, string> = {
  foodcourt: '#ffb347',
  parking: '#8b95b5',
  warehouse: '#ff922b',
  lair: '#51cf66',
  serverroom: '#4fd1ff',
};

export function buildFloorMap(layout: MallLayout, floor: number): FloorMap {
  const base = floor * layout.floorHeight;
  const here = (y: number) => Math.abs(y - base) < 0.5;
  // A cut through the building at chest height, like an architect's plan.
  const cut = base + 1.1;
  const solids = layout.solids.filter((s) => s.minY < cut && s.maxY > base + 0.35);
  const walls = solids.filter((s) => WALLS.has(s.kind) && s.maxY > cut);
  const furniture = solids.filter(
    (s) => !WALLS.has(s.kind) && !NOT_FURNITURE.has(s.kind) && !s.hidden,
  );

  const places: MapPlace[] = [
    ...layout.areas
      .filter((a) => a.floor === floor)
      .map((a) => ({
        ...rect(a),
        name: a.name,
        color: AREA_COLOR[a.kind],
        secret: a.kind === 'serverroom',
      }))
      // Big areas first, so the rooms inside them are drawn on top.
      .sort((a, b) => size(b) - size(a)),
    ...layout.stores
      .filter((s) => s.floor === floor)
      .map((s) => ({
        ...rect(s),
        name: s.name,
        color: STORE_ZONES.find((z) => z.id === s.zone)?.neon ?? '#ffffff',
        secret: false,
      })),
  ];

  const icons: MapIcon[] = [];
  const holes: Rect[] = [];
  const escalators: Rect[] = [];
  if (floor > 0) holes.push(rect(layout.atrium));
  for (const ramp of layout.ramps) {
    const up = here(ramp.lowY);
    if (!up && !here(ramp.highY)) continue;
    if (ramp.kind === 'stairs') continue;
    escalators.push(rect(ramp));
    if (!up) holes.push(rect(ramp));
    // The arrow points where you walk: uphill from below, downhill from above.
    const uphill = ramp.ascending === 1 ? 0 : Math.PI;
    icons.push({
      kind: up ? 'up' : 'down',
      x: (ramp.minX + ramp.maxX) / 2,
      z: (ramp.minZ + ramp.maxZ) / 2,
      angle: (up ? uphill : uphill + Math.PI) + (ramp.axis === 'x' ? 0 : Math.PI / 2),
    });
  }
  for (const e of layout.elevators) {
    if (floor < e.minFloor || floor > e.maxFloor) continue;
    icons.push({ kind: 'elevator', x: mid(e.minX, e.maxX), z: mid(e.minZ, e.maxZ), angle: 0 });
  }
  // A stairwell appears once per floor, wherever a flight starts or ends there.
  const wells = new Set<string>();
  for (const s of layout.stairs) {
    if (s.fromFloor !== floor && s.toFloor !== floor) continue;
    const x = mid(...minMax(s.via.map((p) => p.x)));
    const z = mid(...minMax(s.via.map((p) => p.z)));
    const key = x < 0 ? 'west' : 'east';
    if (wells.has(key)) continue;
    wells.add(key);
    icons.push({ kind: 'stairs', x, z, angle: 0 });
  }
  for (const b of layout.workbenches)
    if (b.floor === floor) icons.push({ kind: 'bench', x: b.x, z: b.z, angle: 0 });

  return {
    floor,
    label: floorLabel(floor),
    places,
    walls: walls.map(rect),
    furniture: furniture.map(rect),
    holes,
    escalators,
    icons,
  };
}

/** Which place on this floor is at a point? The smallest one wins. Secret rooms only when known. */
export function placeOnMap(
  map: FloorMap,
  x: number,
  z: number,
  secretKnown: boolean,
): string | null {
  const inside = map.places.filter(
    (p) => (secretKnown || !p.secret) && x > p.minX && x < p.maxX && z > p.minZ && z < p.maxZ,
  );
  return inside.at(-1)?.name ?? null;
}

const rect = ({ minX, maxX, minZ, maxZ }: Rect): Rect => ({ minX, maxX, minZ, maxZ });
const size = (r: Rect) => (r.maxX - r.minX) * (r.maxZ - r.minZ);
const mid = (a: number, b: number) => (a + b) / 2;
const minMax = (values: readonly number[]): [number, number] => [
  Math.min(...values),
  Math.max(...values),
];
