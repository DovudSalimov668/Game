/**
 * The "click to play" screen. Shown at start and whenever the mouse is released (Esc).
 * Browsers only allow Pointer Lock from a click, which is why this screen exists at all.
 */
import { GAME_TITLE } from '@overclock/shared';
import { el } from './dom';

const CONTROLS: readonly [string, string][] = [
  ['W A S D', 'Move'],
  ['Mouse', 'Look around'],
  ['Shift', 'Sprint (uses stamina)'],
  ['Space', 'Jump'],
  ['C (hold)', 'Crouch'],
  ['F3', 'Debug info'],
  ['Esc', 'Release the mouse'],
];

export class Overlay {
  private readonly root = el('div', 'overlay');
  private readonly playButton = el('button', 'play-button', 'Click to play');
  private readonly message = el('p', 'overlay-message');
  private readonly error = el('p', 'error');
  private readonly net = el('p', 'overlay-net');
  private readonly seed = el('p', 'overlay-seed');

  constructor(parent: HTMLElement, onPlay: () => void) {
    const card = el('div', 'overlay-card');
    card.append(
      el('h1', 'overlay-title', GAME_TITLE),
      el('p', 'overlay-subtitle', 'Phase 1 · After-hours walk-through'),
    );
    this.playButton.type = 'button';
    this.playButton.addEventListener('click', onPlay);
    card.append(this.playButton, this.message);

    const controls = el('dl', 'controls');
    for (const [keys, action] of CONTROLS) {
      controls.append(el('dt', undefined, keys), el('dd', undefined, action));
    }
    card.append(controls, this.seed, this.net, this.error);
    this.error.hidden = true;
    this.message.hidden = true;
    this.root.append(card);
    parent.append(this.root);
  }

  show(): void {
    this.root.hidden = false;
  }

  hide(): void {
    this.root.hidden = true;
  }

  setPlayEnabled(enabled: boolean): void {
    this.playButton.disabled = !enabled;
  }

  /** A short note under the button (e.g. "click again"). */
  setMessage(text: string | null): void {
    this.message.textContent = text ?? '';
    this.message.hidden = text === null;
  }

  setSeed(label: string): void {
    this.seed.textContent = `Mall seed: ${label}  ·  change it with ?seed=anything in the address bar`;
  }

  setNetwork(text: string): void {
    this.net.textContent = text;
  }

  showError(text: string | null): void {
    this.error.textContent = text ?? '';
    this.error.hidden = text === null;
  }
}
