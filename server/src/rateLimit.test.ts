import { describe, expect, it } from 'vitest';
import { TokenBucket } from './rateLimit';

describe('TokenBucket', () => {
  it('allows a burst up to capacity, then refuses', () => {
    const now = 0;
    const bucket = new TokenBucket({ capacity: 3, refillPerSecond: 1 }, () => now);
    expect(bucket.tryTake()).toBe(true);
    expect(bucket.tryTake()).toBe(true);
    expect(bucket.tryTake()).toBe(true);
    expect(bucket.tryTake()).toBe(false);
  });

  it('refills over time but never above capacity', () => {
    let now = 0;
    const bucket = new TokenBucket({ capacity: 2, refillPerSecond: 2 }, () => now);
    bucket.tryTake();
    bucket.tryTake();
    expect(bucket.tryTake()).toBe(false);

    now = 500; // half a second -> 1 token back
    expect(bucket.tryTake()).toBe(true);
    expect(bucket.tryTake()).toBe(false);

    now = 60_000; // a minute later -> full, but only `capacity`
    expect(bucket.tryTake()).toBe(true);
    expect(bucket.tryTake()).toBe(true);
    expect(bucket.tryTake()).toBe(false);
  });

  it('survives the clock going backwards', () => {
    let now = 10_000;
    const bucket = new TokenBucket({ capacity: 1, refillPerSecond: 1 }, () => now);
    expect(bucket.tryTake()).toBe(true);
    now = 0;
    expect(bucket.tryTake()).toBe(false);
  });
});
