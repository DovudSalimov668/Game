import type { RateLimit } from '@overclock/shared';

/**
 * Token bucket rate limiter, one per socket per action.
 *
 * Picture a bucket holding up to `capacity` tokens. Every action costs one
 * token, and tokens drip back in at `refillPerSecond`. A player can burst a few
 * actions quickly (feels fine), but a script that spams 1,000 messages a second
 * runs dry after the first few and gets refused.
 *
 * The clock is injectable so tests can move time forward without sleeping.
 */
export class TokenBucket {
  private readonly capacity: number;
  private readonly refillPerSecond: number;
  private readonly now: () => number;
  private tokens: number;
  private lastRefillMs: number;

  constructor(limit: RateLimit, now: () => number = Date.now) {
    this.capacity = limit.capacity;
    this.refillPerSecond = limit.refillPerSecond;
    this.now = now;
    this.tokens = limit.capacity;
    this.lastRefillMs = now();
  }

  /** Spends `cost` tokens if available. Returns false if the action is refused. */
  tryTake(cost = 1): boolean {
    this.refill();
    if (this.tokens >= cost) {
      this.tokens -= cost;
      return true;
    }
    return false;
  }

  private refill(): void {
    const nowMs = this.now();
    // Math.max guards against the system clock jumping backwards.
    const elapsedSeconds = Math.max(0, nowMs - this.lastRefillMs) / 1000;
    this.lastRefillMs = nowMs;
    this.tokens = Math.min(this.capacity, this.tokens + elapsedSeconds * this.refillPerSecond);
  }
}
