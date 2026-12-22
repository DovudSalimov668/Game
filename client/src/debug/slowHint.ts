/**
 * Phase 9: notices when the game runs slowly for a while, once. The first
 * seconds of a match don't count: textures are still being uploaded then.
 */
export class SlowHint {
  private slowFor = 0;
  private running = 0;
  private told = false;

  /** Call every frame. Returns true exactly once, when the hint should be shown. */
  update(dt: number, fps: number): boolean {
    this.running += dt;
    if (this.told || this.running < 8) return false;
    this.slowFor = fps < 28 ? this.slowFor + dt : 0;
    if (this.slowFor < 8) return false;
    this.told = true;
    return true;
  }
}
