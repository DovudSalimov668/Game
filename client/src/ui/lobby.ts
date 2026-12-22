import {
  DIFFICULTIES,
  isValidSeed,
  MATCH_MINUTES_OPTIONS,
  PLAYER_COLORS,
  sanitizeName,
  type Difficulty,
  type LobbyState,
  type MatchMinutes,
  type MatchSettings,
} from '@overclock/shared';
import { byId, el } from './dom';

export interface LobbyCallbacks {
  onProfile(name: string, color: string): void;
  onReady(ready: boolean): void;
  onSettings(settings: MatchSettings): void;
  onStart(): void;
  onJoin(): void;
}

/**
 * The lobby screen (spec 5.1): enter your name, pick a color, press Ready.
 * The host also picks the mall seed, match length and robot difficulty, then
 * presses Start. Everything the server sends back is rendered with
 * textContent, so no player name can inject HTML.
 */
export class LobbyScreen {
  private readonly root = byId('lobby');
  private readonly status = byId('lobby-status');
  private readonly nameInput = byId<HTMLInputElement>('lobby-name');
  private readonly colors = byId('lobby-colors');
  private readonly readyButton = byId<HTMLButtonElement>('lobby-ready');
  private readonly joinButton = byId<HTMLButtonElement>('lobby-join');
  private readonly hostNote = byId('lobby-host-note');
  private readonly players = byId<HTMLUListElement>('lobby-players');
  private readonly count = byId('lobby-count');
  private readonly seedInput = byId<HTMLInputElement>('lobby-seed');
  private readonly seedRandom = byId<HTMLButtonElement>('lobby-seed-random');
  private readonly lengthSelect = byId<HTMLSelectElement>('lobby-length');
  private readonly difficultySelect = byId<HTMLSelectElement>('lobby-difficulty');
  private readonly startButton = byId<HTMLButtonElement>('lobby-start');
  private readonly callbacks: LobbyCallbacks;
  private color: string;
  private ready = false;
  private state: LobbyState | null = null;
  private nameTimer: ReturnType<typeof setTimeout> | null = null;
  private seedTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(name: string, color: string, callbacks: LobbyCallbacks) {
    this.callbacks = callbacks;
    this.color = color;
    this.nameInput.value = name;

    for (const option of MATCH_MINUTES_OPTIONS) {
      this.lengthSelect.append(new Option(`${option} minutes`, String(option)));
    }
    for (const option of DIFFICULTIES) {
      this.difficultySelect.append(new Option(option[0]!.toUpperCase() + option.slice(1), option));
    }
    for (const swatch of PLAYER_COLORS) {
      const button = el('button', 'swatch');
      button.type = 'button';
      button.style.background = swatch;
      button.title = swatch;
      button.addEventListener('click', () => {
        this.color = swatch;
        this.renderSwatches();
        this.sendProfile();
      });
      this.colors.append(button);
    }
    this.renderSwatches();

    // Typing a name: wait until the user pauses, then send once.
    this.nameInput.addEventListener('input', () => {
      if (this.nameTimer) clearTimeout(this.nameTimer);
      this.nameTimer = setTimeout(() => this.sendProfile(), 400);
    });
    this.readyButton.addEventListener('click', () => {
      this.ready = !this.ready;
      callbacks.onReady(this.ready);
    });
    this.joinButton.addEventListener('click', () => callbacks.onJoin());
    this.startButton.addEventListener('click', () => callbacks.onStart());

    this.seedInput.addEventListener('input', () => {
      if (this.seedTimer) clearTimeout(this.seedTimer);
      this.seedTimer = setTimeout(() => this.sendSettings(), 500);
    });
    this.seedRandom.addEventListener('click', () => {
      const words = [
        'samsa',
        'plov',
        'pamir',
        'neon',
        'voltage',
        'bazaar',
        'chaikhana',
        'overclock',
        'dushanbe',
      ];
      const pick = words[Math.floor(Math.random() * words.length)]!;
      this.seedInput.value = `${pick}-${Math.floor(Math.random() * 1000)}`;
      this.sendSettings();
    });
    this.lengthSelect.addEventListener('change', () => this.sendSettings());
    this.difficultySelect.addEventListener('change', () => this.sendSettings());
  }

  get currentName(): string {
    return sanitizeName(this.nameInput.value) ?? '';
  }

  get currentColor(): string {
    return this.color;
  }

  show(visible: boolean): void {
    this.root.hidden = !visible;
  }

  get isVisible(): boolean {
    return !this.root.hidden;
  }

  setStatus(text: string): void {
    this.status.textContent = text;
  }

  render(state: LobbyState, myId: string | null): void {
    this.state = state;
    const me = state.players.find((p) => p.id === myId);
    const isHost = state.hostId !== null && state.hostId === myId;
    this.ready = me?.ready ?? false;

    // Players list.
    this.count.textContent = `${state.players.length}`;
    this.players.replaceChildren(
      ...state.players.map((p) => {
        const item = el('li');
        const dot = el('span', 'dot');
        dot.style.background = p.color;
        item.append(dot, el('span', 'name', p.name));
        if (p.id === myId) item.append(el('span', 'tag', 'you'));
        if (p.isHost) item.append(el('span', 'tag host', 'host'));
        if (p.isBot) item.append(el('span', 'tag', 'bot'));
        if (state.phase === 'playing')
          item.append(el('span', 'tag', p.inMatch ? 'in match' : 'in lobby'));
        else if (!p.isHost)
          item.append(el('span', p.ready ? 'tag ready' : 'tag', p.ready ? 'ready' : 'not ready'));
        return item;
      }),
    );

    // Settings: everyone sees them; only the host can edit.
    this.hostNote.textContent = isHost ? '(you are the host)' : '(the host decides)';
    for (const control of [
      this.seedInput,
      this.lengthSelect,
      this.difficultySelect,
      this.seedRandom,
    ]) {
      control.disabled = !isHost || state.phase === 'playing';
    }
    // Don't overwrite what the host is typing right now.
    if (document.activeElement !== this.seedInput) this.seedInput.value = state.settings.seed;
    this.lengthSelect.value = String(state.settings.matchMinutes);
    this.difficultySelect.value = state.settings.difficulty;

    // Buttons depend on the phase and your role.
    const playing = state.phase === 'playing';
    this.joinButton.hidden = !playing || (me?.inMatch ?? false);
    this.readyButton.hidden = playing || isHost;
    this.readyButton.textContent = this.ready ? 'Ready ✓ (click to cancel)' : 'Ready';
    this.readyButton.classList.toggle('active', this.ready);
    this.startButton.hidden = playing || !isHost;
    const waiting = state.players.filter((p) => !p.isHost && !p.ready);
    this.startButton.disabled = waiting.length > 0;
    this.startButton.textContent =
      waiting.length > 0
        ? `Waiting for ${waiting.length} player${waiting.length === 1 ? '' : 's'}…`
        : 'Start match';

    if (playing)
      this.setStatus(me?.inMatch ? 'Match in progress' : 'A match is in progress. Jump in!');
    else if (isHost)
      this.setStatus('You are the host: pick the settings and start when everyone is ready.');
    else this.setStatus('Press Ready, then wait for the host to start.');
  }

  private renderSwatches(): void {
    for (const button of this.colors.querySelectorAll<HTMLButtonElement>('button')) {
      button.classList.toggle('selected', button.title === this.color);
    }
  }

  private sendProfile(): void {
    const name = this.currentName;
    if (!name) return;
    this.callbacks.onProfile(name, this.color);
  }

  private sendSettings(): void {
    if (!this.state) return;
    const seed = this.seedInput.value.trim();
    this.seedInput.classList.toggle('invalid', !isValidSeed(seed));
    if (!isValidSeed(seed)) return;
    this.callbacks.onSettings({
      seed,
      matchMinutes: Number(this.lengthSelect.value) as MatchMinutes,
      difficulty: this.difficultySelect.value as Difficulty,
    });
  }
}
