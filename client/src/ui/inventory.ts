import {
  autoSlotFor,
  EQUIP_SLOTS,
  equipSlotsFor,
  getItemDef,
  isEquipSlot,
  itemDisplayName,
  SLOT_LABELS,
  type EquipSlot,
  type Equipment,
  type InventoryPayload,
  type ItemInstance,
} from '@overclock/shared';
import type { ItemIcons } from '../render/itemIcons';
import { byId, el } from './dom';
import { fillItemTooltip, itemColor } from './itemTooltip';

type SortMode = 'newest' | 'type' | 'tier';

const COLUMNS = 8;
const MIN_ROWS = 3;

export interface InventoryActions {
  drop(uid: string, count: number): void;
  use(uid: string): void;
  /** Phase 5: wear/hold gear. */
  equip(uid: string, slot: EquipSlot): void;
  unequip(slot: EquipSlot): void;
}

/** Drag data for an equipped item ("slot:weapon1"), so dropping it on the grid unequips it. */
const SLOT_DRAG_PREFIX = 'slot:';

/**
 * The backpack screen (Tab): a grid of item stacks with rarity-colored
 * borders, tooltips, sorting, a weight bar and drag & drop:
 *  - drag onto a hotbar slot = put that food on the hotbar,
 *  - drag onto another item  = change the order,
 *  - drag outside the panel  = drop the whole stack on the floor.
 * Double-click eats/drinks, Q drops one of the item under the mouse.
 *
 * The panel never changes the inventory itself: it asks the server (drop,
 * use) and redraws when the server sends the new inventory.
 */
export class InventoryPanel {
  private readonly root = byId('inventory');
  private readonly grid = byId('inv-grid');
  private readonly weightText = byId('inv-weight');
  private readonly weightFill = byId('inv-weight-fill');
  private readonly tooltip = byId('inv-tooltip');
  private readonly equipBox = byId('inv-equip');
  private items: ItemInstance[] = [];
  private equipment: Equipment = {};
  private weight = 0;
  private maxWeight = 30;
  /** Your own arrangement (uids). Only in the browser: order doesn't matter to the server. */
  private order: string[] = [];
  private sort: SortMode = 'newest';
  private hovered: string | null = null;

  constructor(
    private readonly icons: ItemIcons,
    private readonly actions: InventoryActions,
  ) {
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-sort]')) {
      button.addEventListener('click', () => {
        this.sort = button.dataset.sort as SortMode;
        this.applySort();
        this.render();
      });
    }
    // Dropping anywhere outside the card = drop on the floor.
    this.root.addEventListener('dragover', (event) => event.preventDefault());
    this.root.addEventListener('drop', (event) => {
      event.preventDefault();
      const uid = event.dataTransfer?.getData('text/plain');
      const item = uid ? this.items.find((i) => i.uid === uid) : undefined;
      if (item) this.actions.drop(item.uid, item.count);
    });
    // Dragging an equipped item onto the backpack grid takes it off.
    this.grid.addEventListener('dragover', (event) => event.preventDefault());
    this.grid.addEventListener('drop', (event) => {
      const data = event.dataTransfer?.getData('text/plain') ?? '';
      if (!data.startsWith(SLOT_DRAG_PREFIX)) return;
      event.preventDefault();
      event.stopPropagation();
      const slot = data.slice(SLOT_DRAG_PREFIX.length);
      if (isEquipSlot(slot)) this.actions.unequip(slot);
    });
    byId('inv-card').addEventListener('drop', (event) => {
      // Inside the card but not on a slot: do nothing (don't drop by accident).
      event.preventDefault();
      event.stopPropagation();
    });
    byId('inv-card').addEventListener('dragover', (event) => event.preventDefault());
    window.addEventListener('mousemove', (event) => this.moveTooltip(event.clientX, event.clientY));
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** The stack under the mouse (for Q), if any. */
  get hoveredUid(): string | null {
    return this.isOpen ? this.hovered : null;
  }

  open(): void {
    this.root.hidden = false;
    this.render();
  }

  close(): void {
    this.root.hidden = true;
    this.hovered = null;
    this.tooltip.hidden = true;
  }

  setInventory(payload: InventoryPayload): void {
    this.items = payload.items;
    this.equipment = payload.equipment ?? {};
    this.weight = payload.weight;
    this.maxWeight = payload.maxWeight;
    // Keep the player's arrangement; new items go to the end (or get sorted in).
    const uids = new Set(this.items.map((i) => i.uid));
    this.order = this.order.filter((uid) => uids.has(uid));
    for (const item of this.items) if (!this.order.includes(item.uid)) this.order.push(item.uid);
    if (this.sort !== 'newest') this.applySort();
    if (this.hovered && !uids.has(this.hovered)) {
      this.hovered = null;
      this.tooltip.hidden = true;
    }
    if (this.isOpen) this.render();
    else this.renderWeight();
  }

  private applySort(): void {
    const byUid = new Map(this.items.map((i) => [i.uid, i]));
    const rank = (item: ItemInstance): [number, string, number] => {
      const def = getItemDef(item.defId);
      const kind = def?.kind === 'fused' ? 0 : def?.kind === 'part' ? 1 : 2;
      const category = def?.kind === 'consumable' ? 'food' : (def?.category ?? '');
      return [kind, category, -item.tier];
    };
    if (this.sort === 'newest') {
      this.order = this.items.map((i) => i.uid);
      return;
    }
    this.order.sort((a, b) => {
      const ia = byUid.get(a)!;
      const ib = byUid.get(b)!;
      if (this.sort === 'tier') {
        return ib.tier - ia.tier || itemDisplayName(ia).localeCompare(itemDisplayName(ib));
      }
      const [ka, ca, ta] = rank(ia);
      const [kb, cb, tb] = rank(ib);
      return ka - kb || ca.localeCompare(cb) || ta - tb || ia.defId.localeCompare(ib.defId);
    });
  }

  private renderWeight(): void {
    const fraction = Math.min(1, this.weight / this.maxWeight);
    this.weightText.textContent = `${this.weight.toFixed(1)} / ${this.maxWeight} kg`;
    this.weightFill.style.width = `${fraction * 100}%`;
    this.weightFill.classList.toggle('heavy', fraction > 0.85);
  }

  /** The 8 equipment slots (Phase 5): drop gear on them, drag it back to take it off. */
  private renderEquipment(): void {
    const cells: HTMLElement[] = [];
    for (const slot of EQUIP_SLOTS) {
      const item = this.equipment[slot];
      const cell = el('div', `slot equip-slot equip-${slot}`);
      cell.dataset.slot = slot;
      cell.append(el('span', 'equip-label', SLOT_LABELS[slot].replace(/ \(.\)$/, '')));
      if (item) {
        cell.classList.add('item');
        cell.style.setProperty('--rarity', itemColor(item));
        if (item.fused?.jackpot) cell.classList.add('jackpot');
        const img = el('img', 'slot-icon');
        img.src = this.icons.get(item.defId);
        img.alt = itemDisplayName(item);
        img.draggable = false;
        cell.append(img);
        cell.draggable = true;
        cell.addEventListener('dragstart', (event) => {
          event.dataTransfer?.setData('text/plain', SLOT_DRAG_PREFIX + slot);
          this.tooltip.hidden = true;
        });
        cell.addEventListener('dblclick', () => this.actions.unequip(slot));
        cell.addEventListener('contextmenu', (event) => {
          event.preventDefault();
          this.actions.unequip(slot);
        });
        cell.addEventListener('mouseenter', () => {
          fillItemTooltip(this.tooltip, item);
          this.tooltip.hidden = false;
        });
        cell.addEventListener('mouseleave', () => (this.tooltip.hidden = true));
      }
      cell.addEventListener('dragover', (event) => {
        event.preventDefault();
        cell.classList.add('drag-over');
      });
      cell.addEventListener('dragleave', () => cell.classList.remove('drag-over'));
      cell.addEventListener('drop', (event) => {
        event.preventDefault();
        event.stopPropagation();
        cell.classList.remove('drag-over');
        const data = event.dataTransfer?.getData('text/plain') ?? '';
        if (data.startsWith(SLOT_DRAG_PREFIX)) {
          // Weapon 1 ↔ Weapon 2: take it off, then put it in the other slot.
          const from = data.slice(SLOT_DRAG_PREFIX.length);
          const moved = isEquipSlot(from) ? this.equipment[from] : undefined;
          if (moved && from !== slot && equipSlotsFor(moved).includes(slot)) {
            this.actions.unequip(from as EquipSlot);
            this.actions.equip(moved.uid, slot);
          }
          return;
        }
        if (data) this.actions.equip(data, slot);
      });
      cells.push(cell);
    }
    this.equipBox.replaceChildren(...cells);
  }

  /** What a backpack item would replace, for the tooltip's comparison. */
  private equippedFor(item: ItemInstance): ItemInstance | undefined {
    const slots = equipSlotsFor(item);
    for (const slot of slots) if (this.equipment[slot]) return this.equipment[slot];
    return undefined;
  }

  private render(): void {
    this.renderWeight();
    this.renderEquipment();
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-sort]')) {
      button.classList.toggle('active', button.dataset.sort === this.sort);
    }
    const byUid = new Map(this.items.map((i) => [i.uid, i]));
    const cells: HTMLElement[] = [];
    for (const uid of this.order) {
      const item = byUid.get(uid);
      if (item) cells.push(this.itemCell(item));
    }
    const total = Math.max(MIN_ROWS * COLUMNS, Math.ceil((cells.length + 1) / COLUMNS) * COLUMNS);
    while (cells.length < total) cells.push(el('div', 'slot empty'));
    this.grid.replaceChildren(...cells);
  }

  private itemCell(item: ItemInstance): HTMLElement {
    const def = getItemDef(item.defId);
    const cell = el('div', 'slot item');
    cell.style.setProperty('--rarity', itemColor(item));
    if (item.fused?.jackpot) cell.classList.add('jackpot');
    cell.draggable = true;
    const img = el('img', 'slot-icon');
    img.src = this.icons.get(item.defId);
    img.alt = itemDisplayName(item);
    img.draggable = false;
    cell.append(img);
    if (item.count > 1) cell.append(el('span', 'slot-count', String(item.count)));
    if (def?.kind === 'part' || def?.kind === 'fused')
      cell.append(el('span', 'slot-tier', 'I II III IV V'.split(' ')[item.tier - 1]!));

    cell.addEventListener('dragstart', (event) => {
      event.dataTransfer?.setData('text/plain', item.uid);
      if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
      this.tooltip.hidden = true;
    });
    // Drop onto another item: move the dragged one in front of it.
    cell.addEventListener('dragover', (event) => event.preventDefault());
    cell.addEventListener('drop', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const dragged = event.dataTransfer?.getData('text/plain');
      if (!dragged || dragged === item.uid) return;
      this.order = this.order.filter((uid) => uid !== dragged);
      this.order.splice(this.order.indexOf(item.uid), 0, dragged);
      this.render();
    });
    cell.addEventListener('dblclick', () => {
      if (def?.kind === 'consumable') this.actions.use(item.uid);
      const slot = autoSlotFor(item, this.equipment);
      if (slot) this.actions.equip(item.uid, slot);
    });
    cell.addEventListener('mouseenter', () => {
      this.hovered = item.uid;
      fillItemTooltip(this.tooltip, item, this.equippedFor(item));
      this.tooltip.hidden = false;
    });
    cell.addEventListener('mouseleave', () => {
      if (this.hovered === item.uid) this.hovered = null;
      this.tooltip.hidden = true;
    });
    return cell;
  }

  private moveTooltip(x: number, y: number): void {
    if (this.tooltip.hidden) return;
    const box = this.tooltip.getBoundingClientRect();
    const left = x + 18 + box.width > window.innerWidth ? x - box.width - 12 : x + 18;
    const top = Math.min(y + 12, window.innerHeight - box.height - 8);
    this.tooltip.style.left = `${Math.max(8, left)}px`;
    this.tooltip.style.top = `${Math.max(8, top)}px`;
  }
}
