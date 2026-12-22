import { describe, expect, it } from 'vitest';
import { createRng } from '../rng';
import {
  addItem,
  BACKPACK_MAX_KG,
  canCarry,
  countOf,
  createInventory,
  findItem,
  inventoryWeight,
  removeItem,
} from './inventory';
import { makeConsumable, makeItem, type ConsumableDef } from './items';
import { getItemDef } from './items';

const rng = createRng('inventory');
let next = 0;
const uid = (): string => `t${next++}`;
const food = (id: string, count = 1) =>
  makeConsumable(getItemDef(id) as ConsumableDef, uid(), count);

describe('inventory', () => {
  it('adds parts as separate entries and adds up the weight', () => {
    const inv = createInventory();
    expect(addItem(inv, makeItem('gpu', rng, uid(), 3)!)).toBe(true);
    expect(addItem(inv, makeItem('gpu', rng, uid(), 2)!)).toBe(true);
    expect(inv.items).toHaveLength(2);
    expect(inventoryWeight(inv)).toBeCloseTo(2.4, 5);
  });

  it('stacks food up to maxStack and starts a new stack after that', () => {
    const inv = createInventory();
    for (let i = 0; i < 7; i++) addItem(inv, food('non'));
    expect(inv.items.map((i) => i.count)).toEqual([5, 2]);
    expect(countOf(inv, 'non')).toBe(7);
  });

  it('refuses items over the 30 kg limit and changes nothing', () => {
    const inv = createInventory();
    // Compressors weigh 7 kg: four fit (28 kg), the fifth doesn't.
    for (let i = 0; i < 4; i++)
      expect(addItem(inv, makeItem('compressor', rng, uid())!)).toBe(true);
    const fifth = makeItem('compressor', rng, uid())!;
    expect(canCarry(inv, fifth)).toBe(false);
    expect(addItem(inv, fifth)).toBe(false);
    expect(inv.items).toHaveLength(4);
    expect(inventoryWeight(inv)).toBeLessThanOrEqual(BACKPACK_MAX_KG);
  });

  it('removes a whole stack or splits off part of it with a new uid', () => {
    const inv = createInventory();
    addItem(inv, food('non', 5));
    const stackUid = inv.items[0]!.uid;
    const two = removeItem(inv, stackUid, 2, () => 'split');
    expect(two).toMatchObject({ uid: 'split', count: 2, defId: 'non' });
    expect(findItem(inv, stackUid)!.count).toBe(3);
    const rest = removeItem(inv, stackUid, 3, () => 'unused');
    expect(rest).toMatchObject({ uid: stackUid, count: 3 });
    expect(inv.items).toHaveLength(0);
  });

  it('rejects bad removals: unknown uid, zero, negative, fractional, too many', () => {
    const inv = createInventory();
    addItem(inv, food('samsa', 2));
    const id = inv.items[0]!.uid;
    for (const count of [0, -1, 1.5, 3, Number.NaN]) {
      expect(removeItem(inv, id, count, uid)).toBeUndefined();
    }
    expect(removeItem(inv, 'nope', 1, uid)).toBeUndefined();
    expect(countOf(inv, 'samsa')).toBe(2);
  });
});
