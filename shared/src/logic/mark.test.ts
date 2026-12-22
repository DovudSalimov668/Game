import { describe, expect, it } from 'vitest';
import { addMark, MARK, type MarkPayload } from './mark';

const mark = (id: number, by: string, until = 1000): MarkPayload => ({
  id,
  by,
  kind: 'spot',
  x: 0,
  y: 0,
  z: 0,
  until,
});

describe('pings (Phase 9)', () => {
  it('keeps the newest few of each player', () => {
    let list: MarkPayload[] = [];
    for (let i = 1; i <= 5; i++) list = addMark(list, mark(i, 'p1'), 0);
    list = addMark(list, mark(9, 'p2'), 0);
    expect(list.map((m) => m.id)).toEqual([4, 5, 9]);
    expect(MARK.PER_PLAYER).toBe(2);
  });

  it('forgets the ones that are over', () => {
    const list = addMark([mark(1, 'p1', 500), mark(2, 'p2', 5000)], mark(3, 'p3', 5000), 600);
    expect(list.map((m) => m.id)).toEqual([2, 3]);
  });
});
