import { describe, expect, it } from 'vitest';
import { TokenBucket } from './rateLimit';

/** A fake clock we can move forward by hand. */
function fakeClock() {
  let ms = 0;
  return {
    now: () => ms,
    advance: (deltaMs: number) => {
      ms += deltaMs;
    },
  };
}

describe('TokenBucket', () => {
  it('allows a burst up to capacity, then refuses', () => {
    const clock = fakeClock();
    const bucket = new TokenBucket(3, 1, clock.now);
    expect(bucket.tryTake()).toBe(true);
    expect(bucket.tryTake()).toBe(true);
    expect(bucket.tryTake()).toBe(true);
    expect(bucket.tryTake()).toBe(false);
  });

  it('refills over time at the configured rate', () => {
    const clock = fakeClock();
    const bucket = new TokenBucket(2, 4, clock.now); // 4 tokens per second
    bucket.tryTake();
    bucket.tryTake();
    expect(bucket.tryTake()).toBe(false);
    clock.advance(250); // 0.25 s × 4/s = 1 token
    expect(bucket.tryTake()).toBe(true);
    expect(bucket.tryTake()).toBe(false);
  });

  it('never refills beyond capacity', () => {
    const clock = fakeClock();
    const bucket = new TokenBucket(5, 100, clock.now);
    clock.advance(60_000);
    expect(bucket.available()).toBe(5);
  });

  it('supports costs larger than 1 and takes nothing when refusing', () => {
    const clock = fakeClock();
    const bucket = new TokenBucket(5, 0, clock.now);
    expect(bucket.tryTake(4)).toBe(true);
    expect(bucket.tryTake(2)).toBe(false);
    expect(bucket.available()).toBe(1);
  });

  it('ignores a clock that goes backwards instead of granting tokens', () => {
    let ms = 1000;
    const bucket = new TokenBucket(1, 1, () => ms);
    bucket.tryTake();
    ms = 0;
    expect(bucket.tryTake()).toBe(false);
  });

  it('rejects nonsense configuration', () => {
    expect(() => new TokenBucket(0, 1)).toThrow(RangeError);
    expect(() => new TokenBucket(1, -1)).toThrow(RangeError);
    expect(() => new TokenBucket(Number.NaN, 1)).toThrow(RangeError);
  });
});
