import type { ConnectionStatus } from '../net/NetClient';
import { byId } from './dom';

/**
 * HTML overlay on top of the 3D canvas: crosshair, stamina bar, connection
 * pill, the "click to play" screen and short toast messages.
 *
 * SECURITY RULE for all UI code: text from other players or the network is
 * only ever written with `textContent`, never `innerHTML` (prevents XSS).
 */
export interface Hud {
  setConnection(
    status: ConnectionStatus,
    detail: string,
    players: number,
    pingMs: number | null,
  ): void;
  setStamina(fraction: number): void;
  /** Floor number and the store you're standing in (null = in the concourse). */
  setLocation(floor: number, store: string | null): void;
  showPlayPrompt(visible: boolean): void;
  setPromptMessage(message: string): void;
  toast(message: string): void;
  /** Milliseconds left in the match, or null to hide the timer. */
  setTimer(msLeft: number | null): void;
  /** Hides the in-game HUD (crosshair, stamina, floor) while in the lobby. */
  setInGame(inGame: boolean): void;
  /** The element the user clicks to start playing. */
  readonly playButton: HTMLElement;
}

export function createHud(): Hud {
  const pill = byId('hud-connection');
  const staminaWrap = byId('hud-stamina');
  const staminaFill = byId('hud-stamina-fill');
  const floorLabel = byId('hud-floor');
  const prompt = byId('play-prompt');
  const promptMessage = byId('play-message');
  const toasts = byId('hud-toasts');
  const playButton = byId('play-button');
  const timer = byId('hud-timer');
  const hudRoot = byId('hud');
  let lastTimerText = '';

  return {
    playButton,
    setConnection(status, detail, players, pingMs) {
      pill.className = `pill pill-${status}`;
      if (status === 'online') {
        const ping = pingMs === null ? '' : ` · ${pingMs.toFixed(0)} ms`;
        pill.textContent = `● online · ${players} ${players === 1 ? 'player' : 'players'}${ping}`;
      } else {
        pill.textContent = `● ${detail}`;
      }
    },
    setStamina(fraction) {
      staminaFill.style.width = `${Math.round(fraction * 100)}%`;
      // Only show the bar when it isn't full: less clutter on screen.
      staminaWrap.classList.toggle('hidden', fraction >= 0.999);
      staminaWrap.classList.toggle('low', fraction < 0.2);
    },
    setLocation(floor, store) {
      const floorName = floor === 0 ? 'Ground floor' : `Floor ${floor}`;
      floorLabel.textContent = store ? `${floorName} · ${store}` : floorName;
      floorLabel.classList.toggle('in-store', store !== null);
    },
    showPlayPrompt(visible) {
      prompt.hidden = !visible;
    },
    setPromptMessage(message) {
      promptMessage.textContent = message;
    },
    setTimer(msLeft) {
      if (msLeft === null) {
        timer.hidden = true;
        return;
      }
      timer.hidden = false;
      const total = Math.max(0, Math.ceil(msLeft / 1000));
      const text = `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
      if (text !== lastTimerText) {
        timer.textContent = text;
        timer.classList.toggle('urgent', total <= 60);
        lastTimerText = text;
      }
    },
    setInGame(inGame) {
      hudRoot.classList.toggle('in-lobby', !inGame);
    },
    toast(message) {
      const item = document.createElement('div');
      item.className = 'toast';
      item.textContent = message;
      toasts.append(item);
      setTimeout(() => item.remove(), 4000);
    },
  };
}
