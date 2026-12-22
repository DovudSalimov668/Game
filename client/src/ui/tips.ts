import { ACTIONS, type ActionId } from '../player/bindings';
import { byId, el } from './dom';
import { keyCap } from './keyLabels';

/**
 * Tips for the first match. A friend who opens the page for the first time
 * should be fusing within two minutes, without reading a manual. One step at a
 * time, and only what helps right now. After the last one they switch
 * themselves off (Settings → "Show tips" brings them back).
 */
export interface TipFacts {
  /** Parts in the backpack. */
  readonly parts: number;
  /** Standing at a workbench. */
  readonly atBench: boolean;
  /** Items fused in this match. */
  readonly fused: number;
  /** Something is in an equipment slot. */
  readonly wearing: boolean;
  /** Something in the backpack could be put on. */
  readonly canWear: boolean;
  /** Seconds the current tip has been on screen. */
  readonly shown: number;
}

interface Tip {
  readonly id: string;
  /** {interact} becomes the key for that action. */
  readonly text: string;
  readonly done: (f: TipFacts) => boolean;
}

export const TIPS: readonly Tip[] = [
  {
    id: 'pickup',
    text: 'Glowing parts lie on the shelves. Look at one and press {interact}. Take at least two.',
    done: (f) => f.parts >= 2 || f.fused > 0,
  },
  {
    id: 'bench',
    text: 'Carry them to a Fusion Workbench: the pink ◆ on your minimap. {map} shows the whole mall.',
    done: (f) => (f.atBench && f.parts >= 2) || f.fused > 0,
  },
  {
    id: 'fuse',
    text: 'Press {fusion}, put 2 to 4 parts on the bench and fuse them. Nobody knows what comes out!',
    done: (f) => f.fused > 0,
  },
  {
    id: 'wear',
    text: 'Open your backpack with {inventory} and double-click your new item to put it on.',
    // Fusion can also make a snack or junk: then there's nothing to wear, move on.
    done: (f) => f.wearing || (!f.canWear && f.shown > 6),
  },
  {
    id: 'points',
    text: 'Robots, other players and fusions give points. Most points at closing time wins. {scoreboard} shows the score.',
    done: (f) => f.shown > 14,
  },
];

/** Which tip to show: the first one that isn't done, never going back. */
export class TipGuide {
  private index = 0;
  private since = 0;

  /** Call regularly with the current facts. Returns the tip to show, or null when all are done. */
  update(dt: number, facts: Omit<TipFacts, 'shown'>): Tip | null {
    this.since += dt;
    while (this.index < TIPS.length && TIPS[this.index]!.done({ ...facts, shown: this.since })) {
      this.index++;
      this.since = 0;
    }
    return TIPS[this.index] ?? null;
  }

  get position(): number {
    return this.index + 1;
  }
}

/** "Press {interact} now" → text, key, text. Unknown names stay as they are. */
export function splitKeys(text: string): (string | { key: ActionId })[] {
  return text
    .split(/(\{\w+\})/)
    .filter((piece) => piece !== '')
    .map((piece) => {
      const id = /^\{(\w+)\}$/.exec(piece)?.[1];
      const action = ACTIONS.find((a) => a.id === id);
      return action ? { key: action.id } : piece;
    });
}

export class TipBox {
  private readonly root = byId('hud-tip');
  private shown = '';

  show(tip: Tip | null, position: number): void {
    const id = tip?.id ?? '';
    if (id === this.shown) return;
    this.shown = id;
    this.root.hidden = tip === null;
    if (!tip) return;
    const line = el('div', 'tip-text');
    for (const piece of splitKeys(tip.text))
      line.append(typeof piece === 'string' ? piece : keyCap(piece.key));
    this.root.replaceChildren(el('div', 'tip-step', `Tip ${position} of ${TIPS.length}`), line);
  }
}
