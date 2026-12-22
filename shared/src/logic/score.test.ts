import { describe, expect, it } from 'vitest';
import { generateMall } from '../mallgen/generateMall';
import { INTERACT, interactDistance, nearestInteractable } from './interact';
import { bossPhase, ROBOT_DEFS } from './robots';
import {
  compareScores,
  isTrailing,
  killPoints,
  pickupPoints,
  placeOf,
  robotPoints,
  type ScoreRow,
} from './score';

const row = (id: string, score: number, kills = 0, deaths = 0): ScoreRow => ({
  id,
  score,
  kills,
  deaths,
  robots: 0,
  fused: 0,
  streak: 0,
});

describe('Mall Mayhem scoring (spec 12)', () => {
  it('kills, streaks, robots and good parts', () => {
    expect([0, 2, 3, 9].map(killPoints)).toEqual([100, 100, 150, 150]);
    expect([1, 2, 3, 4, 5].map((t) => pickupPoints(t as 1))).toEqual([0, 0, 0, 10, 25]);
    for (const kind of ['vacuum', 'drone', 'mannequin', 'mech', 'janitor'] as const) {
      expect(robotPoints(kind)).toBeGreaterThanOrEqual(10);
      expect(robotPoints(kind)).toBeLessThanOrEqual(150);
    }
    expect(robotPoints('janitor')).toBe(150);
  });

  it('sorts best first and never flickers on a tie', () => {
    const rows = [row('c', 50), row('b', 50, 2, 3), row('d', 200), row('a', 50, 2, 1)];
    expect(rows.sort(compareScores).map((r) => r.id)).toEqual(['d', 'a', 'b', 'c']);
    expect(['d', 'a', 'b', 'c'].map((id) => placeOf(rows, id))).toEqual([1, 2, 2, 2]);
  });

  it('comeback help: the last one, if the gap is real', () => {
    expect(isTrailing([row('a', 0)], 'a')).toBe(false); // alone
    expect(isTrailing([row('a', 0), row('b', 0)], 'a')).toBe(false); // all equal
    expect(isTrailing([row('a', 60), row('b', 0)], 'b')).toBe(false); // still close
    const rows = [row('a', 300), row('b', 120), row('c', 40)];
    expect(['a', 'b', 'c'].map((id) => isTrailing(rows, id))).toEqual([false, false, true]);
    // Two people share last place: both get help.
    expect(isTrailing([row('a', 300), row('b', 40), row('c', 40)], 'b')).toBe(true);
    expect(isTrailing(rows, 'nobody')).toBe(false);
  });

  it('boss phases follow its health', () => {
    const def = ROBOT_DEFS.janitor;
    expect([1, 0.61, 0.6, 0.31, 0.3, 0.01, 0].map((hp) => bossPhase(def, hp))).toEqual([
      0, 0, 1, 1, 2, 2, 2,
    ]);
    expect(bossPhase(ROBOT_DEFS.mech, 0.1)).toBe(0); // no phases
  });
});

describe('things you hold E for', () => {
  const mall = generateMall('overclock');
  const box = mall.sealedBoxes[0]!;
  const x = (box.minX + box.maxX) / 2;

  it('finds the box in front of you, not one on another floor or already open', () => {
    const near = [x, box.minY, box.maxZ + 0.8] as const;
    expect(nearestInteractable(mall, new Set(), false, ...near)).toEqual({ kind: 'box', id: 0 });
    expect(nearestInteractable(mall, new Set([0]), false, ...near)).toBeNull();
    expect(nearestInteractable(mall, new Set(), false, x, box.minY + 5, box.maxZ)).toBeNull();
    expect(nearestInteractable(mall, new Set(), false, x, box.minY, box.maxZ + 9)).toBeNull();
  });

  it('finds the secret door until it is open', () => {
    const d = mall.secretDoor;
    const at = [d.minX - 0.8, d.minY, (d.minZ + d.maxZ) / 2] as const;
    expect(nearestInteractable(mall, new Set(), false, ...at)).toEqual({ kind: 'door', id: 0 });
    expect(nearestInteractable(mall, new Set(), true, ...at)).toBeNull();
    expect(interactDistance(d, ...at)).toBeLessThan(INTERACT.RANGE);
  });
});
