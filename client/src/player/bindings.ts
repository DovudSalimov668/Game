/**
 * Phase 9: which key does what, and changing it.
 *
 * A key is stored as its CODE ("KeyE" = the key where E is on an English
 * keyboard), like in input.ts, so bindings survive switching the keyboard
 * language. Mouse buttons are "Mouse0" (left), "Mouse1" (middle), "Mouse2"
 * (right), "Mouse3" and "Mouse4" (the side buttons).
 */
export const ACTIONS = [
  { id: 'forward', label: 'Walk forward', group: 'Move', key: 'KeyW' },
  { id: 'back', label: 'Walk back', group: 'Move', key: 'KeyS' },
  { id: 'left', label: 'Walk left', group: 'Move', key: 'KeyA' },
  { id: 'right', label: 'Walk right', group: 'Move', key: 'KeyD' },
  { id: 'jump', label: 'Jump / hover', group: 'Move', key: 'Space' },
  { id: 'sprint', label: 'Sprint', group: 'Move', key: 'ShiftLeft' },
  { id: 'crouch', label: 'Crouch (hold)', group: 'Move', key: 'KeyC' },
  { id: 'fire', label: 'Attack', group: 'Fight', key: 'Mouse0' },
  { id: 'aim', label: 'Aim', group: 'Fight', key: 'Mouse2' },
  { id: 'switch', label: 'Switch weapon', group: 'Fight', key: 'KeyX' },
  { id: 'vent', label: 'Vent weapon heat', group: 'Fight', key: 'KeyR' },
  { id: 'gadget1', label: 'Gadget 1', group: 'Fight', key: 'KeyG' },
  { id: 'gadget2', label: 'Gadget 2', group: 'Fight', key: 'KeyT' },
  { id: 'interact', label: 'Pick up / hold: open', group: 'Items', key: 'KeyE' },
  { id: 'fusion', label: 'Fusion Workbench', group: 'Items', key: 'KeyF' },
  { id: 'inventory', label: 'Backpack', group: 'Items', key: 'Tab' },
  { id: 'drop', label: 'Drop one', group: 'Items', key: 'KeyQ' },
  { id: 'slot1', label: 'Hotbar 1', group: 'Items', key: 'Digit1' },
  { id: 'slot2', label: 'Hotbar 2', group: 'Items', key: 'Digit2' },
  { id: 'slot3', label: 'Hotbar 3', group: 'Items', key: 'Digit3' },
  { id: 'slot4', label: 'Hotbar 4', group: 'Items', key: 'Digit4' },
  { id: 'slot5', label: 'Hotbar 5', group: 'Items', key: 'Digit5' },
  { id: 'map', label: 'Full map', group: 'View', key: 'KeyM' },
  { id: 'ping', label: 'Ping', group: 'View', key: 'Mouse1' },
  { id: 'camera', label: 'First / third person', group: 'View', key: 'KeyV' },
  { id: 'scoreboard', label: 'Scoreboard (hold)', group: 'View', key: 'Backquote' },
  { id: 'collection', label: 'Collection log', group: 'View', key: 'KeyJ' },
  { id: 'chat', label: 'Chat', group: 'View', key: 'Enter' },
] as const;

export type ActionId = (typeof ACTIONS)[number]['id'];
export type Bindings = Record<ActionId, string>;

export const DEFAULT_BINDINGS = Object.freeze(
  Object.fromEntries(ACTIONS.map((a) => [a.id, a.key])) as Bindings,
);

/**
 * Keys that can't be used:
 *  - Escape always frees the mouse (the browser insists), F3 is the debug overlay,
 *  - F5, F11, F12 belong to the browser,
 *  - Ctrl, Alt and the Windows key: Ctrl+W closes the tab, Alt opens the menu
 *    bar, Windows opens the start menu. A page can't prevent any of those.
 */
const RESERVED = new Set([
  'Escape',
  'F3',
  'F5',
  'F6',
  'F11',
  'F12',
  'ControlLeft',
  'ControlRight',
  'AltLeft',
  'AltRight',
  'MetaLeft',
  'MetaRight',
  'ContextMenu',
  'PrintScreen',
]);

/** Letters, digits, punctuation, Space, Tab, arrows, numpad, F-keys, mouse buttons. */
const CODE = /^[A-Z][A-Za-z0-9]{1,24}$/;

export function isBindable(code: string): boolean {
  return CODE.test(code) && !RESERVED.has(code) && !/^Mouse[5-9]/.test(code);
}

/**
 * Gives `action` a new key. If another action uses that key, the two swap, so
 * nothing ever ends up without a key. Returns the new bindings and who swapped.
 */
export function rebind(
  bindings: Bindings,
  action: ActionId,
  code: string,
): { bindings: Bindings; swapped: ActionId | null } {
  if (!isBindable(code) || bindings[action] === code) return { bindings, swapped: null };
  const next = { ...bindings };
  const other = ACTIONS.find((a) => a.id !== action && bindings[a.id] === code)?.id ?? null;
  if (other) next[other] = bindings[action];
  next[action] = code;
  return { bindings: next, swapped: other };
}

/** Saved bindings can be old or edited by hand: keep the good ones, never two on one key. */
export function repairBindings(saved: unknown): Bindings {
  const out = { ...DEFAULT_BINDINGS };
  if (typeof saved !== 'object' || saved === null) return out;
  const wanted = saved as Record<string, unknown>;
  for (const { id } of ACTIONS) {
    const code = Object.hasOwn(wanted, id) ? wanted[id] : undefined;
    if (typeof code === 'string' && isBindable(code)) out[id] = code;
  }
  // Two actions on one key: the later one gets its default back, or any free default.
  const used = new Set<string>();
  for (const { id } of ACTIONS) {
    if (used.has(out[id])) {
      const free = [DEFAULT_BINDINGS[id], ...ACTIONS.map((a) => a.key)].find(
        (code) => !used.has(code) && !ACTIONS.some((a) => a.id !== id && out[a.id] === code),
      );
      out[id] = free ?? DEFAULT_BINDINGS[id];
    }
    used.add(out[id]);
  }
  return out;
}

const NAMES: Record<string, string> = {
  Space: 'Space',
  ShiftLeft: 'Shift',
  ShiftRight: 'Right Shift',
  Backquote: '` ~',
  ControlLeft: 'Ctrl',
  ControlRight: 'Ctrl',
  AltLeft: 'Alt',
  AltRight: 'Alt',
  MetaLeft: 'The Windows key',
  MetaRight: 'The Windows key',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Semicolon: ';',
  Quote: "'",
  Backslash: '\\',
  Comma: ',',
  Period: '.',
  Slash: '/',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  CapsLock: 'Caps Lock',
  Mouse0: 'Left mouse',
  Mouse1: 'Middle mouse',
  Mouse2: 'Right mouse',
  Mouse3: 'Mouse 4',
  Mouse4: 'Mouse 5',
};

/** What's printed on the key: "KeyE" → "E", "Digit1" → "1", "Mouse2" → "Right mouse". */
export function keyName(code: string): string {
  const named = NAMES[code];
  if (named) return named;
  const letter = /^(?:Key|Digit)(.)$/.exec(code);
  if (letter) return letter[1]!;
  const numpad = /^Numpad(.+)$/.exec(code);
  if (numpad) return `Num ${numpad[1]}`;
  return code;
}

/** The code of a mouse button event, in the same form as key codes. */
export const mouseCode = (button: number): string => `Mouse${button}`;
