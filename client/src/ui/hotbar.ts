import {
  countOf,
  getItemDef,
  HOTBAR_SLOTS,
  rarityOf,
  type Inventory,
  type ItemInstance,
} from '@overclock/shared';
import type { ItemIcons } from '../render/itemIcons';
import { el } from './dom';

const STORAGE_KEY = 'overclock.hotbar';

/**
 * The 5 hotbar slots (keys 1-5) for food and drinks (Section 9.1).
 *
 * A slot remembers an item TYPE ("chocolate_milk"), not one exact stack, and
 * shows how many of that type you carry. Press 3 and you drink one of them,
 * whichever stack it comes from. This is only a UI shortcut, so it lives in
 * the browser (saved in localStorage): the server never needs to know.
 *
 * The same slots are drawn twice: on the HUD, and inside the inventory panel
 * where you can drag food onto them.
 */
export class Hotbar {
  readonly slots: (string | null)[];
  selected = 0;
  private items: ItemInstance[] = [];
  private usingDefId: string | null = null;
  private readonly views: HTMLElement[][] = [];

  constructor(
    private readonly icons: ItemIcons,
    containers: HTMLElement[],
    private readonly onSlotDrop: (slot: number, uid: string) => void,
  ) {
    this.slots = loadSlots();
    for (const container of containers) {
      const cells: HTMLElement[] = [];
      for (let i = 0; i < HOTBAR_SLOTS; i++) {
        const cell = el('div', 'slot hotbar-slot');
        cell.dataset.slot = String(i);
        cell.addEventListener('dragover', (event) => {
          event.preventDefault();
          cell.classList.add('drag-over');
        });
        cell.addEventListener('dragleave', () => cell.classList.remove('drag-over'));
        cell.addEventListener('drop', (event) => {
          event.preventDefault();
          event.stopPropagation();
          cell.classList.remove('drag-over');
          const uid = event.dataTransfer?.getData('text/plain');
          if (uid) this.onSlotDrop(i, uid);
        });
        // Right-click a slot to clear it.
        cell.addEventListener('contextmenu', (event) => {
          event.preventDefault();
          this.assign(i, null);
        });
        container.append(cell);
        cells.push(cell);
      }
      this.views.push(cells);
    }
    this.render();
  }

  /** New backpack contents: update counts, and put newly found food on a free slot. */
  setItems(items: ItemInstance[]): void {
    this.items = items;
    const inventory: Inventory = { items };
    for (const item of items) {
      if (getItemDef(item.defId)?.kind !== 'consumable' || this.slots.includes(item.defId))
        continue;
      // First empty slot, or else a slot whose food you've run out of.
      let slot = this.slots.indexOf(null);
      if (slot < 0) slot = this.slots.findIndex((d) => d !== null && countOf(inventory, d) === 0);
      if (slot >= 0) this.slots[slot] = item.defId;
    }
    saveSlots(this.slots);
    this.render();
  }

  /** Puts a food type on a slot (or clears it). Parts can't go on the hotbar. */
  assign(slot: number, defId: string | null): boolean {
    if (defId !== null && getItemDef(defId)?.kind !== 'consumable') return false;
    const existing = defId === null ? -1 : this.slots.indexOf(defId);
    if (existing >= 0) this.slots[existing] = null; // one slot per food type
    this.slots[slot] = defId;
    saveSlots(this.slots);
    this.render();
    return true;
  }

  select(slot: number): void {
    this.selected = slot;
    this.render();
  }

  /** The first stack of the slot's food type, if you have any. */
  stackFor(slot: number): ItemInstance | undefined {
    const defId = this.slots[slot];
    return defId ? this.items.find((item) => item.defId === defId) : undefined;
  }

  setUsing(defId: string | null): void {
    if (defId === this.usingDefId) return;
    this.usingDefId = defId;
    this.render();
  }

  private render(): void {
    const inventory: Inventory = { items: this.items };
    for (const cells of this.views) {
      cells.forEach((cell, i) => {
        cell.replaceChildren();
        const defId = this.slots[i] ?? null;
        cell.classList.toggle('selected', i === this.selected);
        cell.classList.toggle('using', defId !== null && defId === this.usingDefId);
        cell.append(el('span', 'slot-key', String(i + 1)));
        if (!defId) {
          cell.classList.remove('empty-count');
          cell.style.removeProperty('--rarity');
          cell.title = 'Drag food here';
          return;
        }
        const def = getItemDef(defId);
        const count = countOf(inventory, defId);
        const img = el('img', 'slot-icon');
        img.src = this.icons.get(defId);
        img.alt = def?.name ?? defId;
        img.draggable = false;
        cell.append(img);
        cell.append(el('span', 'slot-count', String(count)));
        cell.classList.toggle('empty-count', count === 0);
        if (def?.kind === 'consumable')
          cell.style.setProperty('--rarity', rarityOf(def.tier).color);
        cell.title = `${def?.name ?? defId} (${count}) · press ${i + 1} to use · right-click to clear`;
      });
    }
  }
}

function loadSlots(): (string | null)[] {
  const slots: (string | null)[] = Array.from({ length: HOTBAR_SLOTS }, () => null);
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as unknown;
    if (Array.isArray(saved)) {
      saved.slice(0, HOTBAR_SLOTS).forEach((value, i) => {
        // Only accept ids of real food: localStorage is user-editable too.
        if (typeof value === 'string' && getItemDef(value)?.kind === 'consumable') slots[i] = value;
      });
    }
  } catch {
    // Broken JSON in storage: start with an empty hotbar.
  }
  return slots;
}

function saveSlots(slots: (string | null)[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(slots));
  } catch {
    // Private mode / storage full: the hotbar just won't be remembered.
  }
}
