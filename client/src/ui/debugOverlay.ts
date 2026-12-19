/**
 * F3 debug overlay: FPS, position, floor, draw calls and more. Like Minecraft's F3 screen,
 * it's the first place to look when something feels off ("is it the GPU or the network?").
 * Updated a few times per second, not every frame, so reading it doesn't cost performance.
 */
import { el } from './dom';

export class DebugOverlay {
  private readonly root = el('pre', 'debug');
  private visible = false;

  constructor(parent: HTMLElement) {
    this.root.hidden = true;
    parent.append(this.root);
  }

  get isVisible(): boolean {
    return this.visible;
  }

  toggle(): void {
    this.visible = !this.visible;
    this.root.hidden = !this.visible;
  }

  /** One string per line. textContent: the lines can never be interpreted as HTML. */
  setLines(lines: readonly string[]): void {
    if (this.visible) this.root.textContent = lines.join('\n');
  }
}
