import { describe, expect, it } from 'vitest';
import { CollisionWorld } from './collisionWorld';
import { makeBox } from './geometry';
import { rayBox, raycastBoxes } from './raycast';

describe('rayBox', () => {
  const box = makeBox(2, 0, -1, 3, 2, 1);
  it('hits a box straight ahead at the right distance', () => {
    expect(rayBox(0, 1, 0, 1, 0, 0, box)).toBeCloseTo(2);
  });
  it('misses a box beside or behind the ray', () => {
    expect(rayBox(0, 1, 5, 1, 0, 0, box)).toBeNull();
    expect(rayBox(0, 1, 0, -1, 0, 0, box)).toBeNull();
  });
  it('returns 0 when starting inside', () => {
    expect(rayBox(2.5, 1, 0, 1, 0, 0, box)).toBe(0);
  });
});

describe('raycastBoxes', () => {
  const world = new CollisionWorld([makeBox(5, 0, -1, 6, 3, 1), makeBox(10, 0, -1, 11, 3, 1)]);
  it('returns the nearest hit', () => {
    expect(raycastBoxes(world, 0, 1, 0, 1, 0, 0, 50)).toBeCloseTo(5);
  });
  it('returns maxDistance when nothing is hit', () => {
    expect(raycastBoxes(world, 0, 1, 0, -1, 0, 0, 20)).toBe(20);
    expect(raycastBoxes(world, 0, 5, 0, 1, 0, 0, 20)).toBe(20);
  });
  it('can ignore boxes', () => {
    expect(raycastBoxes(world, 0, 1, 0, 1, 0, 0, 50, (b) => b.minX === 5)).toBeCloseTo(10);
  });
});
