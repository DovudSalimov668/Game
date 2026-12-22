import { describe, expect, it } from 'vitest';
import { lerpAngle, SnapshotBuffer, type RemoteSample } from './interpolation';

const snap = (x: number, yaw = 0) => ({
  id: 'p2',
  x,
  y: 0,
  z: 0,
  yaw,
  pitch: 0,
  crouching: false,
  grounded: true,
  speed: 0,
  hp: 100,
  maxHp: 100,
  using: false,
  fus: false,
  dead: false,
  prot: false,
  w: 0 as const,
  hov: false,
  emp: false,
});
const out = (): RemoteSample => ({
  t: 0,
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  pitch: 0,
  crouching: false,
  grounded: true,
  speed: 0,
});

describe('SnapshotBuffer', () => {
  it('blends between the two snapshots around the render time', () => {
    const buffer = new SnapshotBuffer();
    buffer.push(1000, snap(0));
    buffer.push(1050, snap(10));
    expect(buffer.sample(1025, out())?.x).toBeCloseTo(5);
  });

  it('holds the newest state when render time is past it, and the oldest before it', () => {
    const buffer = new SnapshotBuffer();
    buffer.push(1000, snap(0));
    buffer.push(1050, snap(10));
    expect(buffer.sample(2000, out())?.x).toBe(10);
    expect(buffer.sample(500, out())?.x).toBe(0);
  });

  it('ignores out-of-order snapshots', () => {
    const buffer = new SnapshotBuffer();
    buffer.push(1000, snap(0));
    buffer.push(1100, snap(10));
    buffer.push(1050, snap(999));
    expect(buffer.sample(1050, out())?.x).toBeCloseTo(5);
  });

  it('returns null with no data', () => {
    expect(new SnapshotBuffer().sample(0, out())).toBeNull();
  });
});

describe('lerpAngle', () => {
  it('turns the short way around', () => {
    const a = (350 * Math.PI) / 180;
    const b = (10 * Math.PI) / 180;
    const mid = lerpAngle(a, b, 0.5);
    const degrees = ((((mid * 180) / Math.PI) % 360) + 360) % 360;
    expect(degrees).toBeCloseTo(0, 5);
  });
});
