import { collectionEntries, type FusedDef, type ItemInstance } from '@overclock/shared';
import type { ItemIcons } from '../render/itemIcons';
import { byId, el } from './dom';
import { JACKPOT_COLOR } from './itemTooltip';

const STORAGE_KEY = 'overclock.collection.v1';

const SECTIONS: [string, (d: FusedDef) => boolean][] = [
  ['Jackpots', (d) => d.jackpot],
  ['Ranged weapons', (d) => !d.jackpot && d.category === 'ranged'],
  ['Melee weapons', (d) => !d.jackpot && d.category === 'melee'],
  ['Armor', (d) => !d.jackpot && d.category === 'armor'],
  ['Back equipment', (d) => !d.jackpot && d.category === 'back'],
  ['Gadgets', (d) => !d.jackpot && d.category === 'gadget'],
  ['Food makers', (d) => !d.jackpot && d.category === 'maker'],
  ['Junk', (d) => !d.jackpot && d.category === 'junk'],
];

/**
 * The collection log (spec 8.4, opened with J): every item base and jackpot,
 * with the ones you've fused in color and the rest as gray silhouettes.
 * It replaces a recipe book: fusion stays fully random, but you still have
 * something to "collect them all".
 *
 * Saved in the browser's localStorage (per browser, not per account), so it
 * survives closing the tab. The server doesn't need to know.
 */
export class CollectionLog {
  private readonly root = byId('collection');
  private readonly grid = byId('collection-grid');
  private readonly count = byId('collection-count');
  private found: Record<string, number> = load();

  constructor(private readonly icons: ItemIcons) {
    byId('collection-close').addEventListener('click', () => this.onCloseRequest?.());
  }

  onCloseRequest: (() => void) | null = null;

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** Counts one more of this base. Returns true if it's the first time ever. */
  record(item: ItemInstance): boolean {
    const first = !this.found[item.defId];
    this.found[item.defId] = (this.found[item.defId] ?? 0) + 1;
    save(this.found);
    if (this.isOpen) this.render();
    return first;
  }

  open(): void {
    this.root.hidden = false;
    this.render();
  }

  close(): void {
    this.root.hidden = true;
  }

  private render(): void {
    const entries = collectionEntries();
    const done = entries.filter((d) => this.found[d.id]).length;
    this.count.textContent = `${done} / ${entries.length} discovered`;
    const sections: HTMLElement[] = [];
    for (const [title, test] of SECTIONS) {
      const defs = entries.filter(test);
      const section = el('section', 'col-section');
      const got = defs.filter((d) => this.found[d.id]).length;
      section.append(el('h3', '', `${title} · ${got}/${defs.length}`));
      const row = el('div', 'col-row');
      for (const def of defs) {
        const times = this.found[def.id] ?? 0;
        const cell = el('div', times > 0 ? 'col-cell found' : 'col-cell');
        if (def.jackpot) {
          cell.classList.add('jackpot');
          cell.style.setProperty('--rarity', JACKPOT_COLOR);
        }
        const img = el('img', 'slot-icon');
        img.src = this.icons.get(def.id);
        img.alt = times > 0 ? def.name : 'Not discovered yet';
        img.draggable = false;
        cell.append(img, el('span', 'col-name', times > 0 ? def.name : '???'));
        if (times > 1) cell.append(el('span', 'slot-count', `×${times}`));
        cell.title = times > 0 ? `${def.name}: fused ${times}×` : 'Not discovered yet';
        row.append(cell);
      }
      section.append(row);
      sections.push(section);
    }
    this.grid.replaceChildren(...sections);
  }
}

function load(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as unknown;
    if (!raw || typeof raw !== 'object') return {};
    const out: Record<string, number> = {};
    // Only keep known ids with sane counts: the file could have been edited by hand.
    const known = new Set(collectionEntries().map((d) => d.id));
    for (const [id, n] of Object.entries(raw as Record<string, unknown>)) {
      if (known.has(id) && typeof n === 'number' && Number.isInteger(n) && n > 0)
        out[id] = Math.min(n, 1e6);
    }
    return out;
  } catch {
    return {};
  }
}

function save(found: Record<string, number>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(found));
  } catch {
    // Private mode or full storage: the log just won't be saved this time.
  }
}
