import { generateMall, MARK, type MarkPayload } from '@overclock/shared';
import { describe, expect, it } from 'vitest';
import { buildFloorMap, placeOnMap } from './floorMap';
import { clampMiddle } from './minimap';
import { markColor, markText, pickMarkTarget, placeOnScreen, type Pingable } from './marks';

const layout = generateMall('overclock');

describe('floor maps (Phase 9)', () => {
  it('show every store, workbench and elevator on the right floor', () => {
    const floors = [-1, 0, 1, 2, 3].map((f) => buildFloorMap(layout, f));
    const names = floors.flatMap((f) => f.places.map((p) => p.name));
    for (const s of layout.stores) expect(names).toContain(s.name);
    const count = (kind: string) =>
      floors.flatMap((f) => f.icons).filter((i) => i.kind === kind).length;
    expect(count('bench')).toBe(layout.workbenches.length);
    expect(count('elevator')).toBe(layout.elevators.length * 5);
    expect(count('stairs')).toBe(2 * 5);
    // Every escalator has a bottom on one map and a top on the next.
    expect(count('up')).toBe(count('down'));
    for (const f of floors) {
      expect(f.walls.length).toBeGreaterThan(20);
      for (const w of [...f.walls, ...f.furniture]) {
        expect(w.maxX).toBeGreaterThan(-71);
        expect(w.minX).toBeLessThan(71);
      }
    }
  });

  it('keep the Server Room secret until it is open', () => {
    const map = buildFloorMap(layout, -1);
    const room = map.places.find((p) => p.secret)!;
    const x = (room.minX + room.maxX) / 2;
    const z = (room.minZ + room.maxZ) / 2;
    expect(placeOnMap(map, x, z, false)).not.toBe(room.name);
    expect(placeOnMap(map, x, z, true)).toBe(room.name);
    expect(map.places.filter((p) => p.secret)).toHaveLength(1);
  });

  it('put a label in the middle of what you see of a place', () => {
    expect(clampMiddle(0, 100, 10, 20)).toBe(15);
    expect(clampMiddle(0, 10, 5, 50)).toBe(5);
    expect(clampMiddle(80, 90, 0, 20)).toBe(85);
  });
});

describe('ping targets', () => {
  const eye = { x: 0, y: 1.6, z: 0 };
  const ahead = { x: 0, y: 0, z: -1 };
  const thing = (id: number, x: number, z: number, radius = 0.4): Pingable => ({
    x,
    y: 1.6,
    z,
    radius,
    target: { kind: 'item', id },
  });

  it('prefer what is closest to the crosshair', () => {
    expect(pickMarkTarget(eye, ahead, 40, [thing(1, 0.3, -5), thing(2, 0.02, -8)])).toEqual({
      kind: 'item',
      id: 2,
    });
  });

  it('ignore things behind a wall, behind you, or off to the side', () => {
    const things = [thing(1, 0, -20), thing(2, 0, 5), thing(3, 3, -6)];
    expect(pickMarkTarget(eye, ahead, 10, things)).toMatchObject({ kind: 'spot' });
  });

  it('fall back to the spot you look at, just before the wall', () => {
    const t = pickMarkTarget(eye, ahead, 12, []);
    expect(t).toMatchObject({ kind: 'spot', x: 0, y: 1.6 });
    expect((t as { z: number }).z).toBeCloseTo(-11.95, 5);
    expect(pickMarkTarget(eye, ahead, MARK.RANGE, [])).toBeNull(); // the sky
  });

  it('are named from ids, never from text in the message', () => {
    const mark = (m: Partial<MarkPayload>): MarkPayload => ({
      id: 1,
      by: 'p1',
      kind: 'spot',
      x: 0,
      y: 0,
      z: 0,
      until: 1,
      ...m,
    });
    const name = (id: string) => ({ p1: 'Dovud', p2: 'Akbar' })[id] ?? 'someone';
    expect(markText(mark({ kind: 'item', what: 'gpu', tier: 5 }), name)).toMatch(/^Quantum .+/);
    expect(markText(mark({ kind: 'item', what: 'chocolate_milk', tier: 1 }), name)).toBe(
      'Chocolate Milk',
    );
    expect(markText(mark({ kind: 'robot', what: 'mech' }), name)).toBe('Mall Cop Mech');
    expect(markText(mark({ kind: 'player', what: 'p2' }), name)).toBe('Akbar');
    expect(markText(mark({ kind: 'item', what: '<b>x</b>' }), name)).toBe('Item');
    expect(markText(mark({ kind: 'robot', what: '__proto__' }), name)).toBe('Robot');
    expect(markColor(mark({ by: 'p1' }), () => '#123456')).toBe('#123456');
  });
});

describe('markers on the screen', () => {
  it('sit on their point when it is in view', () => {
    expect(placeOnScreen(0, 0, false, 1000, 600)).toEqual({ left: 500, top: 300, edge: false });
  });

  it('stick to the edge on the correct side otherwise', () => {
    const right = placeOnScreen(3, 0.2, false, 1000, 600);
    expect(right.edge).toBe(true);
    expect(right.left).toBeCloseTo(954, 0);
    // Behind you and to the left: the projection says "right", the marker must be left.
    const behind = placeOnScreen(0.5, 0, true, 1000, 600);
    expect(behind.edge).toBe(true);
    expect(behind.left).toBeLessThan(100);
    for (const p of [right, behind]) {
      expect(p.left).toBeGreaterThanOrEqual(45);
      expect(p.top).toBeGreaterThanOrEqual(45);
    }
  });
});
