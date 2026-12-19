/**
 * Pure keyboard → movement mapping, separate from the DOM code so it can be unit tested.
 *
 * Keys are identified by `KeyboardEvent.code` (the physical key position), not `key` (the
 * character). That way WASD works on AZERTY, QWERTZ and Cyrillic layouts too: the key in the
 * "W position" is always "KeyW".
 */
import type { MoveInput } from '@overclock/shared';

export const KEY_BINDINGS = {
  forward: ['KeyW', 'ArrowUp'],
  backward: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  jump: ['Space'],
  sprint: ['ShiftLeft', 'ShiftRight'],
  // Crouch is C (hold). Not Ctrl: Ctrl+W closes the browser tab mid-game.
  crouch: ['KeyC'],
} as const;

export type Action = keyof typeof KEY_BINDINGS;

/** Codes the game uses while playing; the browser's default action is blocked for these. */
export const GAME_KEY_CODES: ReadonlySet<string> = new Set(Object.values(KEY_BINDINGS).flat());

export function isActionDown(pressed: ReadonlySet<string>, action: Action): boolean {
  return KEY_BINDINGS[action].some((code) => pressed.has(code));
}

/** Builds the movement input for this frame from the set of held keys and the view yaw. */
export function moveInputFromKeys(pressed: ReadonlySet<string>, yaw: number): MoveInput {
  const axis = (positive: Action, negative: Action) =>
    (isActionDown(pressed, positive) ? 1 : 0) - (isActionDown(pressed, negative) ? 1 : 0);
  return {
    moveX: axis('right', 'left'),
    moveZ: axis('forward', 'backward'),
    yaw,
    jump: isActionDown(pressed, 'jump'),
    sprint: isActionDown(pressed, 'sprint'),
    crouch: isActionDown(pressed, 'crouch'),
  };
}

/** Largest mouse movement accepted from one event, in pixels. */
export const MAX_MOUSE_DELTA = 250;

/**
 * Some browser/OS combinations occasionally report a huge bogus mouse jump while the pointer
 * is locked (a known Chrome-on-Windows issue), which would spin the camera instantly.
 * Clamping each event's delta hides those spikes; real hand movement never gets near it.
 */
export function clampMouseDelta(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-MAX_MOUSE_DELTA, Math.min(MAX_MOUSE_DELTA, value));
}
