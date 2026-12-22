import {
  ACTIONS,
  DEFAULT_BINDINGS,
  isBindable,
  keyName,
  mouseCode,
  rebind,
  type ActionId,
} from '../player/bindings';
import {
  DEFAULT_SETTINGS,
  LIMITS,
  PRESETS,
  QUALITY,
  type PresetId,
  type Settings,
  type SettingsStore,
} from '../settings';
import { byId, el } from './dom';

const PRESET_NAMES: Record<PresetId, { name: string; about: string }> = {
  low: { name: 'Low', about: 'For weak laptops: fewer pixels, shorter view, no shadows.' },
  medium: { name: 'Medium', about: 'Full resolution and simple shadows. The right one for most.' },
  high: { name: 'High', about: 'Real shadows, the whole view, more particles. For a gaming GPU.' },
};

/**
 * Phase 9: the settings screen. Everything applies at once, so you can see and
 * hear what you're changing; there is no "save" button to forget.
 */
export class SettingsScreen {
  private readonly root = byId('settings');
  private readonly options = byId('settings-options');
  private readonly keys = byId('settings-keys');
  private readonly hint = byId('settings-hint');
  /** The action waiting for its new key. */
  private capturing: ActionId | null = null;
  private onClose: () => void = () => {};

  constructor(
    private readonly store: SettingsStore,
    /** Plays a short sound, so volume sliders can be heard. */
    private readonly testSound: (channel: keyof Settings['volume']) => void,
    /** Did the WebGL context start with smooth edges? (Changing that needs a reload.) */
    private readonly startedWithAntialias: boolean,
  ) {
    byId('settings-done').addEventListener('click', () => this.close());
    byId('settings-reset').addEventListener('click', () => {
      this.store.update(structuredClone(DEFAULT_SETTINGS));
      this.render();
      this.say('Everything is back to normal.');
    });
    // Capture phase: this runs before the game's own key handler, so pressing
    // "E" to bind E doesn't also do whatever E does now.
    window.addEventListener('keydown', (event) => this.onKey(event), { capture: true });
    this.root.addEventListener('mousedown', (event) => this.onMouse(event), { capture: true });
    this.root.addEventListener('contextmenu', (event) => event.preventDefault());
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(onClose: () => void): void {
    this.onClose = onClose;
    this.capturing = null;
    this.say('');
    this.render();
    this.root.hidden = false;
    byId('settings-done').focus();
  }

  close(): void {
    if (!this.isOpen) return;
    this.capturing = null;
    // A slider that keeps the focus would swallow the game keys (see isTyping).
    (document.activeElement as HTMLElement | null)?.blur();
    this.root.hidden = true;
    this.onClose();
  }

  private say(text: string): void {
    this.hint.textContent = text;
  }

  // -------------------------------------------------------- key capture --

  private onKey(event: KeyboardEvent): void {
    if (!this.isOpen) return;
    if (this.capturing) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      if (event.code === 'Escape') this.stopCapture('Nothing changed.');
      else this.assign(event.code);
      return;
    }
    if (event.code === 'Escape') {
      event.stopImmediatePropagation();
      this.close();
    }
  }

  private onMouse(event: MouseEvent): void {
    if (!this.capturing) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    // The click that follows this mousedown must not press a button here.
    this.root.addEventListener(
      'click',
      (click) => {
        click.preventDefault();
        click.stopImmediatePropagation();
      },
      { capture: true, once: true },
    );
    this.assign(mouseCode(event.button));
  }

  private assign(code: string): void {
    const action = this.capturing!;
    if (!isBindable(code)) {
      this.say(`${keyName(code)} belongs to the browser or to Windows. Pick another key.`);
      return;
    }
    const { bindings, swapped } = rebind(this.store.value.bindings, action, code);
    this.store.update({ bindings });
    const other = ACTIONS.find((a) => a.id === swapped);
    this.stopCapture(
      other ? `${keyName(code)} was used by "${other.label}": the two swapped keys.` : 'Saved.',
    );
  }

  private stopCapture(message: string): void {
    this.capturing = null;
    this.say(message);
    this.renderKeys();
  }

  // ------------------------------------------------------------- drawing --

  private render(): void {
    this.renderOptions();
    this.renderKeys();
  }

  private renderOptions(): void {
    const s = this.store.value;
    const set = (change: Partial<Settings>) => this.store.update(change);

    const graphics = group('Graphics');
    const chips = el('div', 'chips');
    const about = el('p', 'hint', PRESET_NAMES[s.preset].about);
    const reload = el('p', 'hint warn', 'Reload the page to change the smooth edges.');
    const needsReload = () => {
      reload.hidden = QUALITY[this.store.value.preset].antialias === this.startedWithAntialias;
    };
    needsReload();
    for (const id of PRESETS) {
      const chip = el('button', `chip${id === s.preset ? ' selected' : ''}`, PRESET_NAMES[id].name);
      chip.type = 'button';
      chip.setAttribute('aria-pressed', String(id === s.preset));
      chip.addEventListener('click', () => {
        set({ preset: id });
        about.textContent = PRESET_NAMES[id].about;
        needsReload();
        for (const other of chips.children) {
          other.classList.toggle('selected', other === chip);
          other.setAttribute('aria-pressed', String(other === chip));
        }
      });
      chips.append(chip);
    }
    graphics.append(chips, about, reload);
    graphics.append(
      slider(
        'Field of view',
        s.fov,
        LIMITS.fov,
        1,
        (v) => `${v}°`,
        (fov) => set({ fov }),
      ),
      toggle('Show FPS', s.showFps, (showFps) => set({ showFps })),
    );

    const mouse = group('Mouse and map');
    mouse.append(
      slider(
        'Mouse speed',
        s.sensitivity,
        LIMITS.sensitivity,
        0.05,
        (v) => v.toFixed(2),
        (sensitivity) => set({ sensitivity }),
      ),
      toggle('Invert up and down', s.invertY, (invertY) => set({ invertY })),
      toggle('Minimap turns with you', s.rotateMap, (rotateMap) => set({ rotateMap })),
    );

    const help = group('Help');
    help.append(toggle('Show tips for new players', s.tips, (tips) => set({ tips })));

    const sound = group('Sound');
    const channels = [
      ['master', 'Everything'],
      ['effects', 'Effects'],
      ['music', 'Music and hum'],
      ['announcer', 'Announcements'],
    ] as const;
    for (const [channel, label] of channels) {
      sound.append(
        slider(
          label,
          Math.round(s.volume[channel] * 100),
          [0, 100],
          5,
          (v) => `${v}%`,
          (v) => set({ volume: { ...this.store.value.volume, [channel]: v / 100 } }),
          () => this.testSound(channel),
        ),
      );
    }
    sound.append(
      toggle('Read announcements aloud', s.paVoice, (paVoice) => {
        set({ paVoice });
        if (paVoice) this.testSound('announcer');
      }),
    );
    this.options.replaceChildren(graphics, mouse, sound, help);
  }

  private renderKeys(): void {
    const { bindings } = this.store.value;
    const groups = [...new Set(ACTIONS.map((a) => a.group))].map((name) => {
      const box = group(name);
      for (const action of ACTIONS) {
        if (action.group !== name) continue;
        const waiting = this.capturing === action.id;
        const line = el('div', 'key-row');
        const button = el(
          'button',
          `key-button${waiting ? ' waiting' : ''}`,
          waiting ? 'Press a key…' : keyName(bindings[action.id]),
        );
        button.type = 'button';
        button.setAttribute('aria-label', `${action.label}: ${keyName(bindings[action.id])}`);
        button.classList.toggle('changed', bindings[action.id] !== DEFAULT_BINDINGS[action.id]);
        button.addEventListener('click', () => {
          this.capturing = action.id;
          this.say(`Press the new key or mouse button for "${action.label}". Esc cancels.`);
          this.renderKeys();
        });
        line.append(el('span', '', action.label), button);
        box.append(line);
      }
      return box;
    });
    const reset = el('button', 'btn small', 'Reset keys');
    reset.type = 'button';
    reset.addEventListener('click', () => {
      this.store.update({ bindings: { ...DEFAULT_BINDINGS } });
      this.stopCapture('The keys are back to normal.');
    });
    this.keys.replaceChildren(...groups, reset);
  }
}

function group(title: string): HTMLFieldSetElement {
  const box = el('fieldset', 'custom-group');
  box.append(el('legend', '', title));
  return box;
}

function slider(
  label: string,
  value: number,
  [min, max]: readonly [number, number],
  step: number,
  format: (value: number) => string,
  onInput: (value: number) => void,
  onRelease?: () => void,
): HTMLElement {
  const row = el('label', 'setting-row');
  const input = el('input');
  input.type = 'range';
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.value = String(value);
  const shown = el('span', 'custom-value', format(value));
  input.addEventListener('input', () => {
    shown.textContent = format(Number(input.value));
    onInput(Number(input.value));
  });
  if (onRelease) input.addEventListener('change', onRelease);
  row.append(el('span', '', label), input, shown);
  return row;
}

function toggle(label: string, value: boolean, onChange: (value: boolean) => void): HTMLElement {
  const row = el('label', 'setting-row check');
  const input = el('input');
  input.type = 'checkbox';
  input.checked = value;
  input.addEventListener('change', () => onChange(input.checked));
  row.append(input, el('span', '', label));
  return row;
}
