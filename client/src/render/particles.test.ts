import { Fog, PerspectiveCamera, Scene, type Points, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { Particles } from './particles';

const camera = new PerspectiveCamera();
const scene = new Scene();
scene.fog = new Fog('#000000', 10, 50);
const renderer = { domElement: { height: 720 } } as unknown as WebGLRenderer;
const step = (p: Particles, seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 60) p.update(1 / 60, camera, scene, renderer);
};

describe('particles (Phase 9)', () => {
  it('appear, move, die and leave nothing behind', () => {
    const p = new Particles();
    p.explosion([0, 1, 0], 2, '#ff8800');
    p.update(1 / 60, camera, scene, renderer);
    expect(p.count).toBeGreaterThan(20);
    expect(p.root.children.some((c) => c.visible)).toBe(true);
    step(p, 3);
    expect(p.count).toBe(0);
    expect(p.root.children.every((c) => !c.visible)).toBe(true);
  });

  it('never grow beyond their fixed size, however wild the fight', () => {
    const p = new Particles();
    for (let i = 0; i < 300; i++) p.explosion([i, 1, 0], 3, '#ffffff');
    p.update(1 / 60, camera, scene, renderer);
    expect(p.count).toBeLessThanOrEqual(1800);
    for (const child of p.root.children) {
      const { array } = (child as Points).geometry.getAttribute('position');
      expect([...array].every(Number.isFinite)).toBe(true);
    }
  });

  it('follow the graphics preset', () => {
    const made = (quality: number) => {
      const p = new Particles();
      p.quality = quality;
      for (let i = 0; i < 40; i++) p.sparks([0, 0, 0]);
      p.update(1 / 60, camera, scene, renderer);
      return p.count;
    };
    expect(made(0.35)).toBeLessThan(made(1) * 0.5);
    expect(made(1.6)).toBeGreaterThan(made(1) * 1.4);
  });

  it('steam rises and sparks fall', () => {
    const height = (make: (p: Particles) => void, pool: number) => {
      const p = new Particles();
      make(p);
      step(p, 0.25);
      return (p.root.children[pool] as Points).geometry.getAttribute('position').getY(0);
    };
    expect(height((p) => p.steam(0, 0, 0, 0), 1)).toBeGreaterThan(0.05);
    const p = new Particles();
    p.burst('glow', 0, 0, 0, {
      count: 1,
      color: '#fff',
      speed: 0,
      gravity: 10,
      life: 5,
      size: [1, 1],
    });
    step(p, 0.5);
    expect((p.root.children[0] as Points).geometry.getAttribute('position').getY(0)).toBeLessThan(
      -1,
    );
  });
});
