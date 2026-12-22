import { generateMall } from '@overclock/shared';
import { describe, expect, it } from 'vitest';
import { slotAt, slotCount, slotOfFloor } from './floorSlots';

describe('floor slots', () => {
  const layout = generateMall('overclock');
  it('has the basement first and the roof last', () => {
    expect(slotCount(layout)).toBe(6);
    expect(slotOfFloor(layout, -1)).toBe(0);
    expect(slotOfFloor(layout, 0)).toBe(1);
    expect(slotAt(layout, -5)).toBe(0);
    expect(slotAt(layout, -0.4)).toBe(0);
    expect(slotAt(layout, 0)).toBe(1);
    expect(slotAt(layout, 9.995)).toBe(3);
    expect(slotAt(layout, 20)).toBe(5);
  });
  it('clamps boxes outside the building to the nearest slot', () => {
    expect(slotAt(layout, -20)).toBe(0);
    expect(slotAt(layout, 60)).toBe(5);
  });
});
