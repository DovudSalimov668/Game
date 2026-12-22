/**
 * Estimates the server's clock from this browser.
 *
 * The two computers' clocks don't agree, so we measure: send a ping, the
 * server answers with its time T, and we note the round-trip time RTT. When
 * the answer arrives, the server's clock is about T + RTT/2. Samples with a
 * low RTT are the most accurate (less waiting in Wi-Fi queues), so we keep the
 * best of the last few.
 *
 * Both sides use monotonic clocks (performance.now()), which never jump when
 * Windows syncs the time.
 */
export class ServerClock {
  private samples: { offset: number; rtt: number }[] = [];
  private offset = 0;
  private synced = false;

  /** Feeds one measurement: server time, and the local send/receive times. */
  addSample(serverTime: number, sentAt: number, receivedAt: number): void {
    const rtt = receivedAt - sentAt;
    const offset = serverTime + rtt / 2 - receivedAt;
    this.samples.push({ offset, rtt });
    if (this.samples.length > 10) this.samples.shift();
    const best = this.samples.reduce((a, b) => (b.rtt < a.rtt ? b : a));
    // First sample: jump. Later: move gently, so time never jumps backwards visibly.
    this.offset = this.synced ? this.offset + (best.offset - this.offset) * 0.2 : best.offset;
    this.synced = true;
  }

  /** Our best guess of the server clock right now (ms). */
  serverNow(localNow = performance.now()): number {
    return localNow + this.offset;
  }

  get isSynced(): boolean {
    return this.synced;
  }
}
