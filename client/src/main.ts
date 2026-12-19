/**
 * Client entry point: wires the 3D scene, the HUD and the network connection together.
 * Each part knows nothing about the others; main.ts is the only place they meet.
 */
import './style.css';
import { Connection } from './net/connection';
import { CubeScene } from './render/CubeScene';
import { StatusPanel } from './ui/statusPanel';
import { deviceLabelFromUserAgent } from './util/deviceLabel';

function requireElement<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element ${selector} in index.html`);
  return element;
}

const canvas = requireElement<HTMLCanvasElement>('#game-canvas');
const panel = new StatusPanel(requireElement('#hud'));

// The scene's click handler refers to `connection`, which is declared further down. That's
// safe: the handler only runs on a click, long after this module has finished executing.
let scene: CubeScene | undefined;
try {
  scene = new CubeScene(canvas, {
    onCubeClick: () => connection.requestCubeRoll(),
    onFps: (fps) => panel.setFps(fps),
  });
} catch (err) {
  console.error(err);
  panel.showError(
    'WebGL is not available, so the 3D view is off. Turn on "Use graphics acceleration" in your browser settings and reload. The network test below still works.',
  );
}

const connection = new Connection(deviceLabelFromUserAgent(navigator.userAgent), {
  onStatus: (status, transport) => panel.setStatus(status, transport),
  onWelcome: (welcome) => {
    panel.setMyId(welcome.yourId);
    panel.setCube(welcome.cube);
    panel.showError(null);
    // The current state, not a new roll: no pop animation.
    scene?.showTier(welcome.cube.tier, false);
  },
  onPresence: (presence) => panel.setDevices(presence.devices),
  onCubeState: (state) => {
    panel.setCube(state);
    panel.showRollToast(state);
    scene?.showTier(state.tier, true);
  },
  onPing: (roundTripMs) => panel.setPing(roundTripMs),
  onServerError: (error) => panel.showError(`${error.code}: ${error.message}`),
});

window.addEventListener('keydown', (event) => {
  // `repeat` is true while a key is held down; one press should mean one roll.
  if (event.code === 'Space' && !event.repeat) {
    event.preventDefault();
    connection.requestCubeRoll();
  }
});
