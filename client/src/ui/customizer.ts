import {
  APPEARANCE_OPTIONS,
  clampHeight,
  HEIGHT_MAX,
  HEIGHT_MIN,
  randomAppearance,
  type Appearance,
  type AppearanceColor,
  type AppearanceOption,
} from '@overclock/shared';
import { PREVIEW_MOVES, type PreviewMove } from '../render/characterPreview';
import { byId, el } from './dom';

export interface CustomizerCallbacks {
  /** Every change, right away: updates the 3D preview. */
  onChange(appearance: Appearance): void;
  /** Once you pause: save it and tell the server. */
  onCommit(appearance: Appearance): void;
  onMove(move: PreviewMove): void;
  onClose(): void;
}

/**
 * Wait this long after the last change before sending. Dragging a slider or a
 * color picker fires dozens of events per second, and the server only accepts
 * 3 lobby messages per second.
 */
const COMMIT_DELAY_MS = 400;

/** Button texts that aren't just the id with a capital letter. */
const NAMES: Record<string, string> = {
  tshirt: 'T-shirt',
  vr: 'VR goggles',
  bowtie: 'Bow tie',
  doppi: 'Doppi cap',
};

interface Row {
  label: string;
  option?: AppearanceOption;
  color?: AppearanceColor;
  height?: boolean;
}

/** The whole screen as data: to add a style you only touch the lists in appearance.ts. */
const GROUPS: readonly { title: string; rows: readonly Row[] }[] = [
  {
    title: 'Body',
    rows: [
      { label: 'Build', option: 'body' },
      { label: 'Height', height: true },
      { label: 'Skin', option: 'skin' },
    ],
  },
  {
    title: 'Head',
    rows: [
      { label: 'Hair', option: 'hair', color: 'hairColor' },
      { label: 'Eyes', option: 'eyes' },
      { label: 'Mouth', option: 'mouth' },
    ],
  },
  {
    title: 'Outfit',
    rows: [
      { label: 'Shirt', option: 'shirt', color: 'shirtColor' },
      { label: 'Pants', option: 'pants', color: 'pantsColor' },
      { label: 'Shoes', option: 'shoes', color: 'shoesColor' },
    ],
  },
  {
    title: 'Accessories',
    rows: [
      { label: 'Hat', option: 'hat', color: 'hatColor' },
      { label: 'Eyewear', option: 'eyewear' },
      { label: 'Neck', option: 'neck' },
      { label: 'Bag', option: 'bag' },
      { label: 'Eyewear, neck and bag color', color: 'extraColor' },
    ],
  },
];

const nameOf = (id: string) => NAMES[id] ?? id[0]!.toUpperCase() + id.slice(1);

/** The character customizer (spec 10.3), opened from the lobby. */
export class CustomizerScreen {
  private readonly root = byId('customizer');
  private readonly options = byId('customizer-options');
  private readonly moves = byId('customizer-moves');
  /** Brings every button, slider and color box in line with `appearance`. */
  private readonly refreshers: (() => void)[] = [];
  private commitTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly moveButtons: HTMLButtonElement[] = [];

  constructor(
    private appearance: Appearance,
    private readonly callbacks: CustomizerCallbacks,
  ) {
    for (const group of GROUPS) {
      const section = el('fieldset', 'custom-group');
      section.append(el('legend', '', group.title));
      for (const row of group.rows) section.append(this.buildRow(row));
      this.options.append(section);
    }
    this.buildMoves();
    byId('customizer-random').addEventListener('click', () =>
      this.change(randomAppearance(Math.random)),
    );
    byId('customizer-done').addEventListener('click', () => this.close());
    this.refresh();
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(): void {
    this.root.hidden = false;
    this.markMove(0); // the preview stands still again after closing
    byId('customizer-done').focus();
  }

  close(): void {
    if (!this.isOpen) return;
    this.root.hidden = true;
    this.commitNow();
    this.callbacks.onClose();
  }

  private change(patch: Partial<Appearance>): void {
    this.appearance = { ...this.appearance, ...patch };
    this.refresh();
    this.callbacks.onChange(this.appearance);
    if (this.commitTimer) clearTimeout(this.commitTimer);
    this.commitTimer = setTimeout(() => this.commitNow(), COMMIT_DELAY_MS);
  }

  /** Sends a waiting change now (also when you press Done before the pause is over). */
  private commitNow(): void {
    if (!this.commitTimer) return;
    clearTimeout(this.commitTimer);
    this.commitTimer = null;
    this.callbacks.onCommit(this.appearance);
  }

  private refresh(): void {
    for (const refresh of this.refreshers) refresh();
  }

  private buildRow(row: Row): HTMLElement {
    const line = el('div', 'custom-row');
    line.append(el('span', 'custom-label', row.label));
    if (row.option) line.append(this.buildChoices(row.option, row.label));
    if (row.height) line.append(this.buildHeight());
    if (row.color) line.append(this.buildColor(row.color, row.label));
    return line;
  }

  /** One button per style. Skin tones are round color swatches instead of words. */
  private buildChoices(field: AppearanceOption, label: string): HTMLElement {
    const box = el('div', field === 'skin' ? 'swatches' : 'chips');
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', label);
    APPEARANCE_OPTIONS[field].forEach((value, index) => {
      const button = el('button', field === 'skin' ? 'swatch' : 'chip');
      button.type = 'button';
      if (field === 'skin') {
        button.style.background = value;
        button.setAttribute('aria-label', `Skin tone ${index + 1}`);
      } else button.textContent = nameOf(value);
      button.addEventListener('click', () => this.change({ [field]: value }));
      this.refreshers.push(() => {
        const selected = this.appearance[field] === value;
        button.classList.toggle('selected', selected);
        button.setAttribute('aria-pressed', String(selected));
      });
      box.append(button);
    });
    return box;
  }

  private buildHeight(): HTMLElement {
    const box = el('div', 'custom-height');
    const slider = el('input');
    slider.type = 'range';
    slider.min = String(HEIGHT_MIN);
    slider.max = String(HEIGHT_MAX);
    slider.step = '0.01';
    slider.setAttribute('aria-label', 'Height');
    const value = el('span', 'custom-value');
    slider.addEventListener('input', () =>
      this.change({ height: clampHeight(Number(slider.value)) }),
    );
    this.refreshers.push(() => {
      slider.value = String(this.appearance.height);
      value.textContent = `${Math.round(this.appearance.height * 100)}%`;
    });
    box.append(slider, value);
    return box;
  }

  private buildColor(field: AppearanceColor, label: string): HTMLElement {
    const picker = el('input', 'custom-color');
    picker.type = 'color';
    picker.setAttribute('aria-label', field === 'extraColor' ? label : `${label} color`);
    picker.title = 'Pick a color';
    picker.addEventListener('input', () => this.change({ [field]: picker.value.toLowerCase() }));
    this.refreshers.push(() => {
      picker.value = this.appearance[field];
    });
    return picker;
  }

  private buildMoves(): void {
    PREVIEW_MOVES.forEach((move, index) => {
      const button = el('button', 'chip', nameOf(move));
      button.type = 'button';
      button.addEventListener('click', () => {
        this.markMove(index);
        this.callbacks.onMove(move);
      });
      this.moveButtons.push(button);
    });
    this.moves.append(...this.moveButtons);
  }

  private markMove(index: number): void {
    this.moveButtons.forEach((button, i) => button.classList.toggle('selected', i === index));
  }
}
