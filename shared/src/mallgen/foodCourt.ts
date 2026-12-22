import { makeRect } from '../physics/geometry';
import type { Rng } from '../rng';
import type { MallBuilder } from './builder';
import { MALL } from './config';
import type { LootSpot, LootZoneId } from './types';

/**
 * Phase 8: the Central Asian food court (spec 6.2), open to the concourse of
 * floor 2 (north side): a tandoor for samsa and non, a giant kazan of plov, a
 * grill for shashlik, a lagman counter, and a chaikhana corner where you sit
 * on tapchans around a low tea table.
 */
export function buildFoodCourt(b: MallBuilder, rng: Rng): void {
  const M = MALL;
  const floor = M.FOOD_COURT_FLOOR;
  const y0 = floor * M.FLOOR_HEIGHT;
  const half = M.FOOD_COURT_HALF;
  const frontZ = M.DEPTH / 2 - M.STORE_DEPTH;
  const backZ = M.DEPTH / 2;
  b.areas.push({
    kind: 'foodcourt',
    name: 'Silk Road Food Court',
    floor,
    ...makeRect(-half, frontZ, half, backZ),
  });

  // No shop window: two columns and a big sign on the band above.
  const ceiling = y0 + M.FLOOR_HEIGHT - M.SLAB;
  const bandY = y0 + M.STOREFRONT_HEIGHT;
  b.solid(
    'storefront',
    'dark',
    '#1a1f2e',
    -half,
    bandY,
    frontZ - 0.15,
    half,
    ceiling,
    frontZ + 0.15,
  );
  for (const x of [-7, 7]) {
    b.solid(
      'pillar',
      'paint',
      '#eef1f6',
      x - 0.35,
      y0,
      frontZ - 0.35,
      x + 0.35,
      bandY,
      frontZ + 0.35,
    );
  }
  b.wayfinding.push({
    text: 'SILK ROAD FOOD COURT',
    color: '#ffb347',
    x: 0,
    y: (bandY + ceiling) / 2,
    z: frontZ - 0.17,
    width: 11,
    height: 11 / 8,
    facing: -1,
  });
  b.keepClear(floor, makeRect(-half, frontZ - 4, half, frontZ));

  const spots: Omit<LootSpot, 'id'>[] = [];
  const spot = (zone: LootZoneId, x: number, y: number, z: number): Omit<LootSpot, 'id'> => ({
    x,
    y: y0 + y,
    z,
    floor,
    zone,
    surface: 'counter',
  });

  // Counters along the back. The cooking happens behind them.
  const counterZ: [number, number] = [frontZ + 14.4, frontZ + 15.4];
  const stations: readonly {
    zone: LootZoneId;
    x0: number;
    x1: number;
    sign: string;
    spots: number;
  }[] = [
    { zone: 'tandoor', x0: -18.5, x1: -12, sign: 'TANDOOR · SAMSA · NON', spots: 4 },
    { zone: 'kazan', x0: -10.5, x1: -4.5, sign: 'PLOV CENTER', spots: 1 },
    { zone: 'grill', x0: -3, x1: 3, sign: 'SHASHLIK GRILL', spots: 2 },
    { zone: 'noodles', x0: 4.5, x1: 10.5, sign: 'LAGMAN BAR', spots: 2 },
  ];
  for (const st of stations) {
    b.solid('foodcounter', 'wood', '#b98352', st.x0, y0, counterZ[0], st.x1, y0 + 1, counterZ[1]);
    const candidates: Omit<LootSpot, 'id'>[] = [];
    for (let x = st.x0 + 0.8; x <= st.x1 - 0.7; x += 1.3) {
      candidates.push(spot(st.zone, x, 1, counterZ[0] + 0.45));
    }
    b.addLootSpots(candidates, st.spots);
    b.wayfinding.push({
      text: st.sign,
      color: '#ffb347',
      x: (st.x0 + st.x1) / 2,
      y: y0 + 2.75,
      z: counterZ[0] + 0.1,
      width: 4.4,
      height: 0.55,
      facing: -1,
    });
  }
  const cookZ = backZ - 1.9;
  for (const x of [-17, -14]) {
    b.solid(
      'tandoor',
      'concrete',
      '#c98f5a',
      x - 0.8,
      y0,
      cookZ - 0.8,
      x + 0.8,
      y0 + 1.35,
      cookZ + 0.8,
    );
  }
  b.solid('kazan', 'dark', '#2a2d33', -8.7, y0, cookZ - 1.2, -6.3, y0 + 1.15, cookZ + 1.2);
  b.solid('grill', 'metal', '#5a6270', -2.3, y0, cookZ - 0.4, 2.3, y0 + 0.95, cookZ + 0.4);
  b.solid('grill', 'metal', '#8d93a6', 5.2, y0, cookZ - 0.45, 9.8, y0 + 0.9, cookZ + 0.45);

  // Tables with a bench on both sides.
  for (const x of [-16, -11, -6, -1, 4, 9]) {
    for (const z of [frontZ + 3, frontZ + 6.6, frontZ + 10.2]) {
      if (!rng.chance(0.8)) continue;
      b.solid('table', 'wood', '#a9743f', x - 0.9, y0, z - 0.4, x + 0.9, y0 + 0.74, z + 0.4);
      for (const side of [-1, 1]) {
        const c = z + side * 0.85;
        b.solid('seat', 'wood', '#7b5630', x - 0.9, y0, c - 0.18, x + 0.9, y0 + 0.44, c + 0.18);
      }
      spots.push(spot('foodcourt', x + 0.45, 0.74, z - 0.1));
    }
  }
  b.addLootSpots(spots, 6);

  // Chaikhana: tapchans (low platforms you can step onto) with a tea table on top.
  const tea: Omit<LootSpot, 'id'>[] = [];
  for (const z of [frontZ + 4, frontZ + 8.6, frontZ + 13.2]) {
    const x = 15.6;
    b.solid('tapchan', 'wood', '#8a5a34', x - 1.6, y0, z - 1.3, x + 1.6, y0 + 0.36, z + 1.3);
    b.solid('table', 'wood', '#a9743f', x - 0.5, y0 + 0.36, z - 0.4, x + 0.5, y0 + 0.66, z + 0.4);
    tea.push(spot('chaikhana', x - 0.15, 0.66, z));
  }
  b.addLootSpots(tea, 3);
  b.wayfinding.push({
    text: 'CHAIKHANA',
    color: '#7dffb0',
    x: 15.6,
    y: y0 + 2.75,
    z: frontZ + 1.2,
    width: 3.6,
    height: 0.45,
    facing: -1,
  });

  // Warm lamps over the tables.
  for (let x = -16; x <= 16; x += 4) {
    for (const dz of [3, 8.4, 14]) {
      b.deco(
        'light',
        '#ffc27a',
        x - 0.45,
        ceiling - 0.06,
        frontZ + dz - 0.45,
        x + 0.45,
        ceiling,
        frontZ + dz + 0.45,
      );
    }
  }
}
