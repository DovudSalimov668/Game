import { floorOf, type AreaKind, type MallLayout } from '@overclock/shared';

/** Where a `/tp` test cheat should put you, and where you look. */
export interface TeleportTarget {
  label: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

const NORTH = 0; // looking toward -Z
const SOUTH = Math.PI; // looking toward +Z
const WEST = Math.PI / 2;
const EAST = -Math.PI / 2;

/** Words for the big places of Phase 8. */
const AREA_WORDS: Record<string, AreaKind> = {
  food: 'foodcourt',
  foodcourt: 'foodcourt',
  parking: 'parking',
  warehouse: 'warehouse',
  mech: 'warehouse',
  janitor: 'lair',
  lair: 'lair',
  server: 'serverroom',
  serverroom: 'serverroom',
};

export const TELEPORT_HELP =
  'a store name or type, workbench, box, elevator, stairs, foodcourt, parking, warehouse, janitor, server, basement, or x y z';

/**
 * Finds the place someone typed after /tp. Only a wish: the server moves you
 * (and refuses walls), and only the host with test cheats on.
 */
export function teleportTarget(
  layout: MallLayout,
  where: string,
  from: { readonly x: number; readonly y: number; readonly z: number },
): TeleportTarget | null {
  const h = layout.floorHeight;
  const myFloor = floorOf(layout, from.y);
  const distance = (p: { x: number; y: number; z: number }) =>
    Math.hypot(p.x - from.x, (p.y - from.y) * 3, p.z - from.z);
  const nearest = <T>(items: readonly T[], at: (item: T) => { x: number; y: number; z: number }) =>
    [...items].sort((a, b) => distance(at(a)) - distance(at(b)))[0];

  if (where === 'workbench' || where === 'bench') {
    const bench = nearest(layout.workbenches, (b) => ({ x: b.x, y: b.minY, z: b.z }));
    if (!bench) return null;
    const front = bench.z > 0 ? bench.minZ - 0.7 : bench.maxZ + 0.7;
    const yaw = bench.z > 0 ? SOUTH : NORTH;
    return { label: 'a workbench', x: bench.x, y: bench.minY, z: front, yaw, pitch: -0.35 };
  }
  if (where === 'box') {
    const middle = (b: (typeof layout.sealedBoxes)[number]) => ({
      x: (b.minX + b.maxX) / 2,
      y: b.minY,
      z: (b.minZ + b.maxZ) / 2,
    });
    // In stores the free side is toward the shelves; in the basement either works.
    const box = nearest(layout.sealedBoxes, middle);
    if (!box) return null;
    const m = middle(box);
    const inward = box.floor < 0 ? (m.z > 0 ? -1 : 1) : m.z > 0 ? 1 : -1;
    const z = inward > 0 ? box.maxZ + 0.7 : box.minZ - 0.7;
    return {
      label: 'a sealed box',
      x: m.x,
      y: m.y,
      z,
      yaw: inward > 0 ? NORTH : SOUTH,
      pitch: -0.5,
    };
  }
  if (where === 'elevator') {
    const e = nearest(layout.elevators, (x) => ({ x: x.minX, y: from.y, z: x.minZ }))!;
    const z = (e.doorSide === 1 ? e.maxZ : e.minZ) + e.doorSide * 2;
    const yaw = e.doorSide === 1 ? NORTH : SOUTH;
    return { label: 'an elevator', x: (e.minX + e.maxX) / 2, y: myFloor * h, z, yaw, pitch: 0 };
  }
  if (where === 'stairs') {
    const s = layout.stairs[0]!.via[0]!;
    const inside = Math.sign(-s.x) * 4.5;
    return { label: 'the stairs', x: s.x + inside, y: myFloor * h, z: s.z, yaw: WEST, pitch: 0 };
  }
  if (where === 'basement') {
    return { label: 'the basement', x: -50, y: layout.minFloor * h, z: 3, yaw: EAST, pitch: 0 };
  }
  const kind = AREA_WORDS[where];
  if (kind) {
    const area = layout.areas.find((a) => a.kind === kind)!;
    const y = area.floor * h;
    const label = area.name;
    const x = (area.minX + area.maxX) / 2;
    switch (kind) {
      case 'foodcourt':
        return { label, x: 1.6, y, z: area.minZ + 1.2, yaw: SOUTH, pitch: -0.1 };
      case 'lair':
        return { label, x, y, z: area.minZ + 1.5, yaw: SOUTH, pitch: 0 };
      case 'serverroom': {
        // In front of its secret door: you still need the keycard.
        const d = layout.secretDoor;
        return { label, x: d.minX - 1, y, z: (d.minZ + d.maxZ) / 2, yaw: EAST, pitch: 0 };
      }
      case 'warehouse':
        return { label, x: 24, y, z: 1, yaw: EAST, pitch: 0 };
      case 'parking':
        return { label, x: -45, y, z: -5, yaw: NORTH, pitch: 0 };
    }
  }
  if (!where) return null;
  const matches = layout.stores.filter(
    (s) => s.name.toLowerCase().includes(where) || s.zone.includes(where),
  );
  matches.sort((a, b) => Math.abs(a.floor - myFloor) - Math.abs(b.floor - myFloor));
  const store = matches[0];
  if (!store) return null;
  // Just inside the door, in the aisle that leads straight back.
  const north = store.side === 'north';
  return {
    label: store.name,
    x: (store.doorMinX + store.doorMaxX) / 2,
    y: store.floor * h,
    z: north ? store.minZ + 4 : store.maxZ - 4,
    yaw: north ? SOUTH : NORTH,
    pitch: -0.15,
  };
}
