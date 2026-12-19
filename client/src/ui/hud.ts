/**
 * In-game HUD: crosshair, stamina bar, and a location label ("Floor 1 · ByteForge PC").
 * DOM elements are only touched when a value actually changes: writing to the DOM every
 * frame forces the browser to redo layout work for nothing.
 */
import { MOVEMENT } from '@overclock/shared';
import { el } from './dom';

export class Hud {
  private readonly root = el('div', 'hud');
  private readonly staminaWrap = el('div', 'stamina');
  private readonly staminaFill = el('div', 'stamina-fill');
  private readonly location = el('div', 'location');
  private readonly hint = el('div', 'hud-hint', 'F3 debug · Esc menu');
  private lastStamina = -1;
  private lastExhausted = false;
  private lastLocation = '';

  constructor(parent: HTMLElement) {
    this.staminaWrap.append(this.staminaFill);
    this.root.append(el('div', 'crosshair'), this.staminaWrap, this.location, this.hint);
    parent.append(this.root);
    this.setVisible(false);
  }

  setVisible(visible: boolean): void {
    this.root.hidden = !visible;
  }

  setStamina(stamina: number, exhausted: boolean): void {
    const rounded = Math.round(stamina);
    if (rounded === this.lastStamina && exhausted === this.lastExhausted) return;
    this.lastStamina = rounded;
    this.lastExhausted = exhausted;
    this.staminaFill.style.width = `${(rounded / MOVEMENT.staminaMax) * 100}%`;
    // Hidden when full, so the screen stays clean while walking.
    this.staminaWrap.classList.toggle('full', rounded >= MOVEMENT.staminaMax);
    this.staminaWrap.classList.toggle('exhausted', exhausted);
  }

  setLocation(text: string): void {
    if (text === this.lastLocation) return;
    this.lastLocation = text;
    this.location.textContent = text;
    // Restart the fade-in animation on every change.
    this.location.classList.remove('changed');
    void this.location.offsetWidth;
    this.location.classList.add('changed');
  }
}
