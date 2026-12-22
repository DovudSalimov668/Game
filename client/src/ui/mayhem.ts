import {
  compareScores,
  placeOf,
  rarityOf,
  type AnnouncePayload,
  type LobbyPlayer,
  type ResultRow,
  type ScoreRow,
} from '@overclock/shared';
import { byId, el } from './dom';

/** 1 → "1st", 2 → "2nd"... */
export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
}

/**
 * The small line under the timer: your place, your points, and how far it is
 * to the next one ("2nd · 320 · 80 behind Akbar").
 */
export function scoreLine(
  rows: readonly ScoreRow[],
  myId: string | null,
  nameOf: (id: string) => string,
): string {
  const mine = rows.find((r) => r.id === myId);
  if (!mine) return '';
  if (rows.length < 2) return `${mine.score} points`;
  const place = placeOf(rows, mine.id);
  const others = rows.filter((r) => r !== mine).sort(compareScores);
  if (place > 1) {
    // The closest one above you.
    const next = others.filter((r) => r.score > mine.score).at(-1)!;
    return `${ordinal(place)} · ${mine.score} · ${next.score - mine.score} behind ${nameOf(next.id)}`;
  }
  const second = others[0]!;
  const lead = mine.score - second.score;
  return lead === 0
    ? `${ordinal(place)} · ${mine.score} · tied with ${nameOf(second.id)}`
    : `${ordinal(place)} · ${mine.score} · ${lead} ahead`;
}

const BANNER_MS = 4500;

/**
 * Phase 8 HUD: the score line, the live scoreboard (hold ` or Shift+Tab) and
 * the PA banner. Names are written with textContent, like everywhere.
 */
export class MayhemHud {
  private readonly score = byId('hud-score');
  private readonly banner = byId('hud-announce');
  private readonly board = byId('scoreboard');
  private readonly body = byId('scoreboard-body');
  private rows: readonly ScoreRow[] = [];
  private bannerTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly playerOf: (id: string) => LobbyPlayer | undefined) {}

  setScores(rows: readonly ScoreRow[], myId: string | null): void {
    this.rows = rows;
    const name = (id: string) => this.playerOf(id)?.name ?? 'someone';
    this.score.textContent = scoreLine(rows, myId, name);
    this.score.hidden = this.score.textContent === '';
    if (!this.board.hidden) this.renderBoard(myId);
  }

  showBoard(visible: boolean, myId: string | null): void {
    if (this.board.hidden === !visible) return;
    this.board.hidden = !visible;
    if (visible) this.renderBoard(myId);
  }

  get boardVisible(): boolean {
    return !this.board.hidden;
  }

  announce(payload: AnnouncePayload): void {
    this.banner.textContent = payload.text;
    this.banner.className = `pa pa-${payload.tone}`;
    this.banner.hidden = false;
    // Restart the slide-in animation even if a banner is already showing.
    this.banner.style.animation = 'none';
    void this.banner.offsetWidth;
    this.banner.style.animation = '';
    if (this.bannerTimer) clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => (this.banner.hidden = true), BANNER_MS);
  }

  reset(): void {
    this.rows = [];
    this.score.hidden = true;
    this.board.hidden = true;
    this.banner.hidden = true;
  }

  private renderBoard(myId: string | null): void {
    this.body.replaceChildren(
      ...this.rows.map((row) => {
        const player = this.playerOf(row.id);
        const line = el('tr', row.id === myId ? 'me' : '');
        const name = el('td', 'name', player?.name ?? 'someone');
        name.style.color = player?.color ?? '';
        if (row.streak >= 3) name.append(el('span', 'streak', ` ${row.streak} in a row`));
        line.append(
          el('td', 'num', String(placeOf(this.rows, row.id))),
          name,
          el('td', 'num score', String(row.score)),
          el('td', 'num', String(row.kills)),
          el('td', 'num', String(row.deaths)),
          el('td', 'num', String(row.robots)),
          el('td', 'num', String(row.fused)),
        );
        return line;
      }),
    );
  }
}

/** The headline of the results screen. */
export function resultTitle(
  rows: readonly Pick<ResultRow, 'id' | 'name' | 'score'>[],
  myId: string | null,
): string {
  const [winner, second] = rows;
  if (!winner || winner.score <= 0) return 'Nobody scored. The mall wins!';
  if (second && second.score === winner.score) return `It's a tie at ${winner.score} points!`;
  if (winner.id === myId) return `You win with ${winner.score} points!`;
  return `${winner.name} wins with ${winner.score} points!`;
}

/** Columns of the results table: heading, tooltip, value. */
const COLUMNS: readonly [string, string, (r: ResultRow) => string][] = [
  ['Points', 'Total score', (r) => String(r.score)],
  ['Kills', 'Players knocked out', (r) => String(r.kills)],
  ['Streak', 'Most kills in one life', (r) => String(r.bestStreak)],
  ['Deaths', 'Times knocked out', (r) => String(r.deaths)],
  [
    'Robots',
    'Robots destroyed (bosses)',
    (r) => (r.bosses ? `${r.robots} (${r.bosses})` : String(r.robots)),
  ],
  ['Parts', 'Parts found', (r) => String(r.parts)],
  ['Boxes', 'Sealed boxes opened', (r) => String(r.boxes)],
  [
    'Fused',
    'Items fused (jackpots)',
    (r) => (r.jackpots ? `${r.fused} (${r.jackpots})` : String(r.fused)),
  ],
  ['Milk', 'Chocolate milks', (r) => String(r.milks)],
  ['Samsa', 'Samsas eaten', (r) => String(r.samsas)],
];

/** Phase 8: the results screen after a match: podium, statistics, best fused items. */
export class ResultsScreen {
  readonly canvas = byId<HTMLCanvasElement>('results-podium');
  private readonly root = byId('results');
  private readonly title = byId('results-title');
  private readonly head = byId('results-head');
  private readonly body = byId('results-body');
  private readonly items = byId('results-items');

  constructor(onClose: () => void) {
    byId('results-close').addEventListener('click', () => {
      this.hide();
      onClose();
    });
    this.head.replaceChildren(
      el('th', '', '#'),
      el('th', 'name', 'Player'),
      ...COLUMNS.map(([name, tip]) => {
        const th = el('th', 'num', name);
        th.title = tip;
        return th;
      }),
    );
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  show(rows: readonly ResultRow[], myId: string | null): void {
    this.title.textContent = resultTitle(rows, myId);
    this.body.replaceChildren(
      ...rows.map((row) => {
        const line = el('tr', row.id === myId ? 'me' : '');
        const name = el('td', 'name', row.name + (row.isBot ? ' (bot)' : ''));
        name.style.color = row.color;
        line.append(
          el('td', 'num', String(placeOf(rows, row.id))),
          name,
          ...COLUMNS.map(([, , value], i) => el('td', i === 0 ? 'num score' : 'num', value(row))),
        );
        return line;
      }),
    );
    // "Best item fused with its full name" (spec 12): these names are the fun part.
    const best = rows.filter((r) => r.bestItem);
    this.items.replaceChildren(
      ...best.map((row) => {
        const line = el('li');
        const who = el('span', '', `${row.name}: `);
        who.style.color = row.color;
        const item = el('b', '', row.bestItem!.name);
        item.style.color = rarityOf(row.bestItem!.tier).color;
        line.append(who, item);
        return line;
      }),
    );
    byId('results-items-title').hidden = best.length === 0;
    this.root.hidden = false;
    byId('results-close').focus();
  }

  hide(): void {
    this.root.hidden = true;
  }
}
