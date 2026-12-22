import { getItemDef, itemWeight, type ItemInstance } from './items';

/**
 * The backpack (Section 9.1): a list of item stacks with a weight limit.
 *
 * The server owns the real inventory and runs these functions; the client gets
 * a copy after every change and only DRAWS it. The functions are pure (they
 * change only the inventory you pass in), so they are easy to test.
 */

export const BACKPACK_MAX_KG = 30;

/** Number of hotbar slots (keys 1-5). */
export const HOTBAR_SLOTS = 5;

export interface Inventory {
  /** Item stacks in the order they were picked up. */
  items: ItemInstance[];
  /** Phase 5: extra kg from equipped gear (the Case-Frame Rucksack). */
  bonusKg?: number;
}

/** Weight limit of this backpack: 30 kg plus gear bonuses. */
export function maxCarryKg(inventory: Inventory): number {
  return BACKPACK_MAX_KG + Math.max(0, inventory.bonusKg ?? 0);
}

export function createInventory(): Inventory {
  return { items: [] };
}

/** Total weight in kg, rounded to grams so 0.1 + 0.2 doesn't show as 0.30000000000000004. */
export function inventoryWeight(inventory: Inventory): number {
  let total = 0;
  for (const item of inventory.items) total += itemWeight(item);
  return Math.round(total * 1000) / 1000;
}

export function findItem(inventory: Inventory, uid: string): ItemInstance | undefined {
  return inventory.items.find((item) => item.uid === uid);
}

/** True if `item` fits under the weight limit. */
export function canCarry(inventory: Inventory, item: ItemInstance): boolean {
  return inventoryWeight(inventory) + itemWeight(item) <= maxCarryKg(inventory) + 1e-9;
}

/**
 * Adds an item, merging food into existing stacks of the same kind first
 * (Non stacks up to 5). Returns false (and changes nothing) if it's too heavy.
 */
export function addItem(inventory: Inventory, item: ItemInstance): boolean {
  if (!canCarry(inventory, item)) return false;
  const def = getItemDef(item.defId);
  let left = item.count;
  if (def?.kind === 'consumable') {
    for (const stack of inventory.items) {
      if (left <= 0) break;
      if (stack.defId !== item.defId || stack.count >= def.maxStack) continue;
      const moved = Math.min(left, def.maxStack - stack.count);
      stack.count += moved;
      left -= moved;
    }
  }
  if (left > 0) inventory.items.push({ ...item, count: left });
  return true;
}

/**
 * Takes `count` items out of the stack `uid` (dropping, eating).
 * If only part of a stack is taken, the taken part needs its own uid, so the
 * caller passes one in (`newUid`). Returns the removed items, or undefined if
 * the uid/count is invalid.
 */
export function removeItem(
  inventory: Inventory,
  uid: string,
  count: number,
  newUid: () => string,
): ItemInstance | undefined {
  const index = inventory.items.findIndex((item) => item.uid === uid);
  const stack = inventory.items[index];
  if (!stack || !Number.isInteger(count) || count < 1 || count > stack.count) return undefined;
  if (count === stack.count) {
    inventory.items.splice(index, 1);
    return stack;
  }
  stack.count -= count;
  return { ...stack, uid: newUid(), count };
}

/** How many of one food kind you carry in total (the number shown on a hotbar slot). */
export function countOf(inventory: Inventory, defId: string): number {
  let total = 0;
  for (const item of inventory.items) if (item.defId === defId) total += item.count;
  return total;
}
