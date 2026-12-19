/**
 * Client entry point: wires the game, the UI and the network connection together.
 * Each part knows nothing about the others; main.ts is the only place they meet.
 */
import './style.css';
import { Game } from './game/Game';
import { Connection, type ConnectionStatus } from './net/connection';
import { DebugOverlay } from './ui/debugOverlay';
import { Hud } from './ui/hud';
import { Overlay } from './ui/overlay';
import { deviceLabelFromUserAgent } from './util/deviceLabel';
import { parseSeedParam } from './util/seedParam';

function requireElement<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element ${selector} in index.html`);
  return element;
}

const canvas = requireElement<HTMLCanvasElement>('#game-canvas');
const hudRoot = requireElement('#hud');
const { seed, label: seedLabel } = parseSeedParam(window.location.search);

const hud = new Hud(hudRoot);
const debug = new DebugOverlay(hudRoot);
let game: Game | null = null;
const overlay = new Overlay(hudRoot, () => game?.requestPointerLock());
overlay.setSeed(seedLabel);

try {
  game = new Game(canvas, seedLabel, seed, {
    hud,
    debug,
    onLockChange: (locked) => {
      if (locked) {
        overlay.hide();
        overlay.setMessage(null);
      } else {
        overlay.show();
      }
    },
    onLockError: () => {
      // Chrome refuses a new lock for about a second after Esc. Not an error, just wait.
      overlay.setMessage('The browser needs a moment after Esc. Click again.');
    },
  });
  game.start();
  // Dev-only console hook (`overclock.teleport(x, y, z)`). `import.meta.env.DEV` is false in
  // `npm run build`, so Vite removes this block from the production bundle entirely.
  if (import.meta.env.DEV) Object.assign(window, { overclock: game });
} catch (err) {
  console.error(err);
  overlay.setPlayEnabled(false);
  overlay.showError(
    'WebGL is not available, so the game cannot start. Turn on "Use graphics acceleration when available" in your browser settings, then reload.',
  );
}

// ---------------------------------------------------------------------------
// Network: Phase 1 only shows who else is connected. Gameplay networking is Phase 2.
// ---------------------------------------------------------------------------

const STATUS_TEXT: Record<ConnectionStatus, string> = {
  connecting: 'Connecting to the game server…',
  connected: 'Connected to the game server',
  reconnecting: 'Server unreachable. Retrying…',
  rejected: 'Disconnected by the server',
};

let status: ConnectionStatus = 'connecting';
let online = 0;
let pingMs: number | null = null;

function refreshNetworkText(): void {
  const parts = [STATUS_TEXT[status]];
  if (status === 'connected') {
    parts.push(`${online} device${online === 1 ? '' : 's'} online`);
    if (pingMs !== null) parts.push(`ping ${pingMs.toFixed(0)} ms`);
  }
  overlay.setNetwork(parts.join(' · '));
  if (game) {
    game.net.status = status;
    game.net.online = online;
    game.net.pingMs = pingMs;
  }
}

const connection = new Connection(deviceLabelFromUserAgent(navigator.userAgent), {
  onStatus: (next, transport) => {
    status = next;
    if (next !== 'connected') pingMs = null;
    if (game) game.net.transport = transport;
    refreshNetworkText();
  },
  onWelcome: () => overlay.showError(null),
  onPresence: (presence) => {
    online = presence.devices.length;
    refreshNetworkText();
  },
  onPing: (roundTripMs) => {
    pingMs = roundTripMs;
    if (game) game.net.transport = connection.transport;
    refreshNetworkText();
  },
  // The server's message is plain text; textContent keeps it that way.
  onServerError: (error) => overlay.showError(`${error.code}: ${error.message}`),
});
refreshNetworkText();
