/**
 * The Phase 0 HUD panel: connection status, ping, FPS, connected devices and the cube.
 *
 * Security rule for ALL UI code: text that came from the network (device labels now, player
 * names and chat later) is only ever set with `textContent`, never `innerHTML`. textContent
 * treats `<img onerror=...>` as harmless letters. ESLint fails the build if innerHTML appears.
 */
import {
  GAME_TITLE,
  colorToCss,
  getRarity,
  type CubeState,
  type PresenceEntry,
} from '@overclock/shared';
import type { ConnectionStatus } from '../net/connection';

/** Tiny DOM helper: creates an element with an optional class and text. */
function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const STATUS_TEXT: Record<ConnectionStatus, { text: string; dot: 'ok' | 'warn' | 'bad' }> = {
  connecting: { text: 'Connecting…', dot: 'warn' },
  connected: { text: 'Connected', dot: 'ok' },
  reconnecting: { text: 'Lost connection, retrying…', dot: 'warn' },
  rejected: { text: 'Disconnected by server', dot: 'bad' },
};

export class StatusPanel {
  private readonly statusDot = el('span', 'status-dot');
  private readonly statusText = el('span');
  private readonly serverValue = el('dd');
  private readonly idValue = el('dd', undefined, '—');
  private readonly pingValue = el('dd', undefined, '—');
  private readonly fpsValue = el('dd', undefined, '—');
  private readonly devicesTitle = el('p', 'section-title', 'Devices online');
  private readonly deviceList = el('ul', 'device-list');
  private readonly cubeLine = el('p', 'cube-line');
  private readonly errorBox = el('p', 'error');
  private readonly toast = el('div', 'roll-toast');
  private toastTimer: ReturnType<typeof setTimeout> | undefined;
  private myId: string | undefined;

  constructor(root: HTMLElement) {
    const panel = el('section', 'panel');
    panel.setAttribute('aria-live', 'polite');
    panel.append(el('h1', undefined, GAME_TITLE), el('p', 'subtitle', 'Phase 0 · pipeline check'));

    const rows = el('dl', 'rows');
    const statusCell = el('dd');
    statusCell.append(this.statusDot, this.statusText);
    rows.append(el('dt', undefined, 'Status'), statusCell);
    rows.append(el('dt', undefined, 'Server'), this.serverValue);
    rows.append(el('dt', undefined, 'Your ID'), this.idValue);
    rows.append(el('dt', undefined, 'Ping'), this.pingValue);
    rows.append(el('dt', undefined, 'FPS'), this.fpsValue);
    panel.append(rows);

    panel.append(this.devicesTitle, this.deviceList);
    panel.append(el('p', 'section-title', 'Loot cube (server-rolled)'), this.cubeLine);
    panel.append(
      el(
        'p',
        'hint',
        'Click the cube (or press Space) to ask the server for a rarity roll. Every connected device sees the same result.',
      ),
    );

    this.errorBox.hidden = true;
    panel.append(this.errorBox);

    root.append(panel, this.toast);
    this.serverValue.textContent = window.location.host;
    this.setStatus('connecting', null);
    this.cubeLine.textContent = 'Waiting for server…';
  }

  setStatus(status: ConnectionStatus, transport: string | null): void {
    const info = STATUS_TEXT[status];
    this.statusDot.className = `status-dot ${info.dot}`;
    this.statusText.textContent = transport ? `${info.text} (${transport})` : info.text;
    if (status !== 'connected') {
      this.pingValue.textContent = '—';
    }
  }

  setMyId(id: string): void {
    this.myId = id;
    this.idValue.textContent = id;
  }

  setPing(roundTripMs: number): void {
    this.pingValue.textContent = `${Math.round(roundTripMs)} ms`;
  }

  setFps(fps: number): void {
    this.fpsValue.textContent = String(fps);
  }

  setDevices(devices: readonly PresenceEntry[]): void {
    this.devicesTitle.textContent = `Devices online (${devices.length})`;
    const items = devices.map((device) => {
      const item = el('li');
      const isMe = device.id === this.myId;
      item.append(
        el('span', isMe ? 'you' : undefined, device.label),
        el('span', 'muted', ` · ${device.id.slice(0, 6)}${isMe ? ' (you)' : ''}`),
      );
      return item;
    });
    this.deviceList.replaceChildren(...items);
  }

  setCube(state: CubeState): void {
    const rarity = getRarity(state.tier);
    const name = el('span', 'rarity-name', rarity.name);
    name.style.color = colorToCss(rarity.color);
    const who = state.rolledBy
      ? ` · roll #${state.rollCount} by ${state.rolledBy}`
      : ' · nobody has rolled yet';
    this.cubeLine.replaceChildren(name, document.createTextNode(who));
  }

  /** Big centered toast for a fresh roll. Quantum gets extra emphasis. */
  showRollToast(state: CubeState): void {
    const rarity = getRarity(state.tier);
    this.toast.textContent = state.tier === 5 ? `★ ${rarity.name.toUpperCase()} ★` : rarity.name;
    this.toast.style.color = colorToCss(rarity.color);
    this.toast.classList.add('visible');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toast.classList.remove('visible'), 1400);
  }

  showError(message: string | null): void {
    this.errorBox.textContent = message ?? '';
    this.errorBox.hidden = message === null;
  }
}
