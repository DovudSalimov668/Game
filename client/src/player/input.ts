import { BUTTON, MOVEMENT, type MoveInput } from '@overclock/shared';
import { isTyping } from '../ui/dom';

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

/** Keys whose browser default (scrolling, etc.) we block while playing. */
const GAME_KEYS = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'Space',
  'ShiftLeft',
  'ShiftRight',
  'KeyC',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

/** Mouse moves bigger than this in one event are glitches (a known Chrome bug), not real movement. */
const MAX_MOUSE_DELTA = 300;

export class PlayerInput {
  /** Radians per pixel of mouse movement. A settings menu comes in Phase 9. */
  sensitivity = 0.0022;
  yaw = 0;
  pitch = 0;
  onLockChange: (locked: boolean) => void = () => {};
  onLockError: () => void = () => {};
  /** Phase 5: mouse wheel while playing (+1 / -1): switches weapons. */
  onWheel: (direction: 1 | -1) => void = () => {};

  private readonly element: HTMLElement;
  private readonly keys = new Set<string>();
  /** Phase 5: held mouse buttons (0 = left, 2 = right). */
  private readonly mouse = new Set<number>();
  private locked = false;

  constructor(element: HTMLElement) {
    this.element = element;

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.element;
      if (!this.locked) {
        this.keys.clear(); // don't keep walking after Esc
        this.mouse.clear();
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
      this.yaw -= event.movementX * this.sensitivity;
      this.pitch -= event.movementY * this.sensitivity;
      this.pitch = Math.max(-MOVEMENT.PITCH_LIMIT, Math.min(MOVEMENT.PITCH_LIMIT, this.pitch));
    });

    window.addEventListener('keydown', (event) => {
      // Typing in chat: those keys are letters, not movement.
      if (!this.locked || isTyping()) return;
      if (GAME_KEYS.has(event.code)) event.preventDefault();
      this.keys.add(event.code);
    });
    window.addEventListener('keyup', (event) => this.keys.delete(event.code));
    // Mouse buttons only count while the pointer is locked (you're playing):
    // clicking a menu button must not also fire your weapon.
    document.addEventListener('mousedown', (event) => {
      if (this.locked) this.mouse.add(event.button);
    });
    document.addEventListener('mouseup', (event) => this.mouse.delete(event.button));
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
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouse.clear();
    });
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
    this.keys.clear();
    this.mouse.clear();
  }

  /** Right mouse held: aiming (the camera zooms in). */
  get aiming(): boolean {
    return this.locked && this.mouse.has(2);
  }

  /** The current input as a MoveInput for one simulation step. */
  sample(): MoveInput {
    const down = (...codes: string[]) => codes.some((code) => this.keys.has(code));
    const moveZ = (down('KeyW', 'ArrowUp') ? 1 : 0) - (down('KeyS', 'ArrowDown') ? 1 : 0);
    const moveX = (down('KeyD', 'ArrowRight') ? 1 : 0) - (down('KeyA', 'ArrowLeft') ? 1 : 0);
    let buttons = 0;
    if (down('Space')) buttons |= BUTTON.JUMP;
    if (down('ShiftLeft', 'ShiftRight')) buttons |= BUTTON.SPRINT;
    // Crouch is C, not Ctrl: Ctrl+W (crouch + forward) would close the browser tab.
    if (down('KeyC')) buttons |= BUTTON.CROUCH;
    // Phase 5: the attack button travels with the movement step it belongs
    // to, so the server fires from exactly where you were and looked.
    if (this.mouse.has(0)) buttons |= BUTTON.FIRE;
    if (this.mouse.has(2)) buttons |= BUTTON.AIM;
    return { moveX, moveZ, yaw: this.yaw, pitch: this.pitch, buttons };
  }
}
