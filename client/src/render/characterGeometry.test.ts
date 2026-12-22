import {
  APPEARANCE_OPTIONS,
  DEFAULT_APPEARANCE,
  mulberry32,
  randomAppearance,
  type Appearance,
} from '@overclock/shared';
import { Box3, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import {
  BODY_PARTS,
  buildCharacterGeometry,
  disposeCharacterGeometry,
  RIG,
  shade,
  type CharacterGeometry,
} from './characterGeometry';

/** True if every number is finite and inside [min, max]. One check per array, not per value. */
function allWithin(values: ArrayLike<number>, min: number, max: number): boolean {
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    if (!(v >= min && v <= max)) return false; // also catches NaN
  }
  return true;
}

/** Every body part is a real, colored, finite shape. Returns the triangle count. */
function checkShape(shape: CharacterGeometry): number {
  let triangles = 0;
  for (const part of BODY_PARTS) {
    const geometry: BufferGeometry = shape[part];
    const position = geometry.getAttribute('position');
    const color = geometry.getAttribute('color');
    expect(position.count, part).toBeGreaterThan(0);
    expect(color.count, part).toBe(position.count); // one color per vertex
    expect(geometry.getAttribute('normal').count, part).toBe(position.count);
    expect(geometry.getAttribute('uv'), part).toBeUndefined(); // no textures on the body
    // A character is about 2 m tall: anything outside ±3 m is a broken shape.
    expect(allWithin(position.array, -3, 3), `${part} positions`).toBe(true);
    expect(allWithin(color.array, 0, 1), `${part} colors`).toBe(true);
    triangles += position.count / 3;
  }
  return triangles;
}

const box = (geometry: BufferGeometry): Box3 => {
  geometry.computeBoundingBox();
  return geometry.boundingBox!.clone();
};

describe('buildCharacterGeometry', () => {
  it('builds every style of every field (one field changed at a time)', () => {
    for (const [field, options] of Object.entries(APPEARANCE_OPTIONS)) {
      for (const value of options) {
        const shape = buildCharacterGeometry({ ...DEFAULT_APPEARANCE, [field]: value });
        checkShape(shape);
        disposeCharacterGeometry(shape);
      }
    }
  });

  it('builds every hat with every hair style, eyewear and a helmet on top', () => {
    for (const hat of APPEARANCE_OPTIONS.hat)
      for (const hair of APPEARANCE_OPTIONS.hair)
        for (const eyewear of APPEARANCE_OPTIONS.eyewear)
          for (const helmet of [false, true]) {
            const a: Appearance = { ...DEFAULT_APPEARANCE, hat, hair, eyewear };
            const shape = buildCharacterGeometry(a, { helmet });
            checkShape(shape);
            disposeCharacterGeometry(shape);
          }
  });

  it('builds random characters with gear, and stays small enough for 8 players', () => {
    const random = mulberry32(8);
    for (let i = 0; i < 40; i++) {
      const shape = buildCharacterGeometry(randomAppearance(random), {
        helmet: i % 3 === 0,
        hideBag: i % 2 === 0,
      });
      // A low-poly toy: tens of thousands of triangles per player would hurt laptops.
      expect(checkShape(shape)).toBeLessThan(12_000);
      disposeCharacterGeometry(shape);
    }
  });

  it('bulky is wider than normal, normal wider than slim (looks only)', () => {
    const width = (body: Appearance['body']) => {
      const shape = buildCharacterGeometry({ ...DEFAULT_APPEARANCE, body });
      const b = box(shape.torso);
      disposeCharacterGeometry(shape);
      return { torso: b.max.x - b.min.x, shoulders: shape.shoulderX, chest: shape.chestDepth };
    };
    const slim = width('slim');
    const normal = width('normal');
    const bulky = width('bulky');
    expect(slim.torso).toBeLessThan(normal.torso);
    expect(normal.torso).toBeLessThan(bulky.torso);
    expect(slim.shoulders).toBeLessThan(normal.shoulders);
    expect(normal.shoulders).toBeLessThan(bulky.shoulders);
    expect(slim.chest).toBeLessThan(bulky.chest);
  });

  it('every part hangs from its joint: limbs point down, the head sits on top', () => {
    const shape = buildCharacterGeometry(DEFAULT_APPEARANCE);
    for (const part of ['upperArmL', 'forearmR', 'thighL', 'shinR'] as const) {
      const b = box(shape[part]);
      expect(b.max.y, part).toBeLessThan(0.1); // nothing much above the joint
      expect(b.min.y, part).toBeLessThan(-0.15);
    }
    // The shin plus the shoe reaches the floor from the knee.
    expect(box(shape.shinL).min.y).toBeLessThan(-RIG.SHIN + 0.05);
    const head = box(shape.head);
    expect(head.max.y).toBeGreaterThan(RIG.HEAD_RADIUS);
    disposeCharacterGeometry(shape);
  });

  it('a helmet hides the hat, and a back-slot item takes off the bag', () => {
    const a: Appearance = { ...DEFAULT_APPEARANCE, hat: 'cap', bag: 'backpack' };
    const plain = buildCharacterGeometry(a);
    const geared = buildCharacterGeometry(a, { helmet: true, hideBag: true });
    const count = (g: BufferGeometry) => g.getAttribute('position').count;
    expect(count(geared.head)).toBeLessThan(count(plain.head));
    expect(count(geared.torso)).toBeLessThan(count(plain.torso));
    // The bag sticks out behind (+Z); without it the back is flat again.
    expect(box(geared.torso).max.z).toBeLessThan(box(plain.torso).max.z - 0.05);
    disposeCharacterGeometry(plain);
    disposeCharacterGeometry(geared);
  });

  it('straps lie on the body instead of sticking out like planks', () => {
    for (const body of APPEARANCE_OPTIONS.body) {
      const plain = buildCharacterGeometry({ ...DEFAULT_APPEARANCE, body });
      const strapped = buildCharacterGeometry({ ...DEFAULT_APPEARANCE, body, bag: 'satchel' });
      // Only vertices high on the chest, where the shoulders curve away the most.
      const deepest = (g: BufferGeometry) => {
        const position = g.getAttribute('position');
        let z = 0;
        for (let i = 0; i < position.count; i++) {
          if (position.getY(i) > 0.45) z = Math.max(z, Math.abs(position.getZ(i)));
        }
        return z;
      };
      expect(deepest(strapped.torso), body).toBeLessThan(deepest(plain.torso) + 0.025);
      disposeCharacterGeometry(plain);
      disposeCharacterGeometry(strapped);
    }
  });

  it('uses the chosen colors in the vertices', () => {
    const shape = buildCharacterGeometry({ ...DEFAULT_APPEARANCE, shirtColor: '#ff0000' });
    const colors = shape.torso.getAttribute('color');
    let red = 0;
    for (let i = 0; i < colors.count; i++) {
      // Three.js stores colors in linear space: pure red is still (1, 0, 0).
      if (colors.getX(i) === 1 && colors.getY(i) === 0 && colors.getZ(i) === 0) red++;
    }
    expect(red).toBeGreaterThan(100);
    disposeCharacterGeometry(shape);
  });
});

describe('shade', () => {
  const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

  it('darkens below 1 and lightens above 1, in the same #rrggbb format', () => {
    const base = '#4dabff';
    const darker = shade(base, 0.7);
    const lighter = shade(base, 1.4);
    expect(darker).toMatch(/^#[0-9a-f]{6}$/);
    expect(lighter).toMatch(/^#[0-9a-f]{6}$/);
    channels(darker).forEach((c, i) => expect(c).toBeLessThanOrEqual(channels(base)[i]!));
    channels(lighter).forEach((c, i) => expect(c).toBeGreaterThanOrEqual(channels(base)[i]!));
    expect(shade(base, 1)).toBe(base);
  });

  it('can lighten black (multiplying would keep it black)', () => {
    expect(shade('#000000', 1.5)).not.toBe('#000000');
    expect(shade('#000000', 2)).toBe('#ffffff');
  });
});
