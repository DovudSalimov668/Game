import {
  ACTIONS,
  DEFAULT_BINDINGS,
  keyName,
  type ActionId,
  type Bindings,
} from '../player/bindings';
import { byId, el } from './dom';

/**
 * Phase 9: prompts always name the key YOU chose. In the page, an element with
 * data-key="interact" gets the name of that key as its text; code that builds
 * a sentence uses keyLabel('interact').
 */
let current: Bindings = DEFAULT_BINDINGS;

export function keyLabel(action: ActionId): string {
  return keyName(current[action]);
}

/** A <kbd> that keeps showing the right key when the bindings change. */
export function keyCap(action: ActionId): HTMLElement {
  const cap = el('kbd', '', keyLabel(action));
  cap.dataset.key = action;
  return cap;
}

export function setKeyLabels(bindings: Bindings): void {
  current = bindings;
  for (const node of document.querySelectorAll<HTMLElement>('[data-key]')) {
    node.textContent = keyLabel(node.dataset.key as ActionId);
  }
}

/** The list of controls on the "Click to play" screen, built from the same table as the settings. */
export function buildControlsList(): void {
  const groups = [...new Set(ACTIONS.map((a) => a.group))];
  byId('controls-list').replaceChildren(
    ...groups.map((group) => {
      const box = el('div', 'controls-group');
      box.append(el('h3', '', group));
      for (const action of ACTIONS) {
        // The hotbar is one line, not five.
        if (action.group !== group || /^slot[2-5]$/.test(action.id)) continue;
        const line = el('div', 'control-line');
        const keys = el('span', 'control-keys');
        keys.append(keyCap(action.id));
        if (action.id === 'slot1') keys.append(el('span', '', ' … '), keyCap('slot5'));
        if (action.id === 'ping') keys.append(el('span', '', ' or '), el('kbd', '', 'Z'));
        line.append(keys, el('span', '', action.id === 'slot1' ? 'Eat / drink' : action.label));
        box.append(line);
      }
      return box;
    }),
  );
}
