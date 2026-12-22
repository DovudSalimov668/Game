import { BUTTON, MOVEMENT, type MoveInput } from '@overclock/shared';
import { isTyping } from '../ui/dom';
import { ACTIONS, DEFAULT_BINDINGS, mouseCode, type ActionId, type Bindings } from './bindings';

/**
 * Keyboard + mouse input for the local player.
 *
 * We use `event.code` ("KeyW"), not `event.key` ("w"). `code` is the PHYSICAL
 * key, so WASD stays in the same place on a Russian, Tajik or AZERTY layout,
 * and switching keyboard language mid-game doesn't break movement.
 *
 * Mouse look uses the Pointer Lock API: the cursor disappears and we get raw
 * mouse movement (movementX/Y) instead of a position that stops at the screen
 * edge. Browsers only allow locking after a click, and Esc always unlocks
 * (a security rule so a page can't trap your mouse).
 */

/** Mouse moves bigger than this in one event are glitches (a known Chrome bug), not real movement. */
const MAX_MOUSE_DELTA = 300;

/** Radians per pixel of mouse movement at sensitivity 1. */
const RADIANS_PER_PIXEL = 0.0022;

/** Keys that do the same as the bound one, as long as nothing else uses them. */
export const ALSO: Partial<Record<ActionId, readonly string[]>> = {
  forward: ['ArrowUp'],
  back: ['ArrowDown'],
  left: ['ArrowLeft'],
  right: ['ArrowRight'],
  sprint: ['ShiftRight'],
  // Touchpads have no middle button.
  ping: ['KeyZ'],
};

export class PlayerInput {
  /** Phase 9: from the settings. 1 = normal speed. */
  sensitivity = 1;
  invertY = false;
  /** Slower while aiming, so zooming in doesn't feel twitchy. */
  aimSlowdown = 0.75;
  yaw = 0;
  pitch = 0;
  onLockChange: (locked: boolean) => void = () => {};
  onLockError: () => void = () => {};
  /** Phase 9: a mouse button bound to an action went down or up while playing. */
  onMouseAction: (action: ActionId, down: boolean) => void = () => {};
  /** Phase 5: mouse wheel while playing (+1 / -1): switches weapons. */
  onWheel: (direction: 1 | -1) => void = () => {};

  private readonly element: HTMLElement;
  /** Codes held right now: keys ("KeyW") and mouse buttons ("Mouse0"). */
  private readonly held = new Set<string>();
  /** Phase 9: key code → action, rebuilt when the bindings change. */
  private readonly actions = new Map<string, ActionId>();
  private locked = false;

  constructor(element: HTMLElement) {
    this.element = element;
    this.setBindings(DEFAULT_BINDINGS);

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.element;
      if (!this.locked) {
        this.held.clear(); // don't keep walking after Esc
      }
      this.onLockChange(this.locked);
    });
    document.addEventListener('pointerlockerror', () => this.onLockError());

    document.addEventListener('mousemove', (event) => {
      if (!this.locked) return;
      if (
        Math.abs(event.movementX) > MAX_MOUSE_DELTA ||
        Math.abs(event.movementY) > MAX_MOUSE_DELTA
      )
        return;
      const speed = RADIANS_PER_PIXEL * this.sensitivity * (this.aiming ? this.aimSlowdown : 1);
      this.yaw -= event.movementX * speed;
      this.pitch -= event.movementY * speed * (this.invertY ? -1 : 1);
      this.pitch = Math.max(-MOVEMENT.PITCH_LIMIT, Math.min(MOVEMENT.PITCH_LIMIT, this.pitch));
    });

    window.addEventListener('keydown', (event) => {
      // Typing in chat: those keys are letters, not movement.
      if (!this.locked || isTyping()) return;
      // Space scrolls, Tab jumps to a button, "'" opens Firefox's search...
      if (this.actions.has(event.code)) event.preventDefault();
      this.held.add(event.code);
    });
    window.addEventListener('keyup', (event) => this.held.delete(event.code));
    // Mouse buttons only count while the pointer is locked (you're playing):
    // clicking a menu button must not also fire your weapon.
    document.addEventListener('mousedown', (event) => {
      if (!this.locked) return;
      if (event.button !== 0) event.preventDefault(); // middle click would start auto-scrolling
      const code = mouseCode(event.button);
      this.held.add(code);
      const action = this.actions.get(code);
      if (action) this.onMouseAction(action, true);
    });
    document.addEventListener('mouseup', (event) => {
      const code = mouseCode(event.button);
      // The side buttons go "back" and "forward" in the browser: not while playing.
      if (this.locked && event.button > 2) event.preventDefault();
      const action = this.actions.get(code);
      if (this.held.delete(code) && action) this.onMouseAction(action, false);
    });
    document.addEventListener(
      'wheel',
      (event) => {
        if (!this.locked || event.deltaY === 0) return;
        this.onWheel(event.deltaY > 0 ? 1 : -1);
      },
      { passive: true },
    );
    // Right-click would open the browser's menu over the game.
    this.element.addEventListener('contextmenu', (event) => event.preventDefault());
    // Alt+Tab while holding W: we never get the keyup, so forget everything.
    window.addEventListener('blur', () => this.held.clear());
  }

  setBindings(bindings: Bindings): void {
    this.actions.clear();
    for (const { id } of ACTIONS) this.actions.set(bindings[id], id);
    for (const { id } of ACTIONS)
      for (const code of ALSO[id] ?? []) if (!this.actions.has(code)) this.actions.set(code, id);
    this.held.clear();
  }

  /** What a key does, or null. */
  actionOf(code: string): ActionId | null {
    return this.actions.get(code) ?? null;
  }

  private isDown(action: ActionId): boolean {
    for (const code of this.held) if (this.actions.get(code) === action) return true;
    return false;
  }

  get isLocked(): boolean {
    return this.locked;
  }

  /** Must be called from a click (browsers refuse pointer lock otherwise). */
  requestLock(): void {
    // `unadjustedMovement` asks for raw mouse input without Windows' pointer
    // acceleration, which makes aiming consistent. Not every browser supports
    // it, so fall back to a plain lock if the first request fails.
    try {
      const result = this.element.requestPointerLock({ unadjustedMovement: true }) as unknown;
      if (result instanceof Promise) {
        result.catch(() => {
          this.element.requestPointerLock()?.catch?.(() => this.onLockError());
        });
      }
    } catch {
      this.element.requestPointerLock();
    }
  }

  setLook(yaw: number, pitch: number): void {
    this.yaw = yaw;
    this.pitch = pitch;
  }

  /** Forget held keys (e.g. when chat opens, so you don't keep walking). */
  releaseKeys(): void {
    this.held.clear();
  }

  /** Right mouse held: aiming (the camera zooms in). */
  get aiming(): boolean {
    return this.locked && this.isDown('aim');
  }

  /** The current input as a MoveInput for one simulation step. */
  sample(): MoveInput {
    const down = (action: ActionId) => (this.isDown(action) ? 1 : 0);
    const moveZ = down('forward') - down('back');
    const moveX = down('right') - down('left');
    let buttons = 0;
    if (down('jump')) buttons |= BUTTON.JUMP;
    if (down('sprint')) buttons |= BUTTON.SPRINT;
    // Crouch is C, not Ctrl: Ctrl+W (crouch + forward) would close the browser tab.
    if (down('crouch')) buttons |= BUTTON.CROUCH;
    // Phase 5: the attack button travels with the movement step it belongs
    // to, so the server fires from exactly where you were and looked.
    if (down('fire')) buttons |= BUTTON.FIRE;
    if (down('aim')) buttons |= BUTTON.AIM;
    return { moveX, moveZ, yaw: this.yaw, pitch: this.pitch, buttons };
  }
}
