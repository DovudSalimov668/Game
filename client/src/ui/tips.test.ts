import { describe, expect, it } from 'vitest';
import { splitKeys, TipGuide, TIPS } from './tips';

const start = { parts: 0, atBench: false, fused: 0, wearing: false, canWear: false };

describe('tips for the first match', () => {
  it('lead from the first part to the score, one at a time', () => {
    const guide = new TipGuide();
    const show = (facts: Partial<typeof start>, dt = 0.1) =>
      guide.update(dt, { ...start, ...facts })?.id;
    expect(show({})).toBe('pickup');
    expect(show({ parts: 1 })).toBe('pickup');
    expect(show({ parts: 2 })).toBe('bench');
    expect(show({ parts: 2, atBench: true })).toBe('fuse');
    expect(show({ fused: 1, canWear: true })).toBe('wear');
    expect(show({ fused: 1, canWear: true }, 60)).toBe('wear'); // waits as long as it takes
    expect(show({ fused: 1, wearing: true })).toBe('points');
    expect(show({ fused: 1, wearing: true }, 20)).toBeUndefined();
  });

  it('never go back: losing your parts does not start over', () => {
    const guide = new TipGuide();
    guide.update(0.1, { ...start, parts: 2 });
    expect(guide.update(0.1, start)?.id).toBe('bench');
  });

  it('skip what a player already did, and do not ask to wear a snack', () => {
    const guide = new TipGuide();
    expect(guide.update(0.1, { ...start, fused: 1 })?.id).toBe('wear');
    expect(guide.update(7, { ...start, fused: 1 })?.id).toBe('points');
  });

  it('name real keys', () => {
    expect(splitKeys('Press {fusion} now')).toEqual(['Press ', { key: 'fusion' }, ' now']);
    expect(splitKeys('{nonsense}')).toEqual(['{nonsense}']);
    for (const tip of TIPS) {
      const text = splitKeys(tip.text).filter((p) => typeof p === 'string');
      expect(text.join(''), tip.id).not.toMatch(/[{}]/);
    }
  });
});
