/**
 * Keyboard and mouse input with Pointer Lock.
 *
 * Pointer Lock hides the cursor and reports raw mouse movement (movementX/Y) instead of a
 * position, so you can turn forever without hitting the edge of the screen. The browser only
 * grants it after a user click, and Esc always releases it (a security rule: a page must
 * never trap your mouse).
 */
import { GAME_KEY_CODES, clampMouseDelta } from './inputMapping';

export interface InputCallbacks {
  /** Pointer lock was gained (true) or lost (false). */
  onLockChange(locked: boolean): void;
  /** The browser refused pointer lock (e.g. clicked again too soon after Esc). */
  onLockError(): void;
  /** A key was pressed once (not repeated while held). */
  onKeyPress(code: string): void;
}

export class Input {
  /** Physical key codes currently held. */
  readonly pressed = new Set<string>();
  private mouseDX = 0;
  private mouseDY = 0;
  private locked = false;
  private readonly abort = new AbortController();

  constructor(
    private readonly element: HTMLElement,
    private readonly callbacks: InputCallbacks,
  ) {
    const signal = this.abort.signal;
    window.addEventListener('keydown', (e) => this.handleKeyDown(e), { signal });
    window.addEventListener('keyup', (e) => this.pressed.delete(e.code), { signal });
    // Losing focus (Alt+Tab, clicking another window) means we never get the keyup events:
    // forget held keys so the player doesn't keep running on their own.
    window.addEventListener('blur', () => this.releaseAll(), { signal });
    document.addEventListener('mousemove', (e) => this.handleMouseMove(e), { signal });
    document.addEventListener('pointerlockchange', () => this.handleLockChange(), { signal });
    document.addEventListener('pointerlockerror', () => callbacks.onLockError(), { signal });
  }

  get isLocked(): boolean {
    return this.locked;
  }

  /** Must be called from a click handler (browsers require a user gesture). */
  requestLock(): void {
    // Ask for raw, unaccelerated mouse input when the browser supports it (Chromium).
    // Others reject that option, so fall back to a plain lock.
    try {
      const result = this.element.requestPointerLock({ unadjustedMovement: true }) as
        Promise<void> | undefined;
      // Older browsers return undefined instead of a promise.
      result?.catch(() => {
        const fallback = this.element.requestPointerLock() as Promise<void> | undefined;
        fallback?.catch(() => this.callbacks.onLockError());
      });
    } catch {
      this.callbacks.onLockError();
    }
  }

  /** Returns the mouse movement since the last call and resets it. */
  consumeMouseDelta(): { dx: number; dy: number } {
    const delta = { dx: this.mouseDX, dy: this.mouseDY };
    this.mouseDX = 0;
    this.mouseDY = 0;
    return delta;
  }

  dispose(): void {
    this.abort.abort();
    if (document.pointerLockElement === this.element) document.exitPointerLock();
  }

  private handleKeyDown(e: KeyboardEvent): void {
    // F3 is "find next" in browsers; we use it for the debug overlay instead.
    if (e.code === 'F3') e.preventDefault();
    if (this.locked && GAME_KEY_CODES.has(e.code)) {
      // Stop Space from scrolling and Shift/arrows from doing browser things mid-game.
      e.preventDefault();
    }
    if (this.locked || e.code === 'F3') {
      if (!e.repeat) this.callbacks.onKeyPress(e.code);
    }
    if (this.locked) this.pressed.add(e.code);
  }

  private handleMouseMove(e: MouseEvent): void {
    if (!this.locked) return;
    this.mouseDX += clampMouseDelta(e.movementX);
    this.mouseDY += clampMouseDelta(e.movementY);
  }

  private handleLockChange(): void {
    this.locked = document.pointerLockElement === this.element;
    if (!this.locked) this.releaseAll();
    this.callbacks.onLockChange(this.locked);
  }

  private releaseAll(): void {
    this.pressed.clear();
    this.mouseDX = 0;
    this.mouseDY = 0;
  }
}
