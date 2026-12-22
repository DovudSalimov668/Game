import type { ScoreRow } from '@overclock/shared';
import { describe, expect, it } from 'vitest';
import { ordinal, resultTitle, scoreLine } from './mayhem';

const row = (id: string, score: number, kills = 0): ScoreRow => ({
  id,
  score,
  kills,
  deaths: 0,
  robots: 0,
  fused: 0,
  streak: 0,
});
const name = (id: string) => id.toUpperCase();

describe('score line', () => {
  it('writes places like people do', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21].map(ordinal)).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '11th',
      '12th',
      '13th',
      '21st',
    ]);
  });

  it('tells you who to catch, and how far ahead you are', () => {
    const rows = [row('a', 300), row('b', 200), row('c', 50)];
    expect(scoreLine(rows, 'c', name)).toBe('3rd · 50 · 150 behind B');
    expect(scoreLine(rows, 'a', name)).toBe('1st · 300 · 100 ahead');
  });

  it('handles ties, playing alone and not playing', () => {
    expect(scoreLine([row('a', 100), row('b', 100)], 'a', name)).toBe('1st · 100 · tied with B');
    expect(scoreLine([row('a', 40)], 'a', name)).toBe('40 points');
    expect(scoreLine([row('a', 40)], 'spectator', name)).toBe('');
    expect(scoreLine([], null, name)).toBe('');
  });

  it('two people tied for second still see the leader', () => {
    const rows = [row('a', 90), row('b', 90), row('c', 120)];
    for (const id of ['a', 'b']) expect(scoreLine(rows, id, name)).toMatch(/· 30 behind C$/);
  });
});

describe('results headline', () => {
  const p = (id: string, score: number) => ({ id, name: name(id), score });
  it('names the winner, a tie, or the mall', () => {
    expect(resultTitle([p('a', 120), p('b', 30)], 'a')).toBe('You win with 120 points!');
    expect(resultTitle([p('a', 120), p('b', 30)], 'b')).toBe('A wins with 120 points!');
    expect(resultTitle([p('a', 50), p('b', 50)], 'b')).toBe("It's a tie at 50 points!");
    expect(resultTitle([p('a', 0)], 'a')).toBe('Nobody scored. The mall wins!');
    expect(resultTitle([], null)).toBe('Nobody scored. The mall wins!');
  });
});
