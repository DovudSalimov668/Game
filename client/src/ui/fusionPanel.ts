import {
  collectionEntries,
  FUSION_CONFIG,
  getItemDef,
  isFusionInput,
  itemDisplayName,
  powerScore,
  rarityOf,
  riskText,
  type FusionEventPayload,
  type ItemInstance,
} from '@overclock/shared';
import type { ItemIcons } from '../render/itemIcons';
import type { Sfx } from '../audio/sfx';
import { byId, el } from './dom';
import { fillItemTooltip, itemColor, starText } from './itemTooltip';

type Mode = 'fuse' | 'disassemble' | 'reroll';

export interface FusionActions {
  fuse(benchId: number, uids: string[]): void;
  cancel(): void;
  disassemble(benchId: number, uid: string): void;
  reroll(benchId: number, uid: string, partUid: string): void;
  /** Server time now (ms), for the progress bar. */
  serverNow(): number;
  /** Called with every fused item you get (for the collection log). */
  discovered(item: ItemInstance): void;
}

/** How long each picture stays on the reel while it spins (ms). */
const REEL_STEP_MS = 90;

/**
 * The Fusion Workbench screen (spec 8.1): drag or click 2-4 parts into the
 * slots, see the power estimate and the risk text (never the result), press
 * FUSE and watch the slot-machine reel.
 *
 * The reel spins through random item pictures while the server's channel
 * runs. The server only rolls the result when the channel is done, so the
 * browser genuinely doesn't know what you'll get until the reel stops.
 *
 * Two more modes: Disassemble (a fused item → 1-2 parts back) and Reroll
 * (a fused item + 1 part → new affixes).
 */
export class FusionPanel {
  private readonly root = byId('fusion');
  private readonly list = byId('fusion-list');
  private readonly listTitle = byId('fusion-list-title');
  private readonly slotsBox = byId('fusion-slots');
  private readonly power = byId('fusion-power');
  private readonly risk = byId('fusion-risk');
  private readonly reel = byId('fusion-reel');
  private readonly reelImg = byId('fusion-reel-img') as HTMLImageElement;
  private readonly progress = byId('fusion-progress');
  private readonly progressFill = byId('fusion-progress-fill');
  private readonly result = byId('fusion-result');
  private readonly go = byId('fusion-go') as HTMLButtonElement;
  private readonly hint = byId('fusion-hint');
  private readonly tooltip = byId('fusion-tooltip');
  private readonly title = byId('fusion-title');
  private items: ItemInstance[] = [];
  private mode: Mode = 'fuse';
  /** Chosen uids per slot (null = empty). */
  private slots: (string | null)[] = [null, null, null, null];
  private benchId = -1;
  /** While the reel spins: when the server's channel ends. */
  private spinning: { endsAt: number; startedAt: number; durationMs: number } | null = null;
  private reelTimer = 0;
  private lastReelSwap = 0;
  private reelPool: string[] = [];

  constructor(
    private readonly icons: ItemIcons,
    private readonly sfx: Sfx,
    private readonly actions: FusionActions,
  ) {
    for (const tab of this.root.querySelectorAll<HTMLButtonElement>('[data-mode]')) {
      tab.addEventListener('click', () => {
        if (this.spinning) return;
        this.setMode(tab.dataset.mode as Mode);
      });
    }
    this.go.addEventListener('click', () => this.press());
    byId('fusion-close').addEventListener('click', () => this.onCloseRequest?.());
    window.addEventListener('mousemove', (event) => this.moveTooltip(event.clientX, event.clientY));
  }

  /** main.ts closes the panel (and re-captures the mouse) through this. */
  onCloseRequest: (() => void) | null = null;

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  get isSpinning(): boolean {
    return this.spinning !== null;
  }

  open(benchId: number, place: string): void {
    this.benchId = benchId;
    this.title.textContent =
      place === 'atrium' ? 'Fusion Workbench · Atrium' : 'Fusion Workbench · Repair shop';
    this.root.hidden = false;
    this.result.hidden = true;
    this.reel.hidden = true;
    this.setMode(this.mode);
  }

  /** Closing while the reel spins cancels the fusion; the parts stay yours. */
  close(): void {
    if (this.spinning) this.actions.cancel();
    this.stopReel();
    this.root.hidden = true;
    this.tooltip.hidden = true;
  }

  setInventory(items: ItemInstance[]): void {
    this.items = items;
    // Forget slots whose item is gone (used up, dropped).
    const uids = new Set(items.map((i) => i.uid));
    this.slots = this.slots.map((uid) => (uid && uids.has(uid) ? uid : null));
    if (this.isOpen) this.render();
  }

  /** Per frame: the reel and the progress bar. */
  update(nowMs: number): void {
    if (!this.spinning) return;
    const serverNow = this.actions.serverNow();
    const done = Math.min(
      1,
      Math.max(0, 1 - (this.spinning.endsAt - serverNow) / this.spinning.durationMs),
    );
    this.progressFill.style.width = `${done * 100}%`;
    // The reel slows down toward the end, like a real slot machine.
    const step = REEL_STEP_MS * (1 + done * done * 3);
    if (nowMs - this.lastReelSwap > step) {
      this.lastReelSwap = nowMs;
      const id = this.reelPool[this.reelTimer++ % this.reelPool.length]!;
      this.reelImg.src = this.icons.get(id);
      this.sfx.tick(0.6 + done * 0.6);
    }
  }

  /** What the server said about our workbench. */
  onEvent(event: FusionEventPayload): void {
    switch (event.state) {
      case 'started':
        this.startReel(event.endsAt, event.durationMs);
        break;
      case 'cancelled':
        this.stopReel();
        this.showMessage(event.reason, 'warn');
        break;
      case 'done': {
        this.stopReel();
        this.reveal(event.item);
        if (event.onFloor) this.showNote("It didn't fit in your backpack: it's on the floor.");
        this.actions.discovered(event.item);
        break;
      }
      case 'disassembled': {
        this.result.hidden = false;
        this.result.replaceChildren(
          el('div', 'fr-title', `${event.from} came apart into:`),
          ...event.items.map((p) => {
            const row = el('div', 'fr-row');
            const img = el('img', 'slot-icon');
            img.src = this.icons.get(p.defId);
            const name = el('span', '', `${itemDisplayName(p)} (quality ${p.quality ?? 0})`);
            name.style.color = rarityOf(p.tier).color;
            row.append(img, name);
            return row;
          }),
        );
        if (event.onFloor > 0)
          this.showNote('Some parts fell on the floor: your backpack is full.');
        this.sfx.reveal(2);
        this.slots = [null, null, null, null];
        this.render();
        break;
      }
      case 'rerolled':
        this.result.hidden = false;
        this.result.replaceChildren(el('div', 'fr-title', 'New affixes!'));
        this.result.append(this.card(event.item));
        this.sfx.reveal(event.item.tier);
        this.slots = [null, null, null, null];
        this.render();
        break;
    }
  }

  // ------------------------------------------------------------ private ---

  private setMode(mode: Mode): void {
    this.mode = mode;
    this.slots = [null, null, null, null];
    for (const tab of this.root.querySelectorAll<HTMLButtonElement>('[data-mode]')) {
      tab.classList.toggle('active', tab.dataset.mode === mode);
    }
    this.result.hidden = true;
    this.reel.hidden = true;
    this.render();
  }

  private slotCount(): number {
    return this.mode === 'fuse' ? FUSION_CONFIG.maxParts : this.mode === 'reroll' ? 2 : 1;
  }

  /** Which items may go in slot `index` in the current mode. */
  private fits(item: ItemInstance, index: number): boolean {
    if (this.mode === 'fuse') return isFusionInput(item);
    if (this.mode === 'disassemble') return !!item.fused;
    // Reroll: slot 0 = a fused item (not junk), slot 1 = the part you pay with.
    if (index === 0) return !!item.fused && item.fused.category !== 'junk';
    return getItemDef(item.defId)?.kind === 'part' && isFusionInput(item);
  }

  private listed(item: ItemInstance): boolean {
    for (let i = 0; i < this.slotCount(); i++) if (this.fits(item, i)) return true;
    return false;
  }

  private chosen(): ItemInstance[] {
    const byUid = new Map(this.items.map((i) => [i.uid, i]));
    return this.slots
      .slice(0, this.slotCount())
      .map((uid) => (uid ? byUid.get(uid) : undefined))
      .filter((i): i is ItemInstance => !!i);
  }

  private place(uid: string, preferred?: number): void {
    if (this.spinning) return;
    const item = this.items.find((i) => i.uid === uid);
    if (!item || this.slots.includes(uid)) return;
    const n = this.slotCount();
    const order =
      preferred !== undefined
        ? [preferred, ...Array.from({ length: n }, (_, i) => i)]
        : Array.from({ length: n }, (_, i) => i);
    for (const index of order) {
      if (index >= n || !this.fits(item, index)) continue;
      if (this.slots[index] === null || index === preferred) {
        this.slots[index] = uid;
        this.result.hidden = true;
        this.sfx.click();
        this.render();
        return;
      }
    }
  }

  private render(): void {
    const labels: Record<Mode, string> = {
      fuse: 'Your parts (click or drag onto the bench)',
      disassemble: 'Your fused items',
      reroll: 'Fused items and parts',
    };
    this.listTitle.textContent = labels[this.mode];
    const cells = this.items
      .filter((i) => this.listed(i) && !this.slots.includes(i.uid))
      .map((item) => this.itemCell(item));
    if (cells.length === 0) {
      const empty: Record<Mode, string> = {
        fuse: 'No parts in your backpack. Grab some from the shelves!',
        disassemble: 'You have no fused items yet.',
        reroll: 'You need a fused item and a spare part.',
      };
      cells.push(el('p', 'muted', empty[this.mode]));
    }
    this.list.replaceChildren(...cells);
    this.renderSlots();
    this.renderInfo();
  }

  private renderSlots(): void {
    const n = this.slotCount();
    const names =
      this.mode === 'reroll'
        ? ['Item', 'Payment part']
        : this.mode === 'disassemble'
          ? ['Item']
          : [];
    const byUid = new Map(this.items.map((i) => [i.uid, i]));
    const slots: HTMLElement[] = [];
    for (let i = 0; i < n; i++) {
      const slot = el('div', 'slot fusion-slot');
      const uid = this.slots[i];
      const item = uid ? byUid.get(uid) : undefined;
      if (item) {
        slot.classList.add('item');
        slot.style.setProperty('--rarity', itemColor(item));
        const img = el('img', 'slot-icon');
        img.src = this.icons.get(item.defId);
        img.draggable = false;
        slot.append(img);
        slot.title = 'Click to take it back';
        slot.addEventListener('click', () => {
          if (this.spinning) return;
          this.slots[i] = null;
          this.render();
        });
        this.hover(slot, item);
      } else {
        slot.classList.add('empty');
        slot.append(el('span', 'slot-label', names[i] ?? `${i + 1}`));
      }
      slot.addEventListener('dragover', (event) => event.preventDefault());
      slot.addEventListener('drop', (event) => {
        event.preventDefault();
        const dragged = event.dataTransfer?.getData('text/plain');
        if (dragged) this.place(dragged, i);
      });
      slots.push(slot);
    }
    this.slotsBox.replaceChildren(...slots);
    this.slotsBox.dataset.mode = this.mode;
  }

  private renderInfo(): void {
    const chosen = this.chosen();
    const busy = this.spinning !== null;
    if (this.mode === 'fuse') {
      this.power.hidden = false;
      this.power.textContent = `Power ${chosen.length > 0 ? starText(powerScore(chosen)) : '☆☆☆☆☆'}`;
      this.risk.textContent = riskText(chosen);
      this.go.textContent = busy ? 'Fusing…' : 'FUSE';
      this.go.disabled = busy || chosen.length < FUSION_CONFIG.minParts;
      this.hint.textContent =
        'Any 2-4 parts make something, but nobody knows what. Better parts make it stronger. Getting hit or walking away cancels it, and you keep your parts.';
    } else if (this.mode === 'disassemble') {
      this.power.hidden = true;
      this.risk.textContent = chosen[0]
        ? `${itemDisplayName(chosen[0])} will break into 1-2 of its parts, a bit worn.`
        : 'Put a fused item on the bench to take it apart.';
      this.go.textContent = 'Take apart';
      this.go.disabled = busy || chosen.length < 1;
      this.hint.textContent = 'You get back 1 or 2 of the parts that went in, with lower quality.';
    } else {
      this.power.hidden = true;
      this.risk.textContent =
        chosen.length === 2
          ? `Reroll the affixes of ${itemDisplayName(chosen[0]!)}. The part is used up.`
          : 'Put a fused item and one part to pay with on the bench.';
      this.go.textContent = 'Reroll affixes';
      this.go.disabled = busy || !(this.slots[0] && this.slots[1]);
      this.hint.textContent = 'Keeps the item, its base stats and serial. Only the affixes change.';
    }
  }

  private press(): void {
    if (this.spinning || this.benchId < 0) return;
    const chosen = this.chosen();
    if (this.mode === 'fuse')
      this.actions.fuse(
        this.benchId,
        chosen.map((i) => i.uid),
      );
    else if (this.mode === 'disassemble' && chosen[0])
      this.actions.disassemble(this.benchId, chosen[0].uid);
    else if (this.mode === 'reroll' && this.slots[0] && this.slots[1]) {
      this.actions.reroll(this.benchId, this.slots[0], this.slots[1]);
    }
  }

  private startReel(endsAt: number, durationMs: number): void {
    this.spinning = { endsAt, startedAt: endsAt - durationMs, durationMs };
    // A shuffled list of every possible result, so the reel shows "anything".
    this.reelPool = collectionEntries()
      .map((d) => d.id)
      .sort(() => Math.random() - 0.5);
    this.reelTimer = 0;
    this.result.hidden = true;
    this.reel.hidden = false;
    this.reel.className = 'fusion-reel spinning';
    this.reel.style.removeProperty('--flash');
    this.progress.hidden = false;
    this.progressFill.style.width = '0%';
    this.sfx.start();
    this.renderInfo();
  }

  private stopReel(): void {
    this.spinning = null;
    this.progress.hidden = true;
    this.reel.classList.remove('spinning');
    if (this.isOpen) this.renderInfo();
  }

  /** The reel stops on the result with a flash in its rarity color. */
  private reveal(item: ItemInstance): void {
    this.reelImg.src = this.icons.get(item.defId);
    this.reel.style.setProperty('--flash', itemColor(item));
    this.reel.classList.add('revealed');
    if (item.fused?.jackpot) this.reel.classList.add('jackpot');
    this.result.hidden = false;
    this.result.replaceChildren(this.card(item));
    if (item.fused?.jackpot) this.sfx.jackpot();
    else this.sfx.reveal(item.tier);
    this.slots = [null, null, null, null];
    this.render();
  }

  private card(item: ItemInstance): HTMLElement {
    const box = el('div', 'tooltip fusion-card-result');
    fillItemTooltip(box, item);
    return box;
  }

  private showMessage(text: string, kind: 'warn' | 'info'): void {
    this.result.hidden = false;
    this.result.replaceChildren(el('div', `fr-title ${kind}`, text));
  }

  private showNote(text: string): void {
    this.result.append(el('div', 'fr-note', text));
  }

  private itemCell(item: ItemInstance): HTMLElement {
    const cell = el('div', 'slot item');
    cell.style.setProperty('--rarity', itemColor(item));
    if (item.fused?.jackpot) cell.classList.add('jackpot');
    cell.draggable = true;
    const img = el('img', 'slot-icon');
    img.src = this.icons.get(item.defId);
    img.alt = itemDisplayName(item);
    img.draggable = false;
    cell.append(img);
    cell.append(el('span', 'slot-tier', 'I II III IV V'.split(' ')[item.tier - 1]!));
    cell.addEventListener('click', () => this.place(item.uid));
    cell.addEventListener('dragstart', (event) => {
      event.dataTransfer?.setData('text/plain', item.uid);
      this.tooltip.hidden = true;
    });
    this.hover(cell, item);
    return cell;
  }

  private hover(cell: HTMLElement, item: ItemInstance): void {
    cell.addEventListener('mouseenter', () => {
      fillItemTooltip(this.tooltip, item);
      this.tooltip.hidden = false;
    });
    cell.addEventListener('mouseleave', () => (this.tooltip.hidden = true));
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
