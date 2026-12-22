import { CHAT_MAX_LENGTH, type ChatMessage } from '@overclock/shared';
import { byId, el } from './dom';

const MAX_LINES = 50;

/**
 * Chat box: bottom-left during a match, inside the lobby panel before it.
 * Enter opens it during a match, Enter sends, Esc closes. Messages are rendered with textContent only, so "<script>" in a
 * message is just text.
 */
export class ChatBox {
  private readonly log = byId<HTMLOListElement>('chat-log');
  private readonly input = byId<HTMLInputElement>('chat-input');
  private readonly root = byId('chat');
  private readonly onSend: (text: string) => void;
  private open = false;
  /** In the lobby the input is always shown; in a match only after Enter. */
  private alwaysOpen = true;
  onClose: () => void = () => {};

  constructor(onSend: (text: string) => void) {
    this.onSend = onSend;
    this.input.maxLength = CHAT_MAX_LENGTH;
    this.input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        const text = this.input.value.trim();
        this.input.value = '';
        if (text) this.onSend(text);
        if (!this.alwaysOpen) this.close();
      } else if (event.key === 'Escape') {
        this.close();
      }
      // Don't let typing reach the game's key handlers.
      event.stopPropagation();
    });
  }

  get isOpen(): boolean {
    return this.open;
  }

  setLobbyMode(lobby: boolean): void {
    this.alwaysOpen = lobby;
    this.root.classList.toggle('in-match', !lobby);
    // The same box in another place: in the lobby it would cover the panel.
    (lobby ? byId('lobby-chat') : document.body).append(this.root);
    this.log.scrollTop = this.log.scrollHeight;
    this.input.hidden = !lobby;
    this.open = false;
    if (!lobby) this.input.blur();
  }

  openInput(): void {
    this.open = true;
    this.input.hidden = false;
    this.root.classList.add('typing');
    this.input.focus();
  }

  close(): void {
    this.open = false;
    this.root.classList.remove('typing');
    if (!this.alwaysOpen) this.input.hidden = true;
    this.input.blur();
    this.onClose();
  }

  add(message: ChatMessage): void {
    const line = el('li', message.system ? 'system' : '');
    const name = el('span', 'who', message.system ? `${message.name}: ` : `${message.name}: `);
    name.style.color = message.color;
    line.append(name, el('span', 'text', message.text));
    this.log.append(line);
    while (this.log.children.length > MAX_LINES) this.log.firstElementChild?.remove();
    this.log.scrollTop = this.log.scrollHeight;
    // In a match, old lines fade out after a while (CSS animation).
    line.classList.add('fresh');
  }

  /** Local-only line (help text, errors), not sent to anyone. */
  info(text: string): void {
    this.add({ fromId: null, name: 'Info', color: '#8aa0b8', text, system: true });
  }
}
