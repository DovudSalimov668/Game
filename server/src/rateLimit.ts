/**
 * Token bucket rate limiter.
 *
 * Picture a bucket that holds `capacity` tokens and refills at `refillPerSecond`. Every
 * action costs a token; with an empty bucket the action is refused. This allows short
 * bursts (a fast double-click) but caps the long-run rate, so a script spamming 10,000
 * messages a second can't make the server do 10,000 units of work.
 */
export class TokenBucket {
  private tokens: number;
  private lastRefillMs: number;

  constructor(
    private readonly capacity: number,
    private readonly refillPerSecond: number,
    /** Injectable clock so tests can move time forward instantly. */
    private readonly now: () => number = () => performance.now(),
  ) {
    if (!(capacity > 0) || !(refillPerSecond >= 0)) {
      throw new RangeError('TokenBucket: capacity must be > 0 and refill must be >= 0');
    }
    this.tokens = capacity;
    this.lastRefillMs = now();
  }

  /** Takes `cost` tokens if available. Returns false (and takes nothing) otherwise. */
  tryTake(cost = 1): boolean {
    this.refill();
    if (this.tokens >= cost) {
      this.tokens -= cost;
      return true;
    }
    return false;
  }

  /** Tokens currently available (after refilling). Mostly useful for tests and debugging. */
  available(): number {
    this.refill();
    return this.tokens;
  }

  private refill(): void {
    const nowMs = this.now();
    const elapsedSeconds = Math.max(0, nowMs - this.lastRefillMs) / 1000;
    this.lastRefillMs = nowMs;
    this.tokens = Math.min(this.capacity, this.tokens + elapsedSeconds * this.refillPerSecond);
  }
}
