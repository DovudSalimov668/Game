import { describe, expect, it } from 'vitest';
import { generateMall } from '@overclock/shared';
import { buildMallDetails, flickerLevel } from './mallStyle';

describe('mall style (Phase 3.1 decoration)', () => {
  const layout = generateMall('dushanbe');
  const details = buildMallDetails(layout);

  it('is the same for every player with the same seed', () => {
    const again = buildMallDetails(generateMall('dushanbe'));
    expect(again.boxes).toEqual(details.boxes);
    expect(again.products.map((p) => p.length)).toEqual(details.products.map((p) => p.length));
    expect(again.flicker.length).toBe(details.flicker.length);
  });

  it('does not change the layout (collision stays exactly as the server has it)', () => {
    const fresh = generateMall('dushanbe');
    expect(fresh.solids).toEqual(layout.solids);
    expect(fresh.lootSpots).toEqual(layout.lootSpots);
  });

  it('stocks shelves only inside the shelf collision boxes, so loot is never hidden', () => {
    const shelves = layout.solids.filter((s) => s.kind === 'shelf');
    const all = details.products.flat();
    expect(all.length).toBeGreaterThan(500);
    for (const p of all) {
      const inside = shelves.some(
        (s) =>
          p.x - p.sx / 2 >= s.minX - 1e-6 &&
          p.x + p.sx / 2 <= s.maxX + 1e-6 &&
          p.z - p.sz / 2 >= s.minZ - 1e-6 &&
          p.z + p.sz / 2 <= s.maxZ + 1e-6 &&
          p.y + p.sy / 2 <= s.maxY + 1e-6,
      );
      expect(inside).toBe(true);
    }
  });

  it('replaces every shelf and counter with a styled version and keeps the rest', () => {
    const replaced = layout.solids.filter(
      (s) => s.kind === 'shelf' || s.kind === 'counter' || s.kind === 'workbench',
    );
    expect(details.skipSolids.size).toBe(replaced.length);
    // Only failing ceiling lights are taken out of the static decor (they're drawn animated).
    expect(details.skipDecor.size).toBe(details.flicker.length);
    expect(details.flicker.length).toBeGreaterThan(0);
  });

  it('puts a light pool on every floor that has lights, and a name board on each food stall', () => {
    expect(details.glows[0]!.length).toBeGreaterThan(50);
    expect(details.glows[1]!.length).toBeGreaterThan(50);
    const kiosks = layout.solids.filter((s) => s.kind === 'kiosk').length;
    // Two boards per food stall, plus a FUSION sign (two sides) on every workbench.
    expect(details.kioskBoards.length).toBe(kiosks * 2 + layout.workbenches.length * 2);
  });

  it('flicker is either fully on or nearly off', () => {
    for (let t = 0; t < 30; t += 0.013) {
      expect([1, 0.08]).toContain(flickerLevel(t, 4.2));
    }
  });
});
